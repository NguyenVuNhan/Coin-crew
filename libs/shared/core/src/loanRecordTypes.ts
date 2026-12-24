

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
