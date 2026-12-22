import type { EntriesResponse, EntryInput, EntryView } from './api-types';
import type { PaymentAllocation } from './loanRecordTypes';
import type { EntryReservationInput } from './reservationCommands';

export interface LoanExpenseAllocation {
  loanId: string;
  dueId?: string | null;
  principal: number;
  extraPrincipal?: number;
  interest: number;
  fee: number;
  revision: number;
  baselinePrincipal?: number;
  /** Matching cash to use from the loan's reservation in the paying wallet. */
  reservedAmount?: number;
}

export interface LoanExpenseAllocationView extends Omit<LoanExpenseAllocation, 'baselinePrincipal' | 'reservedAmount'> {
  id: string;
  dueId: string | null;
  extraPrincipal: number;
}

export type LoanExpenseCommand = Extract<EntryInput, { type: 'expense' | 'income' }> & EntryReservationInput & {
  type: 'expense';
  requestId: string;
  /** Null removes the allocation and keeps the entry and its original funding. */
  loanAllocation: LoanExpenseAllocation | null;
};

export type LoanExpenseResult = EntriesResponse;

/** Use the entry's reporting preference for fees and the loan defaults for principal and interest. */
export function reportableAmount(
  entry: Pick<EntryView, 'amount' | 'excludeFromReports'>, parts: readonly PaymentAllocation[],
): number {
  if (!parts.length) return entry.excludeFromReports ? 0 : entry.amount;
  return parts.reduce((amount, part) => amount + part.interest + (entry.excludeFromReports ? 0 : part.fee), 0);
}
