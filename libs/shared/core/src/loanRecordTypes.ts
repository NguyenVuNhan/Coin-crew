export interface LoanSettings {
  loanId: string;
  userId: string;
  reservationId: string | null;
  monthlyTarget: number | null;
  scheduledEndDate: string | null;
  cutoverDate: string | null;
  cutoverVersion: number | null;
  needsReview: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export type ObligationType = 'monthly' | 'annual';

export interface Obligation {
  id: string;
  userId: string;
  loanId: string;
  type: ObligationType;
  date: string;
  principal: number;
  interest: number;
  createdAt: string;
  updatedAt: string;
}

/** One payment with its component amounts and optional links to a wallet expense and due. */
export interface PaymentAllocation {
  id: string;
  userId: string;
  loanId: string;
  transactionId: string | null;
  obligationId: string | null;
  date: string;
  principal: number;
  extraPrincipal: number;
  interest: number;
  fee: number;
  source: 'wallet' | 'other';
  createdAt: string;
  updatedAt: string;
}

export interface PrincipalAnchor {
  id: string;
  userId: string;
  loanId: string;
  /** Principal is effective at the end of this local date. */
  date: string;
  principal: number;
  kind: 'opening' | 'cutover' | 'correction';
  supersedesAnchorId: string | null;
  reversedAt: string | null;
  createdAt: string;
}
