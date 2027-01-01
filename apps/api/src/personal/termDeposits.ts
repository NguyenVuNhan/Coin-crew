import { alias } from 'drizzle-orm/sqlite-core';
import { Hono } from 'hono';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalContractLoans,
  personalTermDeposits,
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
  DEPOSIT_PRINCIPAL_NOTE,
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
import { entryChanges, type GroupSaving } from '@cc/api-domain';
import { splitByShares, type SavingShare } from '@cc/core-loans';
import { markAllNonVndOrInvestmentReplayStmt } from './balanceCache';
import { planTags, type WalletInfo } from './entryWrite';
import { buildBatchSnapshot, snapshotWithDbTags, type BatchPreviewItem } from './activityLog';
import { ensureFixedCategories, fixedCategoryId } from './fixedCategories';
import { parseNote, parseTags } from './entryInput';
import { linkedMoveStmts, loadLinkedMove, requireCashWallet, type LinkedMoveSpec } from './linkedMove';
import {
  applyOldLoanId,
  depositLinksMetaQuery,
  finalShareStmt,
  indexDepositLinks,
  linkStmts,
  parseDepositLoans,
  requireOwnActiveLoans,
  savingLinks,
  type DepositLink,
} from './depositLoans';
import { loadSavingsGroup, loadSavingsGroupWith } from './loanSavings';
import { parseJson, requireDate } from './validate';
import { loadCachedWalletsSummary } from './wallets';
import { commitGuardedWrite, commitWithWriteReceipt, personalWriteVersion, requireWriteVersion } from './writeGuards';

export type DepositRow = typeof personalTermDeposits.$inferSelect;

const DEPOSIT_NOTE = 'Gửi tiết kiệm';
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
    returnParts?: TermDepositView['returnParts'];
    returnedOn?: string | null; returnChanged?: boolean; returnAnnotated?: boolean;
    actualInterest?: number | null; cashWalletId?: string | null; tags?: string[];
    loanLinks?: DepositLink[];
  },
): TermDepositView {
  // A returned deposit shows what was booked, which may have been corrected on the interest entry.
  const interest = d.status !== 'active' && d.actualInterest != null ? d.actualInterest
    : d.status === 'closed_early' ? 0 : depositInterest(d.amount, d.rateBps, d.startDate, d.endDate);
  // Newly written returns are always posted to their VND saving wallet.
  const location = { walletId: d.walletId, date: d.returnedOn ?? d.endDate, currency: 'VND' as const };
  const returnParts = d.returnParts ?? {
    principal: d.principalTxId ? { ...location, amount: d.amount } : null,
    interest: d.interestTxId ? { ...location, amount: interest } : null,
  };
  const loanLinks = d.loanLinks ?? (d.loanId ? [{ loanId: d.loanId, typedAmount: null, finalAmount: null }] : []);
  return {
    id: d.id,
    loanId: loanLinks[0]?.loanId ?? null,
    loanLinks,
    reservationId: null,
    walletId: d.walletId,
    cashWalletId: d.cashWalletId ?? null,
    amount: d.amount,
    rateBps: d.rateBps,
    startDate: d.startDate,
    endDate: d.endDate,
    note: d.note ?? null,
    tags: d.tags ?? [],
    status: d.status,
    updatedAt: d.updatedAt,
    returnedOn: d.returnedOn ?? (d.status === 'matured' ? d.endDate : null),
    returnChanged: d.returnChanged ?? false,
    returnAnnotated: d.returnAnnotated ?? false,
    interest,
    returnParts,
    returnAmount: d.returnParts
      ? [d.returnParts.principal, d.returnParts.interest].reduce((sum, part) =>
          sum + (part?.currency === 'VND' ? part.amount : 0), 0)
      : d.amount + interest,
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
) {
  return depositReturnStmts(db, userId, d, now, {
    date: d.endDate, interest: depositInterest(d.amount, d.rateBps, d.startDate, d.endDate), status: 'matured',
  });
}

function depositReturnStmts(
  db: Db, userId: string, d: DepositRow, now: string,
  { date, interest, status }: { date: string; interest: number; status: 'matured' | 'closed_early' },
) {
  const v = personalVersionExpr(userId);
  const updatedAt = now > d.updatedAt ? now : new Date(Date.parse(d.updatedAt) + 1).toISOString();
  const principalTxId = newId();
  const interestTxId = interest > 0 ? newId() : null;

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
        note: status === 'matured' ? DEPOSIT_PRINCIPAL_NOTE : CLOSE_EARLY_NOTE,
        excludeFromReports: 1,
        source: 'manual',
        externalRef: `deposit:${d.id}:principal`,
        createdAt: now,
        updatedAt: now,
        syncVersion: v,
      }),
    ),
  ];
  if (interestTxId) stmts.push(insertInterest(db, d, interestTxId, date, interest, now));
  stmts.push(
    asItem(
      db
        .update(personalTermDeposits)
        .set({
          status,
          principalTxId,
          interestTxId,
          closedAt: status === 'closed_early' ? now : null,
          updatedAt,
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
    row: { ...d, status, principalTxId, interestTxId, updatedAt, actualInterest: interest,
      closedAt: status === 'closed_early' ? now : null },
    interest,
  };
}

function insertInterest(db: Db, d: DepositRow, id: string, date: string, amount: number, now: string) {
  return asItem(db.insert(personalTransactions).values({
    id, userId: d.userId, walletId: d.walletId, type: 'income', amount,
    categoryId: fixedCategoryId(d.userId, 'interest'), transferId: null, date, time: null,
    note: INTEREST_NOTE, excludeFromReports: 0, source: 'manual',
    externalRef: `deposit:${d.id}:interest`, createdAt: now, updatedAt: now, syncVersion: personalVersionExpr(d.userId),
  }));
}

/** Keep references stable while the return exists. Sync clients need a tombstone for every removed row. */
function correctReturn(
  db: Db, d: DepositRow, now: string, info: ReturnType<typeof returnInfo>, reopening: boolean, termsChanged: boolean,
) {
  const early = d.status === 'closed_early';
  const date = early ? info.returnedOn! : d.endDate;
  // Only new terms replace the booked interest, so a correction of it survives other edits.
  const interest = early || !termsChanged ? info.actualInterest
    : depositInterest(d.amount, d.rateBps, d.startDate, d.endDate);
  const principalTxId = reopening ? null : d.principalTxId;
  const interestTxId = reopening || !interest ? null : d.interestTxId ?? newId();
  const stmts: BatchItem<'sqlite'>[] = [];
  const removed = [!principalTxId && d.principalTxId, !interestTxId && d.interestTxId]
    .filter((id): id is string => !!id);
  if (removed.length) {
    stmts.push(
      recordDeletions(db, d.userId, inArray(personalTransactions.id, removed)),
      db.delete(personalTransactions).where(and(
        eq(personalTransactions.userId, d.userId), inArray(personalTransactions.id, removed),
      )),
    );
  }
  const update = (id: string, amount: number, externalRef?: string) => db.update(personalTransactions)
    .set({ walletId: d.walletId, date, amount, externalRef, syncVersion: personalVersionExpr(d.userId), updatedAt: now })
    .where(and(eq(personalTransactions.userId, d.userId), eq(personalTransactions.id, id)));
  if (principalTxId) stmts.push(update(principalTxId, d.amount));
  if (interestTxId) stmts.push(d.interestTxId
    ? update(interestTxId, interest, `deposit:${d.id}:interest`)
    : insertInterest(db, d, interestTxId, date, interest, now));
  const status: DepositRow['status'] = reopening ? 'active' : d.status;
  return { date: reopening ? null : date, interest, fields: { status, principalTxId, interestTxId }, stmts };
}

/** Only the interest may change independently, and it must stay income. */
export async function assertNotLinkedDepositTx(db: Db, userId: string, txId: string, action?: 'editIncome' | 'delete') {
  const linked = await db
    .select({ id: personalTermDeposits.id, updatedAt: personalTermDeposits.updatedAt, interestTxId: personalTermDeposits.interestTxId })
    .from(personalTermDeposits)
    .where(
      and(
        eq(personalTermDeposits.userId, userId),
        or(eq(personalTermDeposits.depositTxId, txId), eq(personalTermDeposits.principalTxId, txId),
          eq(personalTermDeposits.interestTxId, txId)),
      ),
    )
    .get();
  if (linked && !(action === 'editIncome' && linked.interestTxId === txId)) {
    throw new ApiError('CONFLICT', 409, action === 'delete' && linked.interestTxId === txId
      ? 'Delete this through the deposit' : 'Edit this through the deposit');
  }
  return linked;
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
    loans: parseDepositLoans(b.loans),
    requestId: optionalId(b.requestId, 'requestId'),
  };
}

/** The links a request with `loans` asks for. */
function requestedLinks(
  loans: NonNullable<TermDepositInput['loans']>, loanId: string | null | undefined, amount: number,
): DepositLink[] {
  if (loanId !== undefined && loanId !== (loans[0]?.loanId ?? null)) {
    throw new ApiError('VALIDATION', 422, 'loanId must be the first loan');
  }
  if (loans.length >= 2 && loans[0]!.amount != null
    && loans.reduce((sum, loan) => sum + BigInt(loan.amount!), 0n) !== BigInt(amount)) {
    throw validationError('depositSharesDontAddUp', 'The amounts for the loans do not add up to the saving');
  }
  return loans.map((loan) => ({ loanId: loan.loanId, typedAmount: loan.amount ?? null, finalAmount: null }));
}

/**
 * The shares to store in the write that returns a saving's money; null when there is nothing to store.
 * `links` follow the reading rule of an active saving. Pass `draft` when the saving is not yet saved as it will be.
 */
export async function returnShares(
  db: Db, userId: string, today: string, saving: { id: string; amount: number },
  links: readonly DepositLink[], hasRows: boolean, draft?: GroupSaving,
): Promise<readonly SavingShare[] | null> {
  if (links.length >= 2) {
    const group = draft
      ? await loadSavingsGroupWith(db, userId, today, draft)
      : await loadSavingsGroup(db, userId, today, links[0]!.loanId);
    return group.result.divided.get(saving.id)?.shares ?? null;
  }
  // Rows left behind with one loan still active: that loan gets everything, no division needed.
  return links.length === 1 && hasRows
    ? [{ loanId: links[0]!.loanId, amount: saving.amount, billDate: null }]
    : null;
}

/**
 * Shares a correction can work out by itself. Loans archived since are not in the plan, so dividing again would
 * drop theirs: typed amounts are kept as typed, and an unchanged automatic split is scaled to the new amount.
 */
function correctedShares(
  links: readonly DepositLink[], archived: ReadonlySet<string>, unchanged: boolean, from: number, to: number,
): SavingShare[] | null {
  if (links.length < 2) return null;
  const share = (amounts: readonly number[]) =>
    links.map((link, i) => ({ loanId: link.loanId, amount: amounts[i]!, billDate: null }));
  if (links.every((link) => link.typedAmount !== null)) return share(links.map((link) => link.typedAmount!));
  if (!unchanged || !links.some((link) => archived.has(link.loanId))) return null;
  const none = links.every((link) => link.finalAmount === null);
  return share(splitByShares(to, links.map((link, i) => link.finalAmount ?? (none && i === 0 ? from : 0)), from));
}

function withFinalAmounts(links: readonly DepositLink[], shares: readonly SavingShare[] | null): DepositLink[] {
  return links.map((link) => ({
    ...link,
    finalAmount: shares ? shares.find((share) => share.loanId === link.loanId)?.amount ?? null : link.finalAmount,
  }));
}

async function writeDeposit<T>(
  db: Db, userId: string, now: string, requestId: string | undefined, payload: unknown,
  prepare: () => Promise<{ items: BatchItem<'sqlite'>[]; result: T }>,
): Promise<T> {
  if (requestId) {
    const fingerprint = await sha256Hex(JSON.stringify(payload));
    return commitWithWriteReceipt(db, userId, requestId, fingerprint, now, prepare);
  }
  const { items, result } = await prepare();
  await commitGuardedWrite(db, userId, () => items);
  return result;
}

function assertValid(input: TermDepositInput, today: string): void {
  const err = validateDepositInput(input, today);
  if (err) {
    throw new ApiError('VALIDATION', 422, err);
  }
}

const principal = alias(personalTransactions, 'principal');
const interestRow = alias(personalTransactions, 'interest_row');

function depositQuery(db: Db) {
  return db.select({
    deposit: personalTermDeposits,
    loanArchivedAt: personalContractLoans.archivedAt,
    cashWalletId: sql<string | null>`(
      SELECT pt.wallet_id FROM personal_transactions pt
      WHERE pt.user_id = ${personalTermDeposits.userId}
        AND pt.parent_tx_id = ${personalTermDeposits.depositTxId}
        AND pt.type = 'transfer_out'
      LIMIT 1
    )`,
    principalCurrency: sql<CurrencyCode>`(SELECT currency FROM personal_wallets WHERE id = ${principal.walletId})`,
    interestCurrency: sql<CurrencyCode>`(SELECT currency FROM personal_wallets WHERE id = ${interestRow.walletId})`,
    principal: {
      id: principal.id, amount: principal.amount, date: principal.date, walletId: principal.walletId,
      type: principal.type, externalRef: principal.externalRef, excluded: principal.excludeFromReports,
    },
    interest: {
      id: interestRow.id, amount: interestRow.amount, date: interestRow.date, walletId: interestRow.walletId,
      type: interestRow.type, externalRef: interestRow.externalRef, excluded: interestRow.excludeFromReports,
      categoryId: interestRow.categoryId, note: interestRow.note, time: interestRow.time,
    },
    interestTagged: sql<number>`EXISTS (SELECT 1 FROM personal_transaction_tags tt
      WHERE tt.transaction_id = ${personalTermDeposits.interestTxId})`,
  }).from(personalTermDeposits)
    .leftJoin(principal, and(eq(principal.userId, personalTermDeposits.userId),
      eq(principal.id, personalTermDeposits.principalTxId)))
    .leftJoin(interestRow, and(eq(interestRow.userId, personalTermDeposits.userId),
      eq(interestRow.id, personalTermDeposits.interestTxId)))
    .leftJoin(personalContractLoans, and(eq(personalContractLoans.userId, personalTermDeposits.userId),
      eq(personalContractLoans.id, personalTermDeposits.loanId)));
}

/** Interest is also an ordinary editable income: its amount may differ, but a part moved by hand is left alone. */
function returnInfo(row: NonNullable<Awaited<ReturnType<ReturnType<typeof depositQuery>['get']>>>) {
  const { deposit: d, principal: p, interest: i } = row;
  const early = d.status === 'closed_early';
  const changed = d.status !== 'active' && (
    !p || p.amount !== d.amount || p.walletId !== d.walletId || p.type !== 'income' ||
    p.externalRef !== `deposit:${d.id}:principal` || !p.excluded || (!early && p.date !== d.endDate) ||
    (!!d.interestTxId !== !!i) ||
    // Interest deleted and restored by an older version came back without its reference.
    !!(i && (i.walletId !== d.walletId || i.date !== p.date || i.type !== 'income' ||
      (i.externalRef !== null && i.externalRef !== `deposit:${d.id}:interest`)))
  );
  const annotated = !!(i && (i.excluded || i.categoryId !== fixedCategoryId(d.userId, 'interest') ||
    i.note !== INTEREST_NOTE || i.time !== null || row.interestTagged));
  const part = (entry: typeof p | typeof i, currency: typeof row.principalCurrency) => entry && ({
    amount: entry.amount, walletId: entry.walletId, date: entry.date, currency,
  });
  const returnParts = d.status === 'active' ? undefined : {
    principal: part(p, row.principalCurrency), interest: part(i, row.interestCurrency),
  };
  return { returnParts, returnedOn: p?.date ?? null, actualInterest: i?.amount ?? 0, returnChanged: changed, returnAnnotated: annotated };
}

/** The history entry for a saving's rows about to be removed: one entry, or one batch for several. */
async function deletedActivity(
  db: Db, userId: string, ids: string[], batchNote: string, device: string | null, now: string,
): Promise<BatchItem<'sqlite'>[]> {
  const rows = await db.select({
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
    .where(and(eq(personalTransactions.userId, userId), inArray(personalTransactions.id, ids)));
  const base = { userId, action: 'entry_deleted' as const, origin: 'deposit' as const, device, now };
  if (rows.length > 1) {
    const items: BatchPreviewItem[] = rows.map((p) => ({
      transactionId: p.id, note: p.note ?? null, amount: p.amount, currency: 'VND',
    }));
    return [personalActivityStmt(db, {
      ...base, transactionId: null, details: { batch: buildBatchSnapshot(items, batchNote) },
    })];
  }
  const p = rows[0];
  if (!p) return [];
  const snapshots = await snapshotWithDbTags(db, userId, [{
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
  }]);
  const snapshot = snapshots.get(p.id);
  return snapshot ? [personalActivityStmt(db, { ...base, transactionId: p.id, details: { entry: snapshot } })] : [];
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

    const rows = await depositQuery(db)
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
    const linkRows = await depositLinksMetaQuery(db, user.id).all();
    const { archived, linksByDeposit } = indexDepositLinks(linkRows);
    for (const row of rows) {
      if (row.deposit.loanId !== null && row.loanArchivedAt !== null) {
        archived.add(row.deposit.loanId);
      }
    }
    const body: TermDepositsResponse = {
      deposits: rows.map((row) => toDepositView({
        ...row.deposit,
        ...returnInfo(row),
        cashWalletId: row.cashWalletId,
        tags: tags.get(row.deposit.depositTxId),
        loanLinks: savingLinks(
          row.deposit.loanId,
          linksByDeposit.get(row.deposit.id) ?? [],
          archived,
          row.deposit.status === 'active',
        ),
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
      const expectedVersion = await personalWriteVersion(db, user.id);
      const parentWallet = await requireDepositWallet(db, user.id, input.walletId);
      const cashWallet = cashWalletId
        ? await loadWalletInfoAllowArchived(db, user.id, cashWalletId)
        : null;
      if (cashWallet) {
        requireCashWallet(parentWallet, cashWallet);
      }
      const links = input.loans
        ? requestedLinks(input.loans, input.loanId, input.amount)
        : applyOldLoanId([], input.loanId ?? null);
      const loanId = links[0]?.loanId ?? null;
      await requireOwnActiveLoans(db, user.id, links.map((link) => link.loanId));
      const endedAlready = input.endDate <= today;
      if (cashWallet) {
        if (input.amount > await walletBalanceToday(db, user.id, cashWallet.id)) {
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
      const shares = endedAlready
        ? await returnShares(db, user.id, today, row, links, false, links.length < 2 ? undefined : {
            id: row.id, walletId: row.walletId, amount: row.amount, startDate: row.startDate,
            endDate: row.endDate, createdAt: row.createdAt, paidFromOther: cashWallet !== null,
            links, returned: null,
          })
        : null;
      const legIds = cashWallet ? { transferId: newId(), outId: newId(), inId: newId() } : null;
      const maturity = endedAlready ? maturityStmts(db, user.id, row, now) : null;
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
          { transactionId: maturity.row.principalTxId!, note: DEPOSIT_PRINCIPAL_NOTE, amount: row.amount, currency: 'VND' },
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
          requireWriteVersion(db, user.id, expectedVersion),
          ...tagStmts,
          db.insert(personalTransactions).values({
            id: row.depositTxId, userId: user.id, walletId: row.walletId, type: 'expense', amount: row.amount,
            categoryId: fixedCategoryId(user.id, TERM_DEPOSIT_CATEGORY_KEY), transferId: null,
            date: row.startDate, time: null, note: DEPOSIT_NOTE, excludeFromReports: 1, source: 'manual',
            externalRef: null, createdAt: now, updatedAt: now, syncVersion: v,
          }),
          ...(tags.length ? [db.insert(personalTransactionTags).values(tags.map((tag) => ({
            transactionId: row.depositTxId, tagId: tag.id,
          })))] : []),
          db.insert(personalTermDeposits).values(row),
          ...(links.length >= 2 ? linkStmts(db, user.id, row.id, links, now) : []),
          ...(shares ? [finalShareStmt(db, user.id, row.id, shares)] : []),
          ...(linkedSpec ? linkedMoveStmts(db, user.id, null, linkedSpec, v, now) : []),
          ...(maturity?.stmts ?? []),
          ...activityStmts,
        ],
        result: {
          deposit: toDepositView({
            ...(maturity?.row ?? row), cashWalletId, tags: tagNames, loanLinks: withFinalAmounts(links, shares),
          }),
        },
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
      expectedUpdatedAt: optionalId(b.expectedUpdatedAt, 'expectedUpdatedAt'),
      walletId: optionalId(b.walletId, 'walletId'),
      cashWalletId: parseCashWalletId(b.cashWalletId),
      amount: b.amount === undefined ? undefined : requireInt(b.amount, 'Invalid amount'),
      rateBps: b.rateBps === undefined ? undefined : requireInt(b.rateBps, 'Invalid rate'),
      startDate: b.startDate === undefined ? undefined : requireDate(b.startDate),
      endDate: b.endDate === undefined ? undefined : requireDate(b.endDate),
      note: b.note === undefined ? undefined : parseNote(b.note),
      tags: b.tags === undefined ? undefined : parseTags(b.tags),
      loanId: parseLoanId(b.loanId),
      loans: parseDepositLoans(b.loans),
      requestId: optionalId(b.requestId, 'requestId'),
    };
    const result = await writeDeposit(db, user.id, now, patch.requestId, ['edit-deposit', id, patch], async () => {
      const expectedVersion = await personalWriteVersion(db, user.id);
      const existing = await depositQuery(db).where(and(
        eq(personalTermDeposits.id, id), eq(personalTermDeposits.userId, user.id),
      )).get();
      if (!existing) throw new ApiError('NOT_FOUND', 404, 'Deposit not found');
      const current = existing.deposit;
      // Keep the edit token distinct even for two writes in the same millisecond.
      const editedAt = now > current.updatedAt ? now : new Date(Date.parse(current.updatedAt) + 1).toISOString();
      if (patch.expectedUpdatedAt && patch.expectedUpdatedAt !== current.updatedAt) {
        throw new ApiError('CONFLICT', 409, 'This deposit changed. Refresh and try again.');
      }
      const info = returnInfo(existing);
      const walletId = patch.walletId ?? current.walletId;
      const moved = walletId !== current.walletId;
      const early = current.status === 'closed_early';
      const active = current.status === 'active';
      const currentLinked = await loadLinkedMove(db, user.id, current.depositTxId);
      const currentCashWalletId = currentLinked?.outWalletId ?? null;
      const rawNextCashWalletId =
        patch.cashWalletId === undefined ? currentCashWalletId : patch.cashWalletId;
      const nextCashWalletId =
        rawNextCashWalletId && rawNextCashWalletId !== walletId ? rawNextCashWalletId : null;
      const next: TermDepositInput = {
        ...patch, walletId, cashWalletId: nextCashWalletId,
        amount: patch.amount ?? current.amount, rateBps: patch.rateBps ?? current.rateBps,
        startDate: patch.startDate ?? current.startDate, endDate: patch.endDate ?? current.endDate,
        note: patch.note === undefined ? current.note : patch.note,
      };
      assertValid(next, today);
      const termsChanged = next.amount !== current.amount || next.rateBps !== current.rateBps ||
        next.startDate !== current.startDate || next.endDate !== current.endDate;
      if (termsChanged && !active && !early && !info.returnChanged &&
          info.actualInterest !== depositInterest(current.amount, current.rateBps, current.startDate, current.endDate) &&
          b.expectedInterest !== info.actualInterest) {
        throw new ApiError('CONFLICT', 409, 'This deposit changed. Refresh and try again.');
      }
      if (info.returnChanged && (moved || termsChanged)) {
        throw new ApiError('CONFLICT', 409, 'Return changed separately');
      }
      if (early && info.returnedOn && (next.startDate > info.returnedOn || next.endDate <= info.returnedOn)) {
        throw new ApiError('VALIDATION', 422, 'Keep the early close within the term');
      }
      const endedAlready = early || next.endDate <= today;
      const reopening = !endedAlready && !active;
      if (info.returnAnnotated && !early && !info.returnChanged &&
          (reopening || (termsChanged && !depositInterest(next.amount, next.rateBps, next.startDate, next.endDate)))) {
        throw new ApiError('CONFLICT', 409, 'This would remove a manually edited interest entry');
      }
      const { linksByDeposit, archived } = indexDepositLinks(await depositLinksMetaQuery(db, user.id, id).all());
      const rows = linksByDeposit.get(id) ?? [];
      if (current.loanId && existing.loanArchivedAt) archived.add(current.loanId);
      const currentLinks = savingLinks(current.loanId, rows, archived, active);
      let nextLinks = patch.loans
        ? requestedLinks(patch.loans, patch.loanId, next.amount)
        : patch.loanId === undefined ? currentLinks : applyOldLoanId(currentLinks, patch.loanId);
      if (reopening) {
        nextLinks = nextLinks.filter(link => !archived.has(link.loanId)).map(link => ({ ...link, finalAmount: null }));
      }
      if (nextLinks.length < 2) nextLinks = nextLinks.map((link) => ({ ...link, typedAmount: null }));
      const linkKey = (links: readonly DepositLink[]) =>
        JSON.stringify(links.map((link) => [link.loanId, links.length < 2 ? null : link.typedAmount]));
      const linksChanged = linkKey(nextLinks) !== linkKey(currentLinks);
      const allocationChanged = linksChanged || next.amount !== current.amount;
      if (!active && allocationChanged && nextLinks.length >= 2 && nextLinks.some(link => link.typedAmount !== null) &&
        nextLinks.reduce((total, link) => total + (link.typedAmount ?? 0), 0) !== next.amount) {
        throw validationError('depositSharesDontAddUp', 'The amounts for the loans do not add up to the saving');
      }
      const nextLoanId = linksChanged ? nextLinks[0]?.loanId ?? null : current.loanId;
      const onSaving = new Set([current.loanId, ...rows.map((row) => row.loanId)]);
      await requireOwnActiveLoans(db, user.id,
        nextLinks.map((link) => link.loanId).filter((loanId) => !onSaving.has(loanId)));

      const parentWallet = moved ? await requireDepositWallet(db, user.id, walletId)
        : await loadWalletInfoAllowArchived(db, user.id, walletId);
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

      // A reversal can leave a negative balance, just like deleting a return. Only new funding
      // needs available cash. The existing payer has already supplied the old principal.
      const payerId = nextCashWalletId ?? walletId;
      const samePayer = payerId === (currentCashWalletId ?? current.walletId);
      const extra = next.amount - (samePayer ? current.amount : 0);
      // The old return is still in this balance, but the edit takes it out again.
      const leaving = !active && payerId === current.walletId && (reopening || moved)
        ? current.amount + info.actualInterest : 0;
      if ((nextCashWallet || !endedAlready) && extra > 0 &&
          extra > await walletBalanceToday(db, user.id, payerId) - leaving) {
        throw validationError('depositExceedsBalance', 'Deposit exceeds wallet balance');
      }

      const updated: DepositRow = {
        ...current, walletId, loanId: nextLoanId, amount: next.amount, rateBps: next.rateBps,
        startDate: next.startDate, endDate: next.endDate, note: next.note ?? null, updatedAt: editedAt,
      };
      const legIds = nextCashWallet
        ? currentLinked
          ? { transferId: currentLinked.transferId, outId: currentLinked.outId, inId: currentLinked.inId }
          : { transferId: newId(), outId: newId(), inId: newId() }
        : null;
      const legsChanged =
        moved || nextCashWalletId !== currentCashWalletId ||
        updated.amount !== current.amount ||
        updated.startDate !== current.startDate;

      // A repeated loan list omits final amounts. Use the stored split when the links are unchanged.
      const corrected = !active && endedAlready && allocationChanged
        ? correctedShares(linksChanged ? nextLinks : currentLinks, archived, !linksChanged, current.amount, updated.amount) : null;
      const shares = corrected ?? (endedAlready && (active || allocationChanged)
        ? await returnShares(db, user.id, today, updated, nextLinks, !linksChanged && rows.length > 0,
            nextLinks.length < 2 ? undefined : {
              id, walletId, amount: updated.amount, startDate: updated.startDate, endDate: updated.endDate,
              createdAt: current.createdAt, paidFromOther: nextCashWalletId !== null,
              links: nextLinks, returned: null,
            })
        : null);
      // Once it has ended, archived loans are read again.
      const viewLinks = withFinalAmounts(
        endedAlready && !linksChanged ? savingLinks(current.loanId, rows, archived, false) : nextLinks,
        shares,
      );
      const rewriteRows = (linksChanged || reopening) && (rows.length > 0 || nextLinks.length >= 2);

      if (endedAlready) await ensureFixedCategories(db, user.id);
      const maturity = active && endedAlready
        ? maturityStmts(db, user.id, { ...updated, updatedAt: current.updatedAt }, now) : null;
      const correction = !active && !info.returnChanged && (termsChanged || moved || reopening)
        ? correctReturn(db, updated, now, info, reopening, termsChanged) : null;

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

      const currentTags = (await loadDepositTags(db, user.id, current.depositTxId)).get(current.depositTxId) ?? [];
      const planned = patch.tags === undefined ? null : await planTags(db, user.id, patch.tags, now);
      const nextTags = planned?.tags.map((t) => t.name) ?? currentTags;
      const tagsChanged = JSON.stringify([...nextTags].sort()) !== JSON.stringify([...currentTags].sort());
      const tagStmts: BatchItem<'sqlite'>[] = planned && tagsChanged
        ? [
            ...planned.insertStmts,
            asItem(db.delete(personalTransactionTags)
              .where(eq(personalTransactionTags.transactionId, current.depositTxId))),
            // One statement for all: a request may run 50.
            ...(planned.tags.length ? [asItem(db.insert(personalTransactionTags).values(planned.tags.map((tag) => ({
              transactionId: current.depositTxId, tagId: tag.id,
            }))))] : []),
          ]
        : [];

      // Reopening takes the return back, which the history should show. Read before it is removed.
      const activityStmts: BatchItem<'sqlite'>[] = reopening && correction
        ? await deletedActivity(db, user.id,
            [current.principalTxId, current.interestTxId].filter((v): v is string => v !== null),
            updated.note ?? DEPOSIT_NOTE, device, now)
        : [];
      if (maturity) {
        if (maturity.row.interestTxId) {
          const batchItems: BatchPreviewItem[] = [
            { transactionId: maturity.row.principalTxId!, note: DEPOSIT_PRINCIPAL_NOTE, amount: updated.amount, currency: 'VND' },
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
              note: DEPOSIT_PRINCIPAL_NOTE,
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
          const after = { ...before, walletName: parentWallet.name, amount: updated.amount, date: updated.startDate, tags: nextTags };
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
          requireWriteVersion(db, user.id, expectedVersion),
          db.update(personalTransactions)
            .set({ walletId, amount: updated.amount, date: updated.startDate, syncVersion: v, updatedAt: now })
            .where(and(eq(personalTransactions.id, current.depositTxId), eq(personalTransactions.userId, user.id))),
          db.update(personalTermDeposits)
            .set({
              walletId, loanId: updated.loanId,
              ...correction?.fields,
              amount: updated.amount, rateBps: updated.rateBps, startDate: updated.startDate, endDate: updated.endDate,
              note: updated.note, updatedAt: editedAt,
              ...(endedAlready ? { remindedBeforeFor: updated.endDate, remindedDayFor: updated.endDate }
                : reopening ? { remindedBeforeFor: null, remindedDayFor: null } : {}),
            })
            .where(and(eq(personalTermDeposits.id, id), eq(personalTermDeposits.userId, user.id))),
          ...(rewriteRows ? linkStmts(db, user.id, id, nextLinks, now) : []),
          ...(shares ? [finalShareStmt(db, user.id, id, shares)] : []),
          ...(correction?.stmts ?? []),
          ...(removingLegs ? [] : linkedStmts),
          ...(maturity?.stmts ?? []),
          ...(removingLegs ? linkedStmts : []),
          ...tagStmts,
          ...activityStmts,
        ],
        result: {
          deposit: toDepositView({
            ...(maturity?.row ?? updated),
            ...(!active ? info : {}),
            ...correction?.fields,
            ...(correction ? { returnParts: undefined, returnedOn: correction.date, actualInterest: correction.interest } : {}),
            cashWalletId: nextCashWalletId,
            tags: nextTags,
            loanLinks: viewLinks,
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
      const expectedVersion = await personalWriteVersion(db, user.id);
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
      const { linksByDeposit, archived } = indexDepositLinks(await depositLinksMetaQuery(db, user.id, id).all());
      const rows = linksByDeposit.get(id) ?? [];
      const shares = await returnShares(db, user.id, today, current,
        savingLinks(current.loanId, rows, archived, true), rows.length > 0);
      await ensureFixedCategories(db, user.id);
      const currentLinked = await loadLinkedMove(db, user.id, current.depositTxId);
      const closing = depositReturnStmts(db, user.id, current, now, { date, interest, status: 'closed_early' });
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
        items: [
          requireWriteVersion(db, user.id, expectedVersion),
          ...closing.stmts,
          ...(shares ? [finalShareStmt(db, user.id, id, shares)] : []),
          ...activityStmts,
        ],
        result: {
          deposit: toDepositView({
            ...closing.row, returnedOn: date,
            cashWalletId: currentLinked?.outWalletId ?? null,
            tags,
            loanLinks: withFinalAmounts(savingLinks(current.loanId, rows, archived, false), shares),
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
        const expectedVersion = await personalWriteVersion(db, user.id);
        const current = await loadDeposit(db, user.id, id);
        const currentLinked = await loadLinkedMove(db, user.id, current.depositTxId);
        const legIds = currentLinked ? [currentLinked.outId, currentLinked.inId] : [];
        const txIds = [
          current.depositTxId,
          current.principalTxId,
          current.interestTxId,
          ...legIds,
        ].filter((v): v is string => v !== null);
        // The money moved for a direct deposit belongs to it, so it isn't logged as entries of its own.
        const activityStmts = await deletedActivity(db, user.id,
          txIds.filter((v) => !legIds.includes(v)), current.note ?? DEPOSIT_NOTE, device, now);

        return {
          items: [
            requireWriteVersion(db, user.id, expectedVersion),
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
