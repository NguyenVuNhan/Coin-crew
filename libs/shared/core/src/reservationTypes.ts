/** An owner-scoped savings purpose. */
export interface Reservation {
  id: string;
  userId: string;
  name: string;
  revision: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReservationHolding {
  id: string;
  userId: string;
  /** Null for cash lots released from a purpose and still available for reuse. */
  reservationId: string | null;
  walletId: string;
  kind: 'cash' | 'deposit';
  depositId: string | null;
  releasedAt: string | null;
  createdAt: string;
}

export type MovementKind =
  | 'contribution'
  | 'earnings'
  | 'move'
  | 'release'
  | 'payment'
  | 'spend'
  | 'reversal';

export interface Movement {
  id: string;
  userId: string;
  reservationId: string | null;
  /** Orders movements with the same effective date. */
  sequence: number;
  date: string;
  kind: MovementKind;
  amount: number;
  fromHoldingId: string | null;
  toHoldingId: string | null;
  /** Identifies the movement that first contributed or earned the lot. */
  originMovementId: string | null;
  reversesMovementId: string | null;
  transactionId: string | null;
  createdAt: string;
}
