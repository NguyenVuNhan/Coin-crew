import type { LoanObligationView } from './loanObligations';
import type { ReadinessResult } from './loanReadiness';

export interface LoanOverviewHolding {
  kind: 'cash' | 'deposit';
  depositId: string | null;
  amount: number;
  maturityDate: string | null;
  /** Expected deposit availability. Null for liquid cash or an unposted past maturity. */
  availableOn: string | null;
  /** True when the ledger records the funds as liquid reserved cash. */
  availableNow: boolean;
  /** Total principal of a shared saving; omitted for single-loan savings. */
  savingAmount?: number;
  /** Other loans sharing this saving; omitted for single-loan savings. */
  sharedWith?: { id: string; name: string }[];
  /** True when a shared saving's typed shares do not add up to its principal. */
  needsDivision?: boolean;
}

export interface LoanOverviewWallet {
  walletId: string;
  walletName: string;
  holdings: LoanOverviewHolding[];
}

export interface LoanReturnedSaving {
  depositId: string;
  walletId: string;
  walletName: string;
  amount: number;
  returnedOn: string;
  /** Total returned amount of a shared saving; omitted for single-loan savings. */
  savingAmount?: number;
  /** Other loans sharing this saving; omitted for single-loan savings. */
  sharedWith?: { id: string; name: string }[];
}

/** Response to GET /me/personal/loans/:id/readiness. Amounts are in whole VND. */
export interface LoanOverview extends ReadinessResult {
  outstandingPrincipal: number;
  scheduledEndDate: string | null;
  monthlyTarget: number | null;
  freshContributions: number;
  totalReserved: number;
  /** Legacy interest field retained for older clients. */
  earnedInterest: number;
  reservationId: string | null;
  holdingsByWallet: LoanOverviewWallet[];
  returnedSavings?: LoanReturnedSaving[];
  obligations: LoanObligationView[];
  needsReview: boolean;
  futurePrincipalExceedsOutstanding: boolean;
}
