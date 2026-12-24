
export interface ReservationLocation {
  readonly walletId: string;
  /** Liquid cash has neither deposit identifier. */
  readonly depositId?: string | null;
  /** Keeps the history of a closed deposit distinct after its deposit row is removed. */
  readonly detachedDepositHoldingId?: string;
  /** A null purpose identifies previously released funds. */
  readonly purposeId: string | null;
}

export interface ReservationLotSelection {
  readonly lotId: string;
  readonly amount: number;
}

export interface ReservationLot {
  readonly id: string;
  readonly originDate: string;
  readonly kind: 'principal' | 'earnings';
  readonly location: ReservationLocation;
  readonly amount: number;
}
