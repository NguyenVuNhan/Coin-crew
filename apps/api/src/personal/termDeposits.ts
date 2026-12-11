import { Hono } from 'hono';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalTermDeposits,
  personalTransactions,
  personalWallets,
  personalWalletSettings,
} from '@cc/api-db/schema';
import { commitPersonalWrite, personalVersionExpr, recordDeletions } from '@cc/api-db/personalSync';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, validationError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  TERM_DEPOSIT_CATEGORY_KEY,
  TERM_DEPOSIT_RETURN_CATEGORY_KEY,
  depositInterest,
  validateDepositInput,
  vnDate,
  type TermDepositInput,
  type TermDepositView,
  type TermDepositsResponse,
} from '@cc/core';
import { ensureFixedCategories, fixedCategoryId } from './fixedCategories';
import { parseNote } from './entryInput';
import { parseJson, requireDate } from './validate';
import { loadCachedWalletsSummary } from './wallets';

export type DepositRow = typeof personalTermDeposits.$inferSelect;

const DEPOSIT_NOTE = 'Gửi tiết kiệm';
const PRINCIPAL_NOTE = 'Tiết kiệm đáo hạn · tiền gốc';
const INTEREST_NOTE = 'Lãi tiết kiệm';
const CLOSE_EARLY_NOTE = 'Tất toán trước hạn';

const WALLET_ERROR = 'Deposits need a VND saving wallet';

function asItem(q: unknown): BatchItem<'sqlite'> {
  return q as BatchItem<'sqlite'>;
}

export function toDepositView(d: DepositRow): TermDepositView {
  const interest =
    d.status === 'closed_early' ? 0 : depositInterest(d.amount, d.rateBps, d.startDate, d.endDate);
  return {
    id: d.id,
    walletId: d.walletId,
    amount: d.amount,
    rateBps: d.rateBps,
    startDate: d.startDate,
    endDate: d.endDate,
    note: d.note ?? null,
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
): { stmts: BatchItem<'sqlite'>[]; principalTxId: string; interestTxId: string } {
  const v = personalVersionExpr(userId);
  const principalTxId = newId();
  const interestTxId = newId();
  const interest = depositInterest(d.amount, d.rateBps, d.startDate, d.endDate);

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
        date: d.endDate,
        time: null,
        note: PRINCIPAL_NOTE,
        excludeFromReports: 1,
        source: 'manual',
        externalRef: `deposit:${d.id}:principal`,
        createdAt: now,
        updatedAt: now,
        syncVersion: v,
      }),
    ),
  ];
  if (interest > 0) {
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
          date: d.endDate,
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
          status: 'matured',
          principalTxId,
          interestTxId: interest > 0 ? interestTxId : null,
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
  return { stmts, principalTxId, interestTxId };
}

/** Throws 409 when `txId` is a deposit's outgoing row or returned principal (they change only through the deposit). */
export async function assertNotLinkedDepositTx(db: Db, userId: string, txId: string): Promise<void> {
  const linked = await db
    .select({ id: personalTermDeposits.id })
    .from(personalTermDeposits)
    .where(
      and(
        eq(personalTermDeposits.userId, userId),
        or(eq(personalTermDeposits.depositTxId, txId), eq(personalTermDeposits.principalTxId, txId)),
      ),
    )
    .get();
  if (linked) {
    throw new ApiError('CONFLICT', 409, 'Edit this through the deposit');
  }
}

async function requireDepositWallet(db: Db, userId: string, walletId: string): Promise<void> {
  const w = await db
    .select({
      id: personalWallets.id,
      currency: personalWallets.currency,
      kind: personalWalletSettings.kind,
      archivedAt: personalWalletSettings.archivedAt,
    })
    .from(personalWallets)
    .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
    .where(and(eq(personalWallets.id, walletId), eq(personalWallets.userId, userId)))
    .get();
  if (!w || w.kind !== 'saving' || w.currency !== 'VND' || (w.archivedAt ?? null) !== null) {
    throw validationError('depositNeedsVnd', WALLET_ERROR);
  }
}

/** The wallet's balance today, from the same cached source the wallet screen shows. */
async function walletBalanceToday(db: Db, userId: string, walletId: string): Promise<number> {
  const summary = await loadCachedWalletsSummary(db, userId);
  return summary.walletBalances.get(walletId) ?? 0;
}

async function loadDeposit(db: Db, userId: string, id: string): Promise<DepositRow> {
  const row = await db
    .select()
    .from(personalTermDeposits)
    .where(and(eq(personalTermDeposits.id, id), eq(personalTermDeposits.userId, userId)))
    .get();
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

function parseDepositInput(raw: unknown): TermDepositInput {
  const b = requireObject(raw);
  if (typeof b.walletId !== 'string' || b.walletId.length === 0) {
    throw new ApiError('VALIDATION', 422, 'Invalid walletId');
  }
  return {
    walletId: b.walletId,
    amount: requireInt(b.amount, 'Invalid amount'),
    rateBps: requireInt(b.rateBps, 'Invalid rate'),
    startDate: requireDate(b.startDate),
    endDate: requireDate(b.endDate),
    note: parseNote(b.note),
  };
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
      .select()
      .from(personalTermDeposits)
      .where(
        and(
          eq(personalTermDeposits.userId, user.id),
          walletId ? eq(personalTermDeposits.walletId, walletId) : undefined,
          statusRaw === 'active' ? eq(personalTermDeposits.status, 'active') : undefined,
        ),
      )
      .orderBy(asc(personalTermDeposits.endDate), asc(personalTermDeposits.createdAt))
      .all();

    const body: TermDepositsResponse = { deposits: rows.map(toDepositView) };
    return c.json(body, 200);
  });

  app.post('/me/personal/deposits', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const input = parseDepositInput(await parseJson(c));
    const db = getDb(c.env);
    const now = nowIso();
    const today = vnDate(new Date());

    assertValid(input, today);
    await requireDepositWallet(db, user.id, input.walletId);
    // A deposit that has already ended (catching up on an old one) nets only its interest into the wallet,
    // so today's balance does not limit it.
    if (input.endDate > today) {
      const balance = await walletBalanceToday(db, user.id, input.walletId);
      if (input.amount > balance) {
        throw validationError('depositExceedsBalance', 'Deposit exceeds wallet balance');
      }
    }
    await ensureFixedCategories(db, user.id);

    const id = newId();
    const depositTxId = newId();
    const endedAlready = input.endDate <= today;
    const row: DepositRow = {
      id,
      userId: user.id,
      walletId: input.walletId,
      amount: input.amount,
      rateBps: input.rateBps,
      startDate: input.startDate,
      endDate: input.endDate,
      status: 'active',
      depositTxId,
      principalTxId: null,
      interestTxId: null,
      remindedBeforeFor: endedAlready ? input.endDate : null,
      remindedDayFor: endedAlready ? input.endDate : null,
      note: input.note ?? null,
      closedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const maturity = endedAlready ? maturityStmts(db, user.id, row, now) : null;

    await commitPersonalWrite(db, user.id, (v) => [
      asItem(
        db.insert(personalTransactions).values({
          id: depositTxId,
          userId: user.id,
          walletId: input.walletId,
          type: 'expense',
          amount: input.amount,
          categoryId: fixedCategoryId(user.id, TERM_DEPOSIT_CATEGORY_KEY),
          transferId: null,
          date: input.startDate,
          time: null,
          note: DEPOSIT_NOTE,
          excludeFromReports: 1,
          source: 'manual',
          externalRef: null,
          createdAt: now,
          updatedAt: now,
          syncVersion: v,
        }),
      ),
      asItem(db.insert(personalTermDeposits).values(row)),
      ...(maturity ? maturity.stmts : []),
    ]);

    const saved = await loadDeposit(db, user.id, id);
    return c.json({ deposit: toDepositView(saved) }, 201);
  });

  app.patch('/me/personal/deposits/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const b = requireObject(await parseJson(c));
    const db = getDb(c.env);
    const now = nowIso();
    const today = vnDate(new Date());

    const current = await loadDeposit(db, user.id, id);
    requireActive(current);

    if (b.walletId !== undefined && b.walletId !== current.walletId) {
      throw new ApiError('VALIDATION', 422, 'walletId cannot change');
    }
    const next: TermDepositInput = {
      walletId: current.walletId,
      amount: b.amount !== undefined ? requireInt(b.amount, 'Invalid amount') : current.amount,
      rateBps: b.rateBps !== undefined ? requireInt(b.rateBps, 'Invalid rate') : current.rateBps,
      startDate: b.startDate !== undefined ? requireDate(b.startDate) : current.startDate,
      endDate: b.endDate !== undefined ? requireDate(b.endDate) : current.endDate,
      note: b.note !== undefined ? parseNote(b.note) : (current.note ?? null),
    };
    assertValid(next, today);

    if (next.amount !== current.amount) {
      const balance = await walletBalanceToday(db, user.id, current.walletId);
      if (next.amount > balance + current.amount) {
        throw validationError('depositExceedsBalance', 'Deposit exceeds wallet balance');
      }
    }

    const updated: DepositRow = {
      ...current,
      amount: next.amount,
      rateBps: next.rateBps,
      startDate: next.startDate,
      endDate: next.endDate,
      note: next.note ?? null,
      updatedAt: now,
    };
    const endedAlready = updated.endDate <= today;
    if (endedAlready) {
      await ensureFixedCategories(db, user.id);
    }
    const maturity = endedAlready ? maturityStmts(db, user.id, updated, now) : null;

    await commitPersonalWrite(db, user.id, (v) => [
      asItem(
        db
          .update(personalTransactions)
          .set({ amount: updated.amount, date: updated.startDate, syncVersion: v, updatedAt: now })
          .where(
            and(eq(personalTransactions.id, current.depositTxId), eq(personalTransactions.userId, user.id)),
          ),
      ),
      asItem(
        db
          .update(personalTermDeposits)
          .set({
            amount: updated.amount,
            rateBps: updated.rateBps,
            startDate: updated.startDate,
            endDate: updated.endDate,
            note: updated.note,
            ...(endedAlready ? { remindedBeforeFor: updated.endDate, remindedDayFor: updated.endDate } : {}),
            updatedAt: now,
          })
          .where(and(eq(personalTermDeposits.id, id), eq(personalTermDeposits.userId, user.id))),
      ),
      ...(maturity ? maturity.stmts : []),
    ]);

    const saved = await loadDeposit(db, user.id, id);
    return c.json({ deposit: toDepositView(saved) }, 200);
  });

  app.post('/me/personal/deposits/:id/close', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);
    const now = nowIso();
    const today = vnDate(new Date());

    const current = await loadDeposit(db, user.id, id);
    requireActive(current);
    // The day the bank paid the principal back (default today): on or after the start date, before the end date,
    // never in the future.
    const raw = await c.req.json().catch(() => ({}));
    const closeDate =
      raw && typeof raw === 'object' && 'date' in raw && (raw as { date?: unknown }).date !== undefined
        ? requireDate((raw as { date: unknown }).date)
        : today;
    if (closeDate < current.startDate || closeDate >= current.endDate || closeDate > today) {
      throw new ApiError('VALIDATION', 422, 'Close date must be on or after the start date, before the end date and not in the future');
    }
    await ensureFixedCategories(db, user.id);

    const principalTxId = newId();
    await commitPersonalWrite(db, user.id, (v) => [
      asItem(
        db.insert(personalTransactions).values({
          id: principalTxId,
          userId: user.id,
          walletId: current.walletId,
          type: 'income',
          amount: current.amount,
          categoryId: fixedCategoryId(user.id, TERM_DEPOSIT_RETURN_CATEGORY_KEY),
          transferId: null,
          date: closeDate,
          time: null,
          note: CLOSE_EARLY_NOTE,
          excludeFromReports: 1,
          source: 'manual',
          externalRef: `deposit:${id}:principal`,
          createdAt: now,
          updatedAt: now,
          syncVersion: v,
        }),
      ),
      asItem(
        db
          .update(personalTermDeposits)
          .set({ status: 'closed_early', principalTxId, interestTxId: null, closedAt: now, updatedAt: now })
          .where(
            and(
              eq(personalTermDeposits.id, id),
              eq(personalTermDeposits.userId, user.id),
              eq(personalTermDeposits.status, 'active'),
            ),
          ),
      ),
    ]);

    const saved = await loadDeposit(db, user.id, id);
    return c.json({ deposit: toDepositView(saved) }, 200);
  });

  app.delete('/me/personal/deposits/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);

    const current = await loadDeposit(db, user.id, id);
    // Any deposit can be deleted, returned or closed ones too (a back-dated entry with a wrong date must be
    // fixable): its own rows go with it, the deposit row and any principal and interest rows.
    const txIds = [current.depositTxId, current.principalTxId, current.interestTxId].filter(
      (v): v is string => v !== null,
    );

    await commitPersonalWrite(db, user.id, () => [
      asItem(
        db
          .delete(personalTermDeposits)
          .where(and(eq(personalTermDeposits.id, id), eq(personalTermDeposits.userId, user.id))),
      ),
      recordDeletions(db, user.id, sql`id IN (${sql.join(txIds.map((t) => sql`${t}`), sql`, `)})`),
      asItem(
        db
          .delete(personalTransactions)
          .where(and(inArray(personalTransactions.id, txIds), eq(personalTransactions.userId, user.id))),
      ),
    ]);

    return c.body(null, 204);
  });

  return app;
}
