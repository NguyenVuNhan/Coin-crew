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
