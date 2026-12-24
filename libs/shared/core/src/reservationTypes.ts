

export interface ReservationHolding {
  id: string;
  userId: string;
  /** Null for released lots that retain their cash or locked deposit location. */
  reservationId: string | null;
  walletId: string;
  kind: 'cash' | 'deposit';
  depositId: string | null;
  releasedAt: string | null;
  createdAt: string;
}
