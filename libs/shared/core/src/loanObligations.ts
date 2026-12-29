import type { Obligation as StoredObligation } from './loanRecordTypes';

export type ObligationInput = Pick<StoredObligation, 'type' | 'date' | 'principal' | 'interest'>;

export interface LoanObligationView extends ObligationInput {
  id: string;
  paidPrincipal: number;
  paidInterest: number;
}

export interface LoanObligationsInput {
  requestId: string;
  revision: number;
  /** The full previewed schedule. A row keeps its identity when its type and date match. */
  rows: readonly ObligationInput[];
}

export interface LoanObligationsResponse {
  revision: number;
  rows: LoanObligationView[];
  futurePrincipalExceedsOutstanding: boolean;
}

export type LoanRepaymentInterest =
  | { kind: 'monthly'; every: number; anchorDate: string; day?: number }
  | { kind: 'atEnd' };

/** What the owner enters so the app can work out the dues. */
export interface LoanRepaymentTerms {
  /** Yearly interest rate in millionths (65_000 = 6.5%). */
  rateMicro: number;
  /** Legacy day of the month interest is due, 1 to 31. Short months use their last day. Used when `interest` is absent. */
  dueDay?: number;
  /** Legacy months between interest payments, 1 to 12, counted from the start month. Monthly when left out. */
  interestEveryMonths?: number;
  /** Interest schedule rule. Replaces `dueDay` and `interestEveryMonths`. */
  interest?: LoanRepaymentInterest;
  /** Principal the bank requires each year. Zero if none. */
  minPrincipalPerYear: number;
}

export interface ManualLoanInput {
  requestId: string;
  name: string;
  openingDate: string;
  openingPrincipal: number;
  openingWalletId?: string;
  monthlyTarget: number;
  scheduledEndDate?: string | null;
  rows?: readonly ObligationInput[];
  /** Builds the schedule from these terms. Needs `scheduledEndDate` and replaces `rows`. */
  terms?: LoanRepaymentTerms;
}

export interface ManualLoanResponse {
  loan: {
    id: string;
    name: string;
    openingDate: string;
    openingPrincipal: number;
    monthlyTarget: number;
    scheduledEndDate: string | null;
    reservationId: string | null;
  };
  schedule: LoanObligationsResponse;
}
