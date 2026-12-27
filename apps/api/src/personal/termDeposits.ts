import { Hono } from 'hono';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalTermDeposits,
  personalReservationHoldings,
  personalTags,
  personalTransactions,
  personalTransactionTags,
  personalWallets,
  personalWalletSettings,
} from '@cc/api-db/schema';
import { personalVersionExpr, recordDeletions } from '@cc/api-db/personalSync';
import { personalActivityStmt } from '@cc/api-db/personalActivity';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, validationError } from '@cc/api-util/errors';
import { newId, nowIso, sha256Hex } from '@cc/api-util/ids';
import {
  TERM_DEPOSIT_CATEGORY_KEY,
  TERM_DEPOSIT_RETURN_CATEGORY_KEY,
  depositInterest,
  validateDepositInput,
  vnDate,
  type CurrencyCode,
  type PersonalEntryType,
  type TermDepositInput,
  type TermDepositCloseInput,
  type TermDepositView,
  type TermDepositsResponse,
  type WalletKind,
} from '@cc/core';
import { entryChanges } from '@cc/api-domain';
import { markAllNonVndOrInvestmentReplayStmt } from './balanceCache';
import { planTags, type WalletInfo } from './entryWrite';
import { buildBatchSnapshot, snapshotWithDbTags, type BatchPreviewItem } from './activityLog';
import { ensureFixedCategories, fixedCategoryId } from './fixedCategories';
import { parseNote, parseTags } from './entryInput';
import { linkedMoveStmts, loadLinkedMove, requireCashWallet, type LinkedMoveSpec } from './linkedMove';
import { loadLoanHistory, requireActiveLoan, requireLoanHistory } from './loanHistory';
import { parseJson, requireDate } from './validate';
import { loadCachedWalletsSummary } from './wallets';
import { DepositReservations, loadDepositReservations } from './depositReservations';
import {
  commitReservationAwareWrite, commitWithReservationReceipt, loadReservationLedger,
  requireReservationPurpose, reservationWriteVersion,
} from './reservations';

export type DepositRow = typeof personalTermDeposits.$inferSelect;

const DEPOSIT_NOTE = 'Gửi tiết kiệm';
const PRINCIPAL_NOTE = 'Tiết kiệm đáo hạn · tiền gốc';
const INTEREST_NOTE = 'Lãi tiết kiệm';
const CLOSE_EARLY_NOTE = 'Tất toán trước hạn';

const WALLET_ERROR = 'Deposits need a VND saving wallet';

function asItem(q: unknown): BatchItem<'sqlite'> {
  return q as BatchItem<'sqlite'>;
}

/** Tag names on deposits' opening transactions, keyed by that transaction's id. */
async function loadDepositTags(db: Db, userId: string, txId?: string): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ txId: personalTransactionTags.transactionId, name: personalTags.name })
    .from(personalTermDeposits)
    .innerJoin(personalTransactionTags, eq(personalTransactionTags.transactionId, personalTermDeposits.depositTxId))
    .innerJoin(personalTags, eq(personalTags.id, personalTransactionTags.tagId))
    .where(and(
      eq(personalTermDeposits.userId, userId),
      txId ? eq(personalTermDeposits.depositTxId, txId) : undefined,
    ))
    .orderBy(sql`${personalTransactionTags}.rowid asc`)
    .all();
  const byTx = new Map<string, string[]>();
  for (const row of rows) byTx.set(row.txId, [...(byTx.get(row.txId) ?? []), row.name]);
  return byTx;
}

export function toDepositView(
  d: DepositRow & {
    reservationId?: string | null; actualInterest?: number | null; cashWalletId?: string | null; tags?: string[];
  },
): TermDepositView {
  const interest =
    d.status === 'closed_early' ? d.actualInterest ?? 0 : depositInterest(d.amount, d.rateBps, d.startDate, d.endDate);
  return {
    id: d.id,
    loanId: d.loanId ?? null,
    reservationId: d.reservationId ?? null,
    walletId: d.walletId,
    cashWalletId: d.cashWalletId ?? null,
    amount: d.amount,
    rateBps: d.rateBps,
    startDate: d.startDate,
    endDate: d.endDate,
    note: d.note ?? null,
    tags: d.tags ?? [],
    status: d.status,
    interest,
    returnAmount: d.amount + interest,
    depositTxId: d.depositTxId,
    principalTxId: d.principalTxId ?? null,
    interestTxId: d.interestTxId ?? null,
    closedAt: d.closedAt ?? null,
  };
}

/**
 * Statements that return a deposit on its end date: a principal `income` row (excluded from reports) and an interest
 * `income` row (counted; omitted when 0), both dated `endDate`, and the deposit marked `matured`. Rows carry the
 * user's current sync version, so run them after a version bump (commitPersonalWrite or personalBumpStatement).
 */
export function maturityStmts(
  db: Db,
  userId: string,
  d: DepositRow,
  now: string,
  reservations: DepositReservations,
) {
  return depositReturnStmts(db, userId, d, now, reservations, {
    date: d.endDate, interest: depositInterest(d.amount, d.rateBps, d.startDate, d.endDate), status: 'matured',
  });
}

function depositReturnStmts(
  db: Db, userId: string, d: DepositRow, now: string, reservations: DepositReservations,
  { date, interest, status }: { date: string; interest: number; status: 'matured' | 'closed_early' },
) {
  const v = personalVersionExpr(userId);
  const principalTxId = newId();
  const interestTxId = interest > 0 ? newId() : null;
  reservations.close(d, date, principalTxId, interestTxId, interest);

  const stmts: BatchItem<'sqlite'>[] = [
    asItem(
      db.insert(personalTransactions).values({
        id: principalTxId,
        userId,
        walletId: d.walletId,
        type: 'income',
        amount: d.amount,
        categoryId: fixedCategoryId(userId, TERM_DEPOSIT_RETURN_CATEGORY_KEY),
        transferId: null,
        date,
        time: null,
        note: status === 'matured' ? PRINCIPAL_NOTE : CLOSE_EARLY_NOTE,
        excludeFromReports: 1,
        source: 'manual',
        externalRef: `deposit:${d.id}:principal`,
        createdAt: now,
        updatedAt: now,
        syncVersion: v,
      }),
    ),
  ];
  if (interestTxId) {
    stmts.push(
      asItem(
        db.insert(personalTransactions).values({
          id: interestTxId,
          userId,
          walletId: d.walletId,
          type: 'income',
          amount: interest,
          categoryId: fixedCategoryId(userId, 'interest'),
          transferId: null,
          date,
          time: null,
          note: INTEREST_NOTE,
          excludeFromReports: 0,
          source: 'manual',
          externalRef: `deposit:${d.id}:interest`,
          createdAt: now,
          updatedAt: now,
          syncVersion: v,
        }),
      ),
    );
  }
  stmts.push(
    asItem(
      db
        .update(personalTermDeposits)
        .set({
          status,
          principalTxId,
          interestTxId,
          closedAt: status === 'closed_early' ? now : null,
          updatedAt: now,
        })
        .where(
          and(
            eq(personalTermDeposits.id, d.id),
            eq(personalTermDeposits.userId, userId),
            eq(personalTermDeposits.status, 'active'),
          ),
        ),
    ),
  );
  return {
    stmts,
    row: { ...d, status, principalTxId, interestTxId, updatedAt: now, actualInterest: interest,
      closedAt: status === 'closed_early' ? now : null },
    interest,
  };
}

/** Throws 409 when `txId` is a deposit's outgoing row or returned principal (they change only through the deposit). */
export async function assertNotLinkedDepositTx(db: Db, userId: string, txId: string): Promise<void> {
  const linked = await db
    .select({ id: personalTermDeposits.id })
    .from(personalTermDeposits)
    .where(
      and(
        eq(personalTermDeposits.userId, userId),
        or(eq(personalTermDeposits.depositTxId, txId), eq(personalTermDeposits.principalTxId, txId),
          and(eq(personalTermDeposits.interestTxId, txId), sql`EXISTS (
            SELECT 1 FROM personal_reservation_movements m WHERE m.user_id = ${userId}
              AND m.transaction_id = ${txId} AND m.kind = 'earnings'
          )`)),
      ),
    )
    .get();
  if (linked) {
    throw new ApiError('CONFLICT', 409, 'Edit this through the deposit');
  }
}

async function loadWalletInfoAllowArchived(db: Db, userId: string, walletId: string): Promise<WalletInfo> {
  const w = await db
    .select({
      id: personalWallets.id,
      name: personalWallets.name,
      currency: personalWallets.currency,
      startAmount: personalWallets.startAmount,
      startDate: personalWallets.startDate,
      kind: personalWalletSettings.kind,
      startCostVnd: personalWalletSettings.startCostVnd,
      archivedAt: personalWalletSettings.archivedAt,
    })
    .from(personalWallets)
    .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
    .where(and(eq(personalWallets.id, walletId), eq(personalWallets.userId, userId)))
    .get();
  if (!w) {
    throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
  }
  return {
    id: w.id,
    name: w.name,
    currency: w.currency as CurrencyCode,
    kind: (w.kind ?? 'everyday') as WalletKind,
    startAmount: w.startAmount,
    startDate: w.startDate,
    startCostVnd: w.startCostVnd ?? null,
    archived: (w.archivedAt ?? null) !== null,
  };
}

async function requireDepositWallet(db: Db, userId: string, walletId: string): Promise<WalletInfo> {
  const w = await db
    .select({
      id: personalWallets.id,
      name: personalWallets.name,
      currency: personalWallets.currency,
      startAmount: personalWallets.startAmount,
      startDate: personalWallets.startDate,
      kind: personalWalletSettings.kind,
      startCostVnd: personalWalletSettings.startCostVnd,
      archivedAt: personalWalletSettings.archivedAt,
    })
    .from(personalWallets)
    .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
    .where(and(eq(personalWallets.id, walletId), eq(personalWallets.userId, userId)))
    .get();
  if (!w || w.kind !== 'saving' || w.currency !== 'VND' || (w.archivedAt ?? null) !== null) {
    throw validationError('depositNeedsVnd', WALLET_ERROR);
  }
  return {
    id: w.id,
    name: w.name,
    currency: w.currency as CurrencyCode,
    kind: 'saving',
    startAmount: w.startAmount,
    startDate: w.startDate,
    startCostVnd: w.startCostVnd ?? null,
    archived: false,
  };
}

/** The wallet's balance today, from the same cached source the wallet screen shows. */
async function walletBalanceToday(db: Db, userId: string, walletId: string): Promise<number> {
  const summary = await loadCachedWalletsSummary(db, userId);
  return summary.walletBalances.get(walletId) ?? 0;
}

export async function findDeposit(db: Db, userId: string, id: string): Promise<DepositRow | undefined> {
  return db.select().from(personalTermDeposits)
    .where(and(eq(personalTermDeposits.id, id), eq(personalTermDeposits.userId, userId))).get();
}

async function loadDeposit(db: Db, userId: string, id: string): Promise<DepositRow> {
  const row = await findDeposit(db, userId, id);
  if (!row) {
    throw new ApiError('NOT_FOUND', 404, 'Deposit not found');
  }
  return row;
}

function requireActive(d: DepositRow): void {
  if (d.status !== 'active') {
    throw new ApiError('CONFLICT', 409, 'Deposit is not active');
  }
}

function requireObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
  return raw as Record<string, unknown>;
}

function requireInt(v: unknown, message: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
    throw new ApiError('VALIDATION', 422, message);
  }
  return v;
}

function optionalId(value: unknown, field: string): string | undefined {
  if (value === undefined) return;
  if (typeof value !== 'string' || !value.trim() || value.length > 128) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return value;
}

function parseReservationInput(b: Record<string, unknown>) {
  const reservationId = b.reservationId === null ? null : optionalId(b.reservationId, 'reservationId');
  let fundingLots: TermDepositInput['fundingLots'];
  if (b.fundingLots !== undefined) {
    if (!Array.isArray(b.fundingLots) || b.fundingLots.length > 50) {
      throw new ApiError('VALIDATION', 422, 'Invalid deposit funding lots');
    }
    fundingLots = b.fundingLots.map((part) => {
      const lot = requireObject(part);
      const lotId = optionalId(lot.lotId, 'lotId');
      const amount = requireInt(lot.amount, 'Invalid funding lot amount');
      if (!lotId || amount <= 0) throw new ApiError('VALIDATION', 422, 'Invalid funding lot');
      return { lotId, amount };
    });
  }
  return { reservationId, fundingLots, requestId: optionalId(b.requestId, 'requestId') };
}

function parseCashWalletId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim() || value.length > 128) {
    throw new ApiError('VALIDATION', 422, 'Invalid cashWalletId');
  }
  return value;
}

function parseLoanId(value: unknown): string | null | undefined {
  return value === null ? null : optionalId(value, 'loanId');
}

function parseDepositInput(raw: unknown): TermDepositInput {
  const b = requireObject(raw);
  if (typeof b.walletId !== 'string' || b.walletId.length === 0) {
    throw new ApiError('VALIDATION', 422, 'Invalid walletId');
  }
  return {
    walletId: b.walletId,
    cashWalletId: parseCashWalletId(b.cashWalletId),
    amount: requireInt(b.amount, 'Invalid amount'),
    rateBps: requireInt(b.rateBps, 'Invalid rate'),
    startDate: requireDate(b.startDate),
    endDate: requireDate(b.endDate),
    note: parseNote(b.note),
    // Stay undefined when not sent, so an older client's request fingerprint is unchanged.
    tags: b.tags === undefined ? undefined : parseTags(b.tags),
    loanId: parseLoanId(b.loanId),
    ...parseReservationInput(b),
  };
}

async function writeDeposit<T>(
  db: Db, userId: string, now: string, requestId: string | undefined, payload: unknown,
  prepare: () => Promise<{ items: BatchItem<'sqlite'>[]; result: T }>,
): Promise<T> {
  if (requestId) {
    const fingerprint = await sha256Hex(JSON.stringify(payload));
    return commitWithReservationReceipt(db, userId, requestId, fingerprint, now, prepare);
  }
  const { items, result } = await prepare();
  await commitReservationAwareWrite(db, userId, () => items);
  return result;
}

function assertValid(input: TermDepositInput, today: string): void {
  const err = validateDepositInput(input, today);
  if (err) {
    throw new ApiError('VALIDATION', 422, err);
  }
}

export function termDepositRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/personal/deposits', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const statusRaw = c.req.query('status') ?? 'active';
    if (statusRaw !== 'active' && statusRaw !== 'all') {
      throw new ApiError('VALIDATION', 422, 'Invalid status');
    }
    const walletId = c.req.query('walletId');
    const db = getDb(c.env);

    const rows = await db
      .select({
        deposit: personalTermDeposits,
        reservationId: personalReservationHoldings.reservationId,
        actualInterest: personalTransactions.amount,
        cashWalletId: sql<string | null>`(
          SELECT pt.wallet_id FROM personal_transactions pt
          WHERE pt.user_id = ${personalTermDeposits.userId}
            AND pt.parent_tx_id = ${personalTermDeposits.depositTxId}
            AND pt.type = 'transfer_out'
          LIMIT 1
        )`,
      })
      .from(personalTermDeposits)
      .leftJoin(personalReservationHoldings, and(
        eq(personalReservationHoldings.userId, personalTermDeposits.userId),
        eq(personalReservationHoldings.depositId, personalTermDeposits.id),
        isNull(personalReservationHoldings.releasedAt),
      ))
      .leftJoin(personalTransactions, and(
        eq(personalTransactions.userId, personalTermDeposits.userId),
        eq(personalTransactions.id, personalTermDeposits.interestTxId),
      ))
      .where(
        and(
          eq(personalTermDeposits.userId, user.id),
          walletId ? eq(personalTermDeposits.walletId, walletId) : undefined,
          statusRaw === 'active' ? eq(personalTermDeposits.status, 'active') : undefined,
        ),
      )
      .orderBy(asc(personalTermDeposits.endDate), asc(personalTermDeposits.createdAt))
      .all();

    const tags = await loadDepositTags(db, user.id);
    const body: TermDepositsResponse = {
      deposits: rows.map(({ deposit, reservationId, actualInterest, cashWalletId }) => toDepositView({
        ...deposit, reservationId, actualInterest, cashWalletId, tags: tags.get(deposit.depositTxId),
      })),
    };
    return c.json(body, 200);
  });

  app.post('/me/personal/deposits', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const input = parseDepositInput(await parseJson(c));
    const db = getDb(c.env);
    const device = c.get('deviceHash') ?? null;
    const now = nowIso();
    const today = vnDate(new Date());

    const result = await writeDeposit(db, user.id, now, input.requestId, ['open-deposit', input], async () => {
      assertValid(input, today);
      const cashWalletId =
        input.cashWalletId && input.cashWalletId !== input.walletId ? input.cashWalletId : null;
      if (cashWalletId && input.fundingLots?.length) {
        throw new ApiError('VALIDATION', 422, 'Funding lots cannot be used with a cash wallet.');
      }
      const reservations = await loadDepositReservations(
        db,
        user.id,
        input.walletId,
        now,
        cashWalletId ? [cashWalletId] : [],
      );
      const parentWallet = await requireDepositWallet(db, user.id, input.walletId);
      const cashWallet = cashWalletId
        ? await loadWalletInfoAllowArchived(db, user.id, cashWalletId)
        : null;
      if (cashWallet) {
        requireCashWallet(parentWallet, cashWallet);
      }
      const loanId = input.loanId ?? null;
      if (loanId) {
        requireActiveLoan(requireLoanHistory(await loadLoanHistory(db, user.id, loanId)));
      }
      const reservationId = input.reservationId ?? null;
      if (reservationId) await requireReservationPurpose(db, user.id, reservationId);
      const endedAlready = input.endDate <= today;
      if (cashWallet) {
        if (input.amount > reservations.availableCash(cashWallet.id)) {
          throw validationError('depositExceedsBalance', 'Deposit exceeds wallet balance');
        }
      } else if (!endedAlready && input.amount > await walletBalanceToday(db, user.id, input.walletId)) {
        // A historical, already returned deposit from own cash nets only the interest into today's balance.
        throw validationError('depositExceedsBalance', 'Deposit exceeds wallet balance');
      }
      await ensureFixedCategories(db, user.id);

      const row: DepositRow = {
        loanId,
        id: newId(), userId: user.id, walletId: input.walletId, amount: input.amount, rateBps: input.rateBps,
        startDate: input.startDate, endDate: input.endDate, status: 'active', depositTxId: newId(),
        principalTxId: null, interestTxId: null, remindedBeforeFor: endedAlready ? input.endDate : null,
        remindedDayFor: endedAlready ? input.endDate : null, note: input.note ?? null, closedAt: null,
        createdAt: now, updatedAt: now,
      };
      const legIds = cashWallet ? { transferId: newId(), outId: newId(), inId: newId() } : null;
      reservations.open(row, reservationId, input.fundingLots, row.startDate, Boolean(cashWallet));
      if (cashWallet && legIds) {
        reservations.spendFromCashWallet(cashWallet.id, row.amount, row.startDate, legIds.outId);
      }
      const maturity = endedAlready ? maturityStmts(db, user.id, row, now, reservations) : null;
      if (cashWallet) {
        reservations.checkCash(-row.amount, cashWallet.id);
        if (maturity) reservations.checkCash(row.amount + maturity.interest, row.walletId);
      } else {
        reservations.checkCash(maturity ? maturity.interest : -row.amount);
      }
      const { tags, insertStmts: tagStmts } = await planTags(db, user.id, input.tags ?? [], now);
      const tagNames = tags.map((t) => t.name);
      const v = personalVersionExpr(user.id);
      const linkedSpec: LinkedMoveSpec | null =
        cashWallet && legIds
          ? {
              parentId: row.depositTxId,
              parentCreatedAt: now,
              direction: 'to_parent',
              parentWallet,
              cashWallet,
              amount: row.amount,
              date: row.startDate,
              time: null,
              ids: legIds,
            }
          : null;

      const activityStmts: BatchItem<'sqlite'>[] = [];
      if (maturity) {
        const batchItems: BatchPreviewItem[] = [
          { transactionId: row.depositTxId, note: DEPOSIT_NOTE, amount: row.amount, currency: 'VND' },
          { transactionId: maturity.row.principalTxId!, note: PRINCIPAL_NOTE, amount: row.amount, currency: 'VND' },
          ...(maturity.row.interestTxId
            ? [{ transactionId: maturity.row.interestTxId, note: INTEREST_NOTE, amount: maturity.interest, currency: 'VND' as const }]
            : []),
        ];
        activityStmts.push(
          personalActivityStmt(db, {
            userId: user.id,
            action: 'batch_added',
            origin: 'deposit',
            batchRef: `deposit:${newId()}`,
            details: { batch: buildBatchSnapshot(batchItems, row.note ?? DEPOSIT_NOTE) },
            device,
            now,
          }),
        );
      } else {
        const snapshots = await snapshotWithDbTags(db, user.id, [
          {
            id: row.depositTxId,
            walletId: row.walletId,
            type: 'expense',
            amount: row.amount,
            currency: 'VND',
            categoryId: fixedCategoryId(user.id, TERM_DEPOSIT_CATEGORY_KEY),
            transferId: null,
            counterpartWalletId: null,
            date: row.startDate,
            time: null,
            note: DEPOSIT_NOTE,
            tags: [],
          },
        ]);
        const snapshot = snapshots.get(row.depositTxId);
        if (snapshot) {
          activityStmts.push(
            personalActivityStmt(db, {
              userId: user.id,
              action: 'entry_added',
              origin: 'deposit',
              transactionId: row.depositTxId,
              details: { entry: { ...snapshot, tags: tagNames } },
              device,
              now,
            }),
          );
        }
      }

      return {
        items: [
          reservations.guard(db, true),
          ...tagStmts,
          db.insert(personalTransactions).values({
            id: row.depositTxId, userId: user.id, walletId: row.walletId, type: 'expense', amount: row.amount,
            categoryId: fixedCategoryId(user.id, TERM_DEPOSIT_CATEGORY_KEY), transferId: null,
            date: row.startDate, time: null, note: DEPOSIT_NOTE, excludeFromReports: 1, source: 'manual',
            externalRef: null, createdAt: now, updatedAt: now, syncVersion: v,
          }),
          ...tags.map((tag) => db.insert(personalTransactionTags).values({
            transactionId: row.depositTxId, tagId: tag.id,
          })),
          db.insert(personalTermDeposits).values(row),
          ...(linkedSpec ? linkedMoveStmts(db, user.id, null, linkedSpec, v, now) : []),
          ...(maturity?.stmts ?? []),
          ...reservations.statements(db),
          ...activityStmts,
        ],
        result: { deposit: toDepositView({ ...(maturity?.row ?? row), reservationId, cashWalletId, tags: tagNames }) },
      };
    });
    return c.json(result, 201);
  });

  app.patch('/me/personal/deposits/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const b = requireObject(await parseJson(c));
    const db = getDb(c.env);
    const device = c.get('deviceHash') ?? null;
    const now = nowIso();
    const today = vnDate(new Date());

    const patch = {
      walletId: b.walletId,
      cashWalletId: parseCashWalletId(b.cashWalletId),
      amount: b.amount === undefined ? undefined : requireInt(b.amount, 'Invalid amount'),
      rateBps: b.rateBps === undefined ? undefined : requireInt(b.rateBps, 'Invalid rate'),
      startDate: b.startDate === undefined ? undefined : requireDate(b.startDate),
      endDate: b.endDate === undefined ? undefined : requireDate(b.endDate),
      note: b.note === undefined ? undefined : parseNote(b.note),
      tags: b.tags === undefined ? undefined : parseTags(b.tags),
      loanId: parseLoanId(b.loanId),
      ...parseReservationInput(b),
    };
    const result = await writeDeposit(db, user.id, now, patch.requestId, ['edit-deposit', id, patch], async () => {
      const initial = await loadDeposit(db, user.id, id);
      const walletId = initial.walletId;
      const currentLinked = await loadLinkedMove(db, user.id, initial.depositTxId);
      const currentCashWalletId = currentLinked?.outWalletId ?? null;
      const rawNextCashWalletId =
        patch.cashWalletId === undefined ? currentCashWalletId : patch.cashWalletId;
      const nextCashWalletId =
        rawNextCashWalletId && rawNextCashWalletId !== walletId ? rawNextCashWalletId : null;
      const extraWallets = [currentCashWalletId, nextCashWalletId].filter(
        (w): w is string => w !== null,
      );
      const reservations = await loadDepositReservations(db, user.id, walletId, now, extraWallets);
      const current = await loadDeposit(db, user.id, id);
      requireActive(current);
      if (patch.walletId !== undefined && patch.walletId !== walletId) {
        throw new ApiError('VALIDATION', 422, 'walletId cannot change');
      }
      if (nextCashWalletId && patch.fundingLots?.length) {
        throw new ApiError('VALIDATION', 422, 'Funding lots cannot be used with a cash wallet.');
      }
      const next: TermDepositInput = {
        ...patch, walletId, cashWalletId: nextCashWalletId,
        amount: patch.amount ?? current.amount, rateBps: patch.rateBps ?? current.rateBps,
        startDate: patch.startDate ?? current.startDate, endDate: patch.endDate ?? current.endDate,
        note: patch.note === undefined ? current.note : patch.note,
      };
      assertValid(next, today);
      const nextLoanId = patch.loanId === undefined ? current.loanId : patch.loanId;
      if (nextLoanId && nextLoanId !== current.loanId) {
        requireActiveLoan(requireLoanHistory(await loadLoanHistory(db, user.id, nextLoanId)));
      }
      if (next.reservationId) await requireReservationPurpose(db, user.id, next.reservationId);

      const parentWallet = await loadWalletInfoAllowArchived(db, user.id, walletId);
      const nextCashWallet = nextCashWalletId
        ? await loadWalletInfoAllowArchived(db, user.id, nextCashWalletId)
        : null;
      if (nextCashWallet) {
        if (nextCashWallet.id !== currentCashWalletId) {
          requireCashWallet(parentWallet, nextCashWallet);
        } else if (nextCashWallet.currency !== parentWallet.currency) {
          throw new ApiError('VALIDATION', 422, 'Cash wallet currency must match');
        }
      }

      const endedAlready = next.endDate <= today;
      if (nextCashWallet) {
        if (nextCashWallet.id === currentCashWalletId) {
          if (
            next.amount !== current.amount &&
            next.amount > reservations.availableCash(nextCashWallet.id) + current.amount
          ) {
            throw validationError('depositExceedsBalance', 'Deposit exceeds wallet balance');
          }
        } else if (next.amount > reservations.availableCash(nextCashWallet.id)) {
          throw validationError('depositExceedsBalance', 'Deposit exceeds wallet balance');
        }
      } else if (currentCashWalletId !== null) {
        if (!endedAlready && next.amount > await walletBalanceToday(db, user.id, walletId)) {
          throw validationError('depositExceedsBalance', 'Deposit exceeds wallet balance');
        }
      } else if (
        next.amount !== current.amount &&
        next.amount > (await walletBalanceToday(db, user.id, walletId)) + current.amount
      ) {
        throw validationError('depositExceedsBalance', 'Deposit exceeds wallet balance');
      }

      const updated: DepositRow = {
        ...current, loanId: nextLoanId, amount: next.amount, rateBps: next.rateBps,
        startDate: next.startDate, endDate: next.endDate, note: next.note ?? null, updatedAt: now,
      };
      const payerModeChanged = Boolean(nextCashWalletId) !== Boolean(currentCashWalletId);
      if (
        updated.amount !== current.amount ||
        updated.startDate !== current.startDate ||
        next.fundingLots !== undefined ||
        payerModeChanged
      ) {
        reservations.correct(current, updated, next, today, Boolean(nextCashWallet));
      }
      if (next.reservationId !== undefined) reservations.assign(updated, next.reservationId, today);
      const reservationId = reservations.activeHolding(id)?.reservationId ?? null;

      const legIds = nextCashWallet
        ? currentLinked
          ? { transferId: currentLinked.transferId, outId: currentLinked.outId, inId: currentLinked.inId }
          : { transferId: newId(), outId: newId(), inId: newId() }
        : null;
      const legsChanged =
        nextCashWalletId !== currentCashWalletId ||
        updated.amount !== current.amount ||
        updated.startDate !== current.startDate;
      if (currentLinked && legsChanged) {
        reservations.reverseCashWalletSpend(currentLinked.outId, !nextCashWallet);
      }
      if (nextCashWallet && legIds && (!currentLinked || legsChanged)) {
        reservations.spendFromCashWallet(nextCashWallet.id, updated.amount, updated.startDate, legIds.outId);
      }

      if (endedAlready) await ensureFixedCategories(db, user.id);
      const maturity = endedAlready ? maturityStmts(db, user.id, updated, now, reservations) : null;

      const cashDeltas = new Map<string, number>();
      const addDelta = (wid: string, d: number) => cashDeltas.set(wid, (cashDeltas.get(wid) ?? 0) + d);
      addDelta(currentCashWalletId ?? walletId, current.amount);
      addDelta(nextCashWalletId ?? walletId, -updated.amount);
      if (maturity) {
        addDelta(walletId, updated.amount + maturity.interest);
      }
      for (const [wid, delta] of cashDeltas) {
        reservations.checkCash(delta, wid);
      }

      const v = personalVersionExpr(user.id);
      const linkedSpec: LinkedMoveSpec | null =
        nextCashWallet && legIds
          ? {
              parentId: current.depositTxId,
              parentCreatedAt: current.createdAt,
              direction: 'to_parent',
              parentWallet,
              cashWallet: nextCashWallet,
              amount: updated.amount,
              date: updated.startDate,
              time: null,
              ids: legIds,
            }
          : null;
      const removingLegs = Boolean(currentLinked && !linkedSpec);
      const linkedStmts = linkedMoveStmts(db, user.id, currentLinked, linkedSpec, v, now);
      const reservationStmts = removingLegs
        ? reservations.statements(db, undefined, [currentLinked!.outId, currentLinked!.inId])
        : reservations.statements(db);

      const currentTags = (await loadDepositTags(db, user.id, current.depositTxId)).get(current.depositTxId) ?? [];
      const planned = patch.tags === undefined ? null : await planTags(db, user.id, patch.tags, now);
      const nextTags = planned?.tags.map((t) => t.name) ?? currentTags;
      const tagsChanged = JSON.stringify([...nextTags].sort()) !== JSON.stringify([...currentTags].sort());
      const tagStmts: BatchItem<'sqlite'>[] = planned && tagsChanged
        ? [
            ...planned.insertStmts,
            asItem(db.delete(personalTransactionTags)
              .where(eq(personalTransactionTags.transactionId, current.depositTxId))),
            ...planned.tags.map((tag) => asItem(db.insert(personalTransactionTags).values({
              transactionId: current.depositTxId, tagId: tag.id,
            }))),
          ]
        : [];

      const activityStmts: BatchItem<'sqlite'>[] = [];
      if (maturity) {
        if (maturity.row.interestTxId) {
          const batchItems: BatchPreviewItem[] = [
            { transactionId: maturity.row.principalTxId!, note: PRINCIPAL_NOTE, amount: updated.amount, currency: 'VND' },
            { transactionId: maturity.row.interestTxId, note: INTEREST_NOTE, amount: maturity.interest, currency: 'VND' },
          ];
          activityStmts.push(
            personalActivityStmt(db, {
              userId: user.id,
              action: 'batch_added',
              origin: 'deposit',
              batchRef: `deposit:${newId()}`,
              details: { batch: buildBatchSnapshot(batchItems, updated.note ?? DEPOSIT_NOTE) },
              device,
              now,
            }),
          );
        } else {
          const snapshots = await snapshotWithDbTags(db, user.id, [
            {
              id: maturity.row.principalTxId!,
              walletId: updated.walletId,
              type: 'income',
              amount: updated.amount,
              currency: 'VND',
              categoryId: fixedCategoryId(user.id, TERM_DEPOSIT_RETURN_CATEGORY_KEY),
              transferId: null,
              counterpartWalletId: null,
              date: updated.endDate,
              time: null,
              note: PRINCIPAL_NOTE,
              tags: [],
            },
          ]);
          const snapshot = snapshots.get(maturity.row.principalTxId!);
          if (snapshot) {
            activityStmts.push(
              personalActivityStmt(db, {
                userId: user.id,
                action: 'entry_added',
                origin: 'deposit',
                transactionId: maturity.row.principalTxId!,
                details: { entry: snapshot },
                device,
                now,
              }),
            );
          }
        }
      }
      if (tagsChanged || (!maturity && legsChanged)) {
        const snapshots = await snapshotWithDbTags(db, user.id, [
          {
            id: current.depositTxId,
            walletId: current.walletId,
            type: 'expense',
            amount: current.amount,
            currency: 'VND',
            categoryId: fixedCategoryId(user.id, TERM_DEPOSIT_CATEGORY_KEY),
            transferId: null,
            counterpartWalletId: null,
            date: current.startDate,
            time: null,
            note: DEPOSIT_NOTE,
            tags: [],
          },
        ]);
        const before = snapshots.get(current.depositTxId);
        if (before) {
          const after = { ...before, amount: updated.amount, date: updated.startDate, tags: nextTags };
          const changes = entryChanges(before, after);
          if (nextCashWalletId !== currentCashWalletId) {
            const previous = currentCashWalletId
              ? await loadWalletInfoAllowArchived(db, user.id, currentCashWalletId)
              : parentWallet;
            changes.push({ field: 'cashWallet', from: previous.name, to: (nextCashWallet ?? parentWallet).name });
          }
          if (changes.length > 0) {
            activityStmts.push(
              personalActivityStmt(db, {
                userId: user.id,
                action: 'entry_edited',
                origin: 'deposit',
                transactionId: current.depositTxId,
                details: { entry: after, changes },
                device,
                now,
              }),
            );
          }
        }
      }

      return {
        items: [
          reservations.guard(db, true),
          db.update(personalTransactions)
            .set({ amount: updated.amount, date: updated.startDate, syncVersion: v, updatedAt: now })
            .where(and(eq(personalTransactions.id, current.depositTxId), eq(personalTransactions.userId, user.id))),
          db.update(personalTermDeposits)
            .set({
              loanId: updated.loanId,
              amount: updated.amount, rateBps: updated.rateBps, startDate: updated.startDate, endDate: updated.endDate,
              note: updated.note, updatedAt: now,
              ...(endedAlready ? { remindedBeforeFor: updated.endDate, remindedDayFor: updated.endDate } : {}),
            })
            .where(and(eq(personalTermDeposits.id, id), eq(personalTermDeposits.userId, user.id))),
          ...(removingLegs ? [] : linkedStmts),
          ...(maturity?.stmts ?? []),
          ...reservationStmts,
          ...(removingLegs ? linkedStmts : []),
          ...tagStmts,
          ...activityStmts,
        ],
        result: {
          deposit: toDepositView({
            ...(maturity?.row ?? updated),
            reservationId,
            cashWalletId: nextCashWalletId,
            tags: nextTags,
          }),
        },
      };
    });
    return c.json(result, 200);
  });

  app.post('/me/personal/deposits/:id/close', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);
    const device = c.get('deviceHash') ?? null;
    const now = nowIso();
    const today = vnDate(new Date());

    const raw = requireObject(await c.req.json().catch(() => ({})));
    const input: TermDepositCloseInput = {
      date: raw.date === undefined ? undefined : requireDate(raw.date),
      interest: raw.interest === undefined ? 0 : requireInt(raw.interest, 'Invalid interest'),
      requestId: optionalId(raw.requestId, 'requestId'),
    };
    const result = await writeDeposit(db, user.id, now, input.requestId, ['close-deposit', id, input], async () => {
      const { walletId } = await loadDeposit(db, user.id, id);
      const reservations = await loadDepositReservations(db, user.id, walletId, now);
      const current = await loadDeposit(db, user.id, id);
      requireActive(current);
      const date = input.date ?? today;
      const interest = input.interest ?? 0;
      if (interest < 0 || !Number.isSafeInteger(current.amount + interest)) {
        throw new ApiError('VALIDATION', 422, 'Invalid interest');
      }
      if (date < current.startDate || date >= current.endDate || date > today) {
        throw new ApiError('VALIDATION', 422, 'Close date must be on or after the start date, before the end date and not in the future');
      }
      await ensureFixedCategories(db, user.id);
      const currentLinked = await loadLinkedMove(db, user.id, current.depositTxId);
      const closing = depositReturnStmts(db, user.id, current, now, reservations, { date, interest, status: 'closed_early' });
      reservations.checkCash(current.amount + interest);
      const reservationId = reservations.activeHolding(id)?.reservationId ?? null;
      const tags = (await loadDepositTags(db, user.id, current.depositTxId)).get(current.depositTxId);

      const activityStmts: BatchItem<'sqlite'>[] = [];
      if (closing.row.interestTxId) {
        const batchItems: BatchPreviewItem[] = [
          { transactionId: closing.row.principalTxId!, note: CLOSE_EARLY_NOTE, amount: current.amount, currency: 'VND' },
          { transactionId: closing.row.interestTxId, note: INTEREST_NOTE, amount: interest, currency: 'VND' },
        ];
        activityStmts.push(
          personalActivityStmt(db, {
            userId: user.id,
            action: 'batch_added',
            origin: 'deposit',
            batchRef: `deposit:${newId()}`,
            details: { batch: buildBatchSnapshot(batchItems, current.note ?? CLOSE_EARLY_NOTE) },
            device,
            now,
          }),
        );
      } else {
        const snapshots = await snapshotWithDbTags(db, user.id, [
          {
            id: closing.row.principalTxId!,
            walletId: current.walletId,
            type: 'income',
            amount: current.amount,
            currency: 'VND',
            categoryId: fixedCategoryId(user.id, TERM_DEPOSIT_RETURN_CATEGORY_KEY),
            transferId: null,
            counterpartWalletId: null,
            date,
            time: null,
            note: CLOSE_EARLY_NOTE,
            tags: [],
          },
        ]);
        const snapshot = snapshots.get(closing.row.principalTxId!);
        if (snapshot) {
          activityStmts.push(
            personalActivityStmt(db, {
              userId: user.id,
              action: 'entry_added',
              origin: 'deposit',
              transactionId: closing.row.principalTxId!,
              details: { entry: snapshot },
              device,
              now,
            }),
          );
        }
      }

      return {
        items: [reservations.guard(db, true), ...closing.stmts, ...reservations.statements(db), ...activityStmts],
        result: {
          deposit: toDepositView({
            ...closing.row,
            reservationId,
            cashWalletId: currentLinked?.outWalletId ?? null,
            tags,
          }),
        },
      };
    });
    return c.json(result, 200);
  });

  app.delete('/me/personal/deposits/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);
    const device = c.get('deviceHash') ?? null;

    const now = nowIso();
    await writeDeposit(db, user.id, now, optionalId(c.req.query('requestId'), 'requestId'),
      ['delete-deposit', id], async () => {
        const expectedVersion = await reservationWriteVersion(db, user.id);
        const current = await loadDeposit(db, user.id, id);
        const currentLinked = await loadLinkedMove(db, user.id, current.depositTxId);
        const legIds = currentLinked ? [currentLinked.outId, currentLinked.inId] : [];
        const txIds = [
          current.depositTxId,
          current.principalTxId,
          current.interestTxId,
          ...legIds,
        ].filter((v): v is string => v !== null);
        const postings = await db.select({
          id: personalTransactions.id,
          walletId: personalTransactions.walletId,
          amount: personalTransactions.amount,
          type: personalTransactions.type,
          categoryId: personalTransactions.categoryId,
          assetId: personalTransactions.assetId,
          quantity: personalTransactions.quantity,
          transferId: personalTransactions.transferId,
          date: personalTransactions.date,
          time: personalTransactions.time,
          note: personalTransactions.note,
        })
          .from(personalTransactions)
          .where(and(eq(personalTransactions.userId, user.id), inArray(personalTransactions.id, txIds)));
        const cashDeltas = new Map<string, number>();
        for (const { walletId, amount, type } of postings) {
          cashDeltas.set(
            walletId,
            (cashDeltas.get(walletId) ?? 0) + (type === 'expense' || type === 'transfer_out' ? amount : -amount),
          );
        }
        const ledger = await loadReservationLedger(db, user.id, [...cashDeltas.keys()]);
        if (ledger.version !== expectedVersion) {
          throw new ApiError('CONFLICT', 409, 'Deposit postings changed. Refresh and try again.');
        }
        const reservations = new DepositReservations(ledger, user.id, current.walletId, now);
        reservations.remove(current, txIds);
        for (const [walletId, delta] of cashDeltas) reservations.checkCash(delta, walletId);

        const activityStmts: BatchItem<'sqlite'>[] = [];
        // The money moved for a direct deposit belongs to it, so it isn't logged as entries of its own.
        const ownPostings = postings.filter((p) => !legIds.includes(p.id));
        if (ownPostings.length === 1) {
          const p = ownPostings[0]!;
          const snapshots = await snapshotWithDbTags(db, user.id, [
            {
              id: p.id,
              walletId: p.walletId,
              type: p.type as PersonalEntryType,
              amount: p.amount,
              currency: 'VND',
              categoryId: p.categoryId ?? null,
              assetId: p.assetId ?? null,
              quantity: p.quantity ?? null,
              transferId: p.transferId ?? null,
              counterpartWalletId: null,
              date: p.date,
              time: p.time ?? null,
              note: p.note ?? null,
              tags: [],
            },
          ]);
          const snapshot = snapshots.get(p.id);
          if (snapshot) {
            activityStmts.push(
              personalActivityStmt(db, {
                userId: user.id,
                action: 'entry_deleted',
                origin: 'deposit',
                transactionId: p.id,
                details: { entry: snapshot },
                device,
                now,
              }),
            );
          }
        } else if (ownPostings.length > 1) {
          const batchItems: BatchPreviewItem[] = ownPostings.map((p) => ({
            transactionId: p.id,
            note: p.note ?? null,
            amount: p.amount,
            currency: 'VND',
          }));
          activityStmts.push(
            personalActivityStmt(db, {
              userId: user.id,
              action: 'entry_deleted',
              origin: 'deposit',
              transactionId: null,
              details: { batch: buildBatchSnapshot(batchItems, current.note ?? DEPOSIT_NOTE) },
              device,
              now,
            }),
          );
        }

        return {
          items: [
            reservations.guard(db, true),
            ...reservations.statements(db, { id, txIds }),
            recordDeletions(db, user.id, sql`id IN (${sql.join(txIds.map((t) => sql`${t}`), sql`, `)})`),
            db.delete(personalTermDeposits)
              .where(and(eq(personalTermDeposits.id, id), eq(personalTermDeposits.userId, user.id))),
            db.delete(personalTransactions)
              .where(and(inArray(personalTransactions.id, txIds), eq(personalTransactions.userId, user.id))),
            ...(currentLinked ? [markAllNonVndOrInvestmentReplayStmt(db, user.id, now)] : []),
            ...activityStmts,
          ],
          result: true,
        };
      });

    return c.body(null, 204);
  });

  return app;
}
