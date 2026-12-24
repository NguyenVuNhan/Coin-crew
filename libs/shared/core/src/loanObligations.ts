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

export interface ManualLoanInput {
  requestId: string;
  name: string;
  openingDate: string;
  openingPrincipal: number;
  openingWalletId?: string;
  monthlyTarget: number;
  scheduledEndDate?: string | null;
  rows?: readonly ObligationInput[];
}

export interface ManualLoanResponse {
  loan: {
    id: string;
    name: string;
    openingDate: string;
    openingPrincipal: number;
    monthlyTarget: number;
    scheduledEndDate: string | null;
    reservationId: string;
  };
  schedule: LoanObligationsResponse;
}
