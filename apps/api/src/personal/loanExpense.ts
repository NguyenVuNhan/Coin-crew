import { and, eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalContractLoanDisbursements, personalContractLoanPayments, personalLoanPaymentAllocations, personalLoanSettings,
  personalWriteReceipts,
} from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import type { LoanExpenseAllocation, LoanExpenseAllocationView, ReservationFunding } from '@cc/core';
import {
  assertLoanPrincipalHistory, baselineAnchor, insertLoanCorrection, loadLoanHistory, loanPrincipalAt, prepareBaselineConfirmation,
  prepareLoanExpenseSnapshot, prepareLoanRevisionWrite, requireLoanHistory, validateLoanPayment,
  type LoadedLoanHistory, type LoanPaymentRow,
} from './loanHistory';

type WriteItem = BatchItem<'sqlite'>;

// This namespace exceeds the 128-character limit for client request IDs.
const undoKey = (id: string) => `entry-undo:${'/'.repeat(128)}${id}`;

export function saveExpenseUndo<T>(db: Db, userId: string, id: string, token: string, now: string, snapshot: T) {
  return db.insert(personalWriteReceipts).values({
    userId, requestId: undoKey(id), fingerprint: token, createdAt: now, resultJson: JSON.stringify(snapshot),
  });
}

export async function loadExpenseUndo<T>(db: Db, userId: string, id: string) {
  const row = await db.select().from(personalWriteReceipts).where(and(
    eq(personalWriteReceipts.userId, userId), eq(personalWriteReceipts.requestId, undoKey(id)),
  )).get();
  return row && { token: row.fingerprint, snapshot: JSON.parse(row.resultJson) as T };
}

export function clearExpenseUndo(db: Db, userId: string, id: string) {
  return db.delete(personalWriteReceipts).where(and(
    eq(personalWriteReceipts.userId, userId), eq(personalWriteReceipts.requestId, undoKey(id)),
  ));
}

export async function assertNotManualDraw(db: Db, userId: string, transactionId: string): Promise<void> {
  const draw = await db.select({ id: personalContractLoanDisbursements.id }).from(personalContractLoanDisbursements)
    .innerJoin(personalLoanSettings, and(
      eq(personalLoanSettings.userId, personalContractLoanDisbursements.userId),
      eq(personalLoanSettings.loanId, personalContractLoanDisbursements.loanId),
    )).where(and(
      eq(personalContractLoanDisbursements.userId, userId), eq(personalContractLoanDisbursements.transactionId, transactionId),
    )).get();
  if (draw) throw new ApiError('CONFLICT', 409, 'Reverse the draw from the loan history');
}

export function loanExpenseView(row: LoanPaymentRow, revision: number): LoanExpenseAllocationView {
  return {
    id: row.id, loanId: row.loanId, dueId: row.obligationId, principal: row.principal,
    extraPrincipal: row.extraPrincipal, interest: row.interest, fee: row.fee, revision,
  };
}

export async function loadLinkedLoanExpense(db: Db, userId: string, transactionId: string) {
  const allocation = personalLoanPaymentAllocations;
  return db.select({ row: allocation, revision: personalLoanSettings.revision })
    .from(allocation)
    .innerJoin(personalLoanSettings, and(
      eq(personalLoanSettings.userId, allocation.userId), eq(personalLoanSettings.loanId, allocation.loanId),
    )).where(and(eq(allocation.userId, userId), eq(allocation.transactionId, transactionId))).get();
}

export async function readLoanExpense(db: Db, userId: string, transactionId: string) {
  const existing = await loadLinkedLoanExpense(db, userId, transactionId);
  return existing && loanExpenseView(existing.row, existing.revision);
}

export async function loadLegacyLoanExpense(db: Db, userId: string, transactionId: string) {
  const payment = personalContractLoanPayments;
  return db.select({ id: payment.id, loanId: payment.loanId, manualLoanId: personalLoanSettings.loanId })
    .from(payment)
    .leftJoin(personalLoanSettings, and(
      eq(personalLoanSettings.userId, payment.userId), eq(personalLoanSettings.loanId, payment.loanId),
    ))
    .where(and(eq(payment.userId, userId), eq(payment.transactionId, transactionId))).get();
}

interface ExpenseSnapshot {
  type: string;
  currency: string;
  amount: number;
  date: string;
  hasFx?: boolean;
}

export async function prepareLoanExpenseChange(
  db: Db, userId: string, now: string, options: {
    transactionId: string;
    expense?: ExpenseSnapshot;
    allocation: LoanExpenseAllocation | null;
    expectedVersion: number;
    requestId?: string;
    previousLoanRevision?: number;
    previousBaselinePrincipal?: number;
    existing?: Awaited<ReturnType<typeof loadLinkedLoanExpense>>;
    legacy?: Awaited<ReturnType<typeof loadLegacyLoanExpense>>;
    restorePayment?: Pick<LoanPaymentRow, 'id' | 'createdAt'>;
  },
) {
  const { transactionId, allocation, expense, existing, legacy } = options;
  if (legacy && existing?.row.loanId !== legacy.loanId) {
    throw new ApiError('CONFLICT', 409, 'Manage the existing payment from the loan history');
  }

  const before: WriteItem[] = [prepareLoanExpenseSnapshot(db, userId, options.expectedVersion)];
  const after: WriteItem[] = [];
  let view: LoanExpenseAllocationView | undefined;
  let funding: ReservationFunding | undefined;
  let removed: { row: LoanPaymentRow; revision: number; baselinePrincipal?: number } | undefined;
  const previous = existing?.row;
  const sameLoan = previous !== undefined && previous.loanId === allocation?.loanId;
  const requestId = options.requestId ?? '';

  if (previous && !sameLoan) {
    const state = requireLoanHistory(await loadLoanHistory(db, userId, previous.loanId));
    const revision = options.previousLoanRevision ?? existing.revision;
    if ((allocation || expense) && options.previousLoanRevision === undefined) {
      throw new ApiError('VALIDATION', 422, 'Provide the previous loan revision');
    }
    checkRevision(state, revision);
    const anchor = previous.principal || previous.extraPrincipal
      ? prepareBaselineConfirmation(state, previous.date, { requestId, revision, baselinePrincipal: options.previousBaselinePrincipal }, now)
      : undefined;
    removed = {
      row: previous, revision: revision + 1,
      ...(anchor ? { baselinePrincipal: loanPrincipalAt(state, baselineAnchor(state).date) } : {}),
    };
    assertLoanPrincipalHistory({
      ...state,
      anchors: anchor ? [...state.anchors, anchor] : state.anchors,
      payments: state.payments.filter((row) => row.id !== previous.id),
      legacyPayments: state.legacyPayments.filter((row) => row.id !== legacy?.id),
    });
    before.push(...prepareLoanRevisionWrite(db, userId, previous.loanId, revision, now));
    if (anchor) before.push(...insertLoanCorrection(db, state, anchor));
    before.push(db.delete(personalLoanPaymentAllocations).where(and(
      eq(personalLoanPaymentAllocations.userId, userId), eq(personalLoanPaymentAllocations.id, previous.id),
    )));
  }
  if (legacy) before.push(db.delete(personalContractLoanPayments).where(and(
    eq(personalContractLoanPayments.userId, userId), eq(personalContractLoanPayments.id, legacy.id),
  )));

  if (allocation) {
    if (!expense || expense.type !== 'expense' || expense.currency !== 'VND' || expense.hasFx) {
      throw new ApiError('VALIDATION', 422, 'Loan payment must match an actual VND expense');
    }
    const { loanId, revision, baselinePrincipal, principal, interest, fee, dueId, reservedAmount } = allocation;
    const obligationId = dueId ?? null;
    const extraPrincipal = (allocation.extraPrincipal ?? 0) + (obligationId ? 0 : principal);
    const saved: LoanPaymentRow = {
      id: sameLoan ? previous.id : options.restorePayment?.id ?? newId(),
      userId, loanId, transactionId, obligationId, date: expense.date, principal: obligationId ? principal : 0,
      extraPrincipal, interest, fee, source: 'wallet',
      createdAt: sameLoan ? previous.createdAt : options.restorePayment?.createdAt ?? now, updatedAt: now,
    };
    if (saved.principal + extraPrincipal + interest + fee !== expense.amount) {
      throw new ApiError('VALIDATION', 422, 'Loan payment parts must sum to the expense amount');
    }
    const state = requireLoanHistory(await loadLoanHistory(db, userId, loanId));
    checkRevision(state, revision);
    if (state.loan.archivedAt) throw new ApiError('VALIDATION', 422, 'Loan is archived');
    const baselineDate = sameLoan && previous && (previous.principal || previous.extraPrincipal) && previous.date < saved.date
      ? previous.date : saved.date;
    const anchor = saved.principal || extraPrincipal || (sameLoan && (previous?.principal || previous?.extraPrincipal))
      ? prepareBaselineConfirmation(state, baselineDate, { requestId, revision, baselinePrincipal }, now)
      : undefined;
    validateLoanPayment({
      ...state,
      anchors: anchor ? [...state.anchors, anchor] : state.anchors,
      legacyPayments: state.legacyPayments.filter((row) => row.id !== legacy?.id),
    }, saved, sameLoan ? previous?.id : undefined);
    funding = loanExpenseFunding(state, saved, reservedAmount);
    before.push(...prepareLoanRevisionWrite(db, userId, loanId, revision, now));
    if (anchor) before.push(...insertLoanCorrection(db, state, anchor));
    after.push(sameLoan
      ? db.update(personalLoanPaymentAllocations).set(saved).where(and(
        eq(personalLoanPaymentAllocations.userId, userId), eq(personalLoanPaymentAllocations.id, saved.id),
      ))
      : db.insert(personalLoanPaymentAllocations).values(saved));
    view = loanExpenseView(saved, revision + 1);
  }
  return { before, after, view, funding, removed };
}

export function loanExpenseFunding(
  state: LoadedLoanHistory, parts: Pick<LoanPaymentRow, 'obligationId' | 'extraPrincipal'>, amount?: number,
): ReservationFunding | undefined {
  if (!amount) return undefined;
  const due = state.dues.find((row) => row.id === parts.obligationId);
  if (!state.settings.reservationId || (due?.type !== 'annual' && !parts.extraPrincipal)) {
    throw new ApiError('VALIDATION', 422, 'This loan payment cannot use reserved cash');
  }
  return { reservationId: state.settings.reservationId, amount };
}

function checkRevision(state: LoadedLoanHistory, revision: number): void {
  if (state.settings.revision !== revision) throw new ApiError('CONFLICT', 409, 'Loan changed');
}
