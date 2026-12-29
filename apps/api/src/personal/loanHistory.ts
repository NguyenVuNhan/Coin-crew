import { and, desc, eq, getTableColumns, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { Db } from '@cc/api-db/client';
import {
  personalContractLoanDisbursements,
  personalContractLoanFigures,
  personalContractLoanPayments,
  personalContractLoans,
  personalLoanObligations,
  personalLoanPaymentAllocations,
  personalLoanPrincipalAnchors,
  personalLoanSettings,
  personalSyncState,
  personalTransactions,
  personalWriteReceipts,
} from '@cc/api-db/schema';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId, nowIso, sha256Hex } from '@cc/api-util/ids';
import {
  hasValidPrincipalHistory,
  latestPrincipalAnchor,
  principalAt,
  type LoanHistory,
  type LoanHistoryCommand,
  type LoanHistoryPaymentParts,
  type LoanHistoryView,
  type LoanObligationView,
} from '@cc/core';
import type { PlanBill } from '@cc/core-loans';
import { commitGuardedWrite } from './writeGuards';

export type LoanPaymentRow = typeof personalLoanPaymentAllocations.$inferSelect;
type AnchorRow = typeof personalLoanPrincipalAnchors.$inferSelect;
type DrawRow = typeof personalContractLoanDisbursements.$inferSelect;
type LegacyPaymentRow = typeof personalContractLoanPayments.$inferSelect;
type LegacyFigureRow = typeof personalContractLoanFigures.$inferSelect;
type LoanWriteItem = BatchItem<'sqlite'>;

export interface LoadedLoanHistory {
  loan: typeof personalContractLoans.$inferSelect;
  settings: typeof personalLoanSettings.$inferSelect;
  anchors: AnchorRow[];
  draws: DrawRow[];
  payments: LoanPaymentRow[];
  legacyPayments: LegacyPaymentRow[];
  legacyFigures: LegacyFigureRow[];
  dues: (typeof personalLoanObligations.$inferSelect)[];
}

type LoanPrincipalSource = Omit<LoadedLoanHistory, 'dues'>;

export async function findLoanSettings(db: Db, userId: string, loanId: string) {
  return db.select().from(personalLoanSettings).where(and(
    eq(personalLoanSettings.userId, userId), eq(personalLoanSettings.loanId, loanId),
  )).get();
}

type MovementTable = typeof personalContractLoanDisbursements | typeof personalContractLoanPayments;

function linkedMovementAmounts(table: MovementTable) {
  return {
    date: sql<string>`coalesce(${personalTransactions.date}, ${table.date})`.as('date'),
    amount: sql<number>`coalesce(${personalTransactions.amount}, ${table.amount})`.as('amount'),
  };
}

function inJsonIds(column: AnySQLiteColumn, idsJson: string): SQL {
  return sql`${column} IN (SELECT value FROM json_each(${idsJson}))`;
}

function loanPaymentQuery(db: Db, userId: string, idsJson?: string) {
  const table = personalContractLoanPayments;
  return db.select({ ...getTableColumns(table), ...linkedMovementAmounts(table) }).from(table)
    .leftJoin(personalTransactions, and(eq(personalTransactions.userId, userId), eq(personalTransactions.id, table.transactionId)))
    .where(and(eq(table.userId, userId), idsJson !== undefined ? inJsonIds(table.loanId, idsJson) : undefined))
    .orderBy(desc(sql.identifier('date')), desc(table.createdAt));
}

function loanDisbursementQuery(db: Db, userId: string, idsJson?: string) {
  const table = personalContractLoanDisbursements;
  return db.select({ ...getTableColumns(table), ...linkedMovementAmounts(table) }).from(table)
    .leftJoin(personalTransactions, and(eq(personalTransactions.userId, userId), eq(personalTransactions.id, table.transactionId)))
    .where(and(eq(table.userId, userId), idsJson !== undefined ? inJsonIds(table.loanId, idsJson) : undefined))
    .orderBy(desc(sql.identifier('date')), desc(table.createdAt));
}

export async function loadLoanPayments(db: Db, userId: string, loanIds?: string[]): Promise<LegacyPaymentRow[]> {
  if (loanIds?.length === 0) return [];
  return loanPaymentQuery(db, userId, loanIds ? JSON.stringify(loanIds) : undefined).all();
}

export async function loadLoanDisbursements(db: Db, userId: string, loanIds?: string[]): Promise<DrawRow[]> {
  if (loanIds?.length === 0) return [];
  return loanDisbursementQuery(db, userId, loanIds ? JSON.stringify(loanIds) : undefined).all();
}

export async function loadLoanHistories(
  db: Db,
  userId: string,
  loanIds: readonly string[],
): Promise<Map<string, LoadedLoanHistory>> {
  const uniqueIds = [...new Set(loanIds)];
  if (uniqueIds.length === 0) return new Map();
  const idsJson = JSON.stringify(uniqueIds);
  const [loans, settings, anchors, draws, payments, legacyPayments, legacyFigures, dues] = await db.batch([
    db.select().from(personalContractLoans).where(and(
      eq(personalContractLoans.userId, userId), inJsonIds(personalContractLoans.id, idsJson))),
    db.select().from(personalLoanSettings).where(and(
      eq(personalLoanSettings.userId, userId), inJsonIds(personalLoanSettings.loanId, idsJson))),
    db.select().from(personalLoanPrincipalAnchors).where(and(
      eq(personalLoanPrincipalAnchors.userId, userId), inJsonIds(personalLoanPrincipalAnchors.loanId, idsJson))),
    loanDisbursementQuery(db, userId, idsJson),
    db.select().from(personalLoanPaymentAllocations).where(and(
      eq(personalLoanPaymentAllocations.userId, userId), inJsonIds(personalLoanPaymentAllocations.loanId, idsJson))),
    loanPaymentQuery(db, userId, idsJson),
    db.select().from(personalContractLoanFigures).where(and(
      eq(personalContractLoanFigures.userId, userId), inJsonIds(personalContractLoanFigures.loanId, idsJson))),
    db.select().from(personalLoanObligations).where(and(
      eq(personalLoanObligations.userId, userId), inJsonIds(personalLoanObligations.loanId, idsJson))),
  ]);

  const loansById = new Map(loans.map((row) => [row.id, row]));
  const settingsByLoan = new Map(settings.map((row) => [row.loanId, row]));
  const groupByLoan = <T extends { loanId: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const row of rows) {
      const list = map.get(row.loanId);
      if (list) list.push(row);
      else map.set(row.loanId, [row]);
    }
    return map;
  };
  const anchorsByLoan = groupByLoan(anchors);
  const drawsByLoan = groupByLoan(draws);
  const paymentsByLoan = groupByLoan(payments);
  const legacyPaymentsByLoan = groupByLoan(legacyPayments);
  const legacyFiguresByLoan = groupByLoan(legacyFigures);
  const duesByLoan = groupByLoan(dues);

  const result = new Map<string, LoadedLoanHistory>();
  for (const id of uniqueIds) {
    const loan = loansById.get(id);
    const loanSettings = settingsByLoan.get(id);
    if (!loan || !loanSettings) continue;
    result.set(id, {
      loan,
      settings: loanSettings,
      anchors: anchorsByLoan.get(id) ?? [],
      draws: drawsByLoan.get(id) ?? [],
      payments: paymentsByLoan.get(id) ?? [],
      legacyPayments: legacyPaymentsByLoan.get(id) ?? [],
      legacyFigures: legacyFiguresByLoan.get(id) ?? [],
      dues: duesByLoan.get(id) ?? [],
    });
  }
  return result;
}

export async function loadLoanHistory(db: Db, userId: string, loanId: string): Promise<LoadedLoanHistory | null> {
  return (await loadLoanHistories(db, userId, [loanId])).get(loanId) ?? null;
}

export function obligationsAt(
  { dues, payments }: Pick<LoadedLoanHistory, 'dues' | 'payments'>,
  today: string,
): LoanObligationView[] {
  const paidByDue = new Map<string, { paidPrincipal: number; paidInterest: number }>();
  for (const payment of payments) {
    if (!payment.obligationId || payment.date > today) continue;
    const paid = paidByDue.get(payment.obligationId) ?? { paidPrincipal: 0, paidInterest: 0 };
    paid.paidPrincipal += payment.principal;
    paid.paidInterest += payment.interest;
    paidByDue.set(payment.obligationId, paid);
  }
  return dues.map(({ id, date, type, principal, interest }) => ({
    id, date, type, principal, interest, ...(paidByDue.get(id) ?? { paidPrincipal: 0, paidInterest: 0 }),
  })).sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));
}

export function annualBillsAt(
  state: Pick<LoadedLoanHistory, 'dues' | 'payments'>,
  today: string,
): PlanBill[] {
  const bills: PlanBill[] = [];
  for (const due of obligationsAt(state, today)) {
    if (due.type !== 'annual') continue;
    const principalRem = Math.max(0, due.principal - due.paidPrincipal);
    const interestRem = Math.max(0, due.interest - due.paidInterest);
    const amount = Number(BigInt(principalRem) + BigInt(interestRem));
    if (!Number.isSafeInteger(amount)) {
      throw new RangeError('VND result exceeds safe integer range');
    }
    if (amount > 0) bills.push({ id: due.id, date: due.date, amount });
  }
  return bills;
}

export function requireLoanHistory(state: LoadedLoanHistory | null): LoadedLoanHistory {
  if (!state) throw new ApiError('NOT_FOUND', 404, 'Loan history not found');
  return state;
}

export function requireActiveLoan(state: LoadedLoanHistory): void {
  if (state.loan.archivedAt !== null) throw new ApiError('VALIDATION', 422, 'Loan is archived');
}

function legacyPaymentView(row: LegacyPaymentRow): LoanPaymentRow {
  return {
    id: row.id, userId: row.userId, loanId: row.loanId, date: row.date, transactionId: row.transactionId,
    obligationId: null, principal: 0, extraPrincipal: row.part === 'principal' ? row.amount : 0,
    interest: row.part === 'interest' ? row.amount : 0, fee: row.part === 'fee' ? row.amount : 0,
    source: row.source, createdAt: row.createdAt, updatedAt: row.createdAt,
  };
}

export function historyPayments(state: LoanPrincipalSource): LoanPaymentRow[] {
  const ids = new Set(state.payments.map((payment) => payment.id));
  const transactions = new Set(state.payments.flatMap((payment) => payment.transactionId ? [payment.transactionId] : []));
  const legacy = state.legacyPayments.filter((payment) =>
    !ids.has(payment.id) && (!payment.transactionId || !transactions.has(payment.transactionId)));
  return [...state.payments, ...legacy.map(legacyPaymentView)];
}

function historyAnchors(state: LoanPrincipalSource): AnchorRow[] {
  if (!state.settings.cutoverDate || !state.legacyFigures.length) return state.anchors;
  const coveredIds = new Set(state.anchors.map((anchor) => anchor.id));
  const legacy = state.legacyFigures.filter((figure) => !coveredIds.has(figure.id)).map((figure): AnchorRow => ({
    id: figure.id, userId: figure.userId, loanId: figure.loanId, date: figure.date,
    principal: figure.principalLeft, kind: 'correction', createdAt: '', reversedAt: null, supersedesAnchorId: null,
  }));
  return [...state.anchors, ...legacy];
}

export function findLoanHistoryAnchor(state: LoadedLoanHistory, id: string): AnchorRow | undefined {
  return historyAnchors(state).find((anchor) => anchor.id === id);
}

export function loanPrincipalHistory(state: LoanPrincipalSource): LoanHistory {
  return {
    anchors: historyAnchors(state),
    draws: state.draws,
    payments: historyPayments(state).map((payment) => ({
      date: payment.date, amount: payment.principal + payment.extraPrincipal,
    })),
    legacyOpeningPrincipal: state.settings.cutoverDate ? state.loan.principal : undefined,
  };
}

export function loanPrincipalAt(state: LoanPrincipalSource, date: string): number {
  return principalAt(loanPrincipalHistory(state), date);
}

export function loanHistoryView(state: LoadedLoanHistory, today: string): LoanHistoryView {
  const byDate = (a: { date: string; createdAt: string; id: string }, b: typeof a) =>
    b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
  return {
    principal: loanPrincipalAt(state, today),
    revision: state.settings.revision,
    needsReview: state.settings.needsReview,
    anchors: historyAnchors(state).sort(byDate).map(({ id, date, principal, kind, createdAt, reversedAt, supersedesAnchorId }) => ({
      id, date, principal, kind, createdAt, reversedAt, supersedesAnchorId,
    })),
    draws: [...state.draws].sort(byDate).map(({ id, date, amount, transactionId, createdAt }) => ({
      id, date, amount, transactionId, createdAt,
    })),
    payments: historyPayments(state).sort(byDate).map(({
      id, date, principal, extraPrincipal, interest, fee, obligationId, transactionId, source, createdAt,
    }) => ({ id, date, principal, extraPrincipal, interest, fee, obligationId, transactionId, source, createdAt })),
  };
}

export function baselineAnchor(state: LoadedLoanHistory): AnchorRow {
  const anchor = state.anchors.find((row) => row.kind !== 'correction' && !row.reversedAt);
  if (!anchor) throw new ApiError('CONFLICT', 409, 'Loan has no opening balance');
  return anchor;
}

export type LoanPaymentParts = LoanHistoryPaymentParts;

export function validateLoanPayment(
  state: LoadedLoanHistory,
  payment: LoanPaymentParts,
  replaceId?: string,
): void {
  const { obligationId, principal, extraPrincipal, interest, fee } = payment;
  const components = [principal, extraPrincipal, interest, fee];
  const total = components.reduce((sum, amount) => sum + amount, 0);
  if (components.some((amount) => !Number.isSafeInteger(amount) || amount < 0) ||
    !Number.isSafeInteger(total) || total <= 0) {
    throw new ApiError('VALIDATION', 422, 'Invalid payment amounts');
  }

  const payments = state.payments.filter((row) => row.id !== replaceId);
  if (obligationId) {
    const due = state.dues.find((row) => row.id === obligationId);
    if (!due) throw new ApiError('NOT_FOUND', 404, 'Obligation not found');
    if ((due.type === 'monthly' && (principal || extraPrincipal || fee || !interest)) ||
      (!principal && !interest)) {
      throw new ApiError('VALIDATION', 422, 'Invalid parts for this obligation');
    }
    let remainingPrincipal = due.principal;
    let remainingInterest = due.interest;
    for (const row of payments) {
      if (row.obligationId === due.id) {
        remainingPrincipal -= row.principal;
        remainingInterest -= row.interest;
      }
    }
    if (principal > remainingPrincipal || interest > remainingInterest) {
      throw new ApiError('VALIDATION', 422, 'Payment exceeds unpaid obligation');
    }
  } else if (principal) {
    throw new ApiError('VALIDATION', 422, 'Principal without an obligation must be recorded as extra principal');
  }

  if (principal || extraPrincipal || replaceId) {
    const history = loanPrincipalHistory({
      ...state,
      payments: [...payments, {
        ...payment, id: replaceId ?? '', userId: state.loan.userId, loanId: state.loan.id,
        source: 'other', transactionId: null, createdAt: '', updatedAt: '',
      }],
    });
    assertLoanPrincipalHistory(state, history);
  }
}

export function assertLoanPrincipalHistory(state: LoadedLoanHistory, history = loanPrincipalHistory(state)): void {
  if (!hasValidPrincipalHistory(history, baselineAnchor(state).date)) {
    throw new ApiError('VALIDATION', 422, 'Loan activity would make principal invalid');
  }
}

const revisionError = 'NOT NULL constraint failed: personal_sync_state.epoch';

export function isLoanRevisionConflict(error: unknown): boolean {
  return isDbError(error, revisionError);
}

export function prepareLoanExpenseSnapshot(db: Db, userId: string, expectedVersion: number): LoanWriteItem {
  return db.update(personalSyncState).set({ version: sql`NULL` }).where(and(
    eq(personalSyncState.userId, userId), sql`${personalSyncState.version} <> ${expectedVersion + 1}`,
  ));
}

export function markLoanHistoryForReview(db: Db, userId: string, loanId: string): LoanWriteItem {
  return db.update(personalLoanSettings).set({ needsReview: true }).where(and(
    eq(personalLoanSettings.userId, userId), eq(personalLoanSettings.loanId, loanId),
  ));
}

/** Place before dependent writes in any commitPersonalWrite batch. */
export function prepareLoanRevisionWrite(
  db: Db, userId: string, loanId: string, expectedRevision: number, now: string,
): LoanWriteItem[] {
  return [
    // An unmatched update alone would silently succeed, so abort through a NOT NULL constraint.
    db.update(personalSyncState).set({ epoch: sql`NULL` }).where(and(
      eq(personalSyncState.userId, userId),
      sql`NOT EXISTS (
        SELECT 1 FROM personal_loan_settings AS s
        JOIN personal_contract_loans AS l ON l.user_id = s.user_id AND l.id = s.loan_id
        WHERE s.user_id = ${userId} AND s.loan_id = ${loanId} AND s.revision = ${expectedRevision}
          AND l.archived_at IS NULL
      )`,
    )),
    db.update(personalLoanSettings).set({ revision: expectedRevision + 1, updatedAt: now })
      .where(and(eq(personalLoanSettings.userId, userId), eq(personalLoanSettings.loanId, loanId))),
  ];
}

export type LoanOperationInput = LoanHistoryCommand;

export function loanAmount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ApiError('VALIDATION', 422, 'Expected a nonnegative whole VND amount');
  }
  return value;
}

export function loanOperationInput(body: Record<string, unknown>): LoanOperationInput {
  const { requestId, revision, baselinePrincipal } = body;
  if (typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128) {
    throw new ApiError('VALIDATION', 422, 'Invalid requestId');
  }
  return {
    requestId,
    revision: loanAmount(revision),
    baselinePrincipal: baselinePrincipal === undefined ? undefined : loanAmount(baselinePrincipal),
  };
}

export function makeLoanCorrection(state: LoadedLoanHistory, date: string, principal: number, now: string): AnchorRow {
  const latest = latestPrincipalAnchor(loanPrincipalHistory(state), date);
  // Preserve the replacement order for consumers that sort same-day anchors by creation time.
  const superseded = latest?.date === date ? latest : undefined;
  const createdAt = superseded && superseded.createdAt >= now
    ? new Date(new Date(superseded.createdAt).getTime() + 1).toISOString() : now;
  return {
    id: newId(), userId: state.loan.userId, loanId: state.loan.id, date, principal, kind: 'correction',
    supersedesAnchorId: superseded?.id ?? null, createdAt, reversedAt: null,
  };
}

export function prepareBaselineConfirmation(
  state: LoadedLoanHistory, date: string, command: LoanOperationInput, now: string,
): AnchorRow | undefined {
  const baseline = baselineAnchor(state);
  if (date > baseline.date) return undefined;
  if (command.baselinePrincipal === undefined) {
    throw new ApiError('VALIDATION', 422, 'Confirm outstanding principal on the loan baseline date');
  }
  return makeLoanCorrection(state, baseline.date, command.baselinePrincipal, now);
}

export function insertLoanAnchor(db: Db, anchor: AnchorRow): LoanWriteItem {
  return db.insert(personalLoanPrincipalAnchors).values(anchor);
}

export function insertLoanCorrection(db: Db, state: LoadedLoanHistory, anchor: AnchorRow): LoanWriteItem[] {
  const superseded = historyAnchors(state).find((row) => row.id === anchor.supersedesAnchorId);
  return [
    ...(superseded && !state.anchors.some((row) => row.id === superseded.id)
      ? [insertLoanAnchor(db, superseded)] : []),
    insertLoanAnchor(db, anchor),
  ];
}

export async function runLoanOperation<Result>(
  db: Db,
  userId: string,
  loanId: string,
  command: LoanOperationInput,
  payload: unknown,
  build: (state: LoadedLoanHistory, now: string) => Promise<{
    result: Result;
    items: (version: SQL) => LoanWriteItem[];
  }>,
): Promise<Result> {
  const fingerprint = await sha256Hex(JSON.stringify(['loan-history', loanId, command, payload]));
  async function replay(): Promise<{ result: Result } | undefined> {
    const receipt = await db.select().from(personalWriteReceipts).where(and(
      eq(personalWriteReceipts.userId, userId), eq(personalWriteReceipts.requestId, command.requestId),
    )).get();
    if (!receipt) return undefined;
    if (receipt.fingerprint !== fingerprint) throw new ApiError('CONFLICT', 409, 'Request ID already used');
    return { result: JSON.parse(receipt.resultJson) as Result };
  }

  const prior = await replay();
  if (prior) return prior.result;
  const state = requireLoanHistory(await loadLoanHistory(db, userId, loanId));
  const now = nowIso();
  try {
    if (state.settings.revision !== command.revision) throw new ApiError('CONFLICT', 409, 'Loan changed');
    requireActiveLoan(state);
    const { result, items } = await build(state, now);
    await commitGuardedWrite(db, userId, (version) => [
      db.insert(personalWriteReceipts).values({
        userId, requestId: command.requestId, fingerprint, resultJson: JSON.stringify(result), createdAt: now,
      }),
      ...prepareLoanRevisionWrite(db, userId, loanId, command.revision, now),
      ...items(version),
    ]);
    return result;
  } catch (error) {
    const prior = await replay();
    if (prior) return prior.result;
    if (isLoanRevisionConflict(error)) throw new ApiError('CONFLICT', 409, 'Loan changed');
    throw error;
  }
}
