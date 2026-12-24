import type { ReservationLot, ReservationLotSelection, WalletReservationTotals } from '@cc/core';
import type { Movement, Reservation } from './reservationTypes';

export interface CreateReservationInput {
  name: string;
  requestId: string;
}

export type ReservationCommand = {
  requestId: string;
  revision?: number;
  walletId: string;
  date: string;
  amount: number;
  lots?: readonly ReservationLotSelection[];
} & (
  | { kind: 'reserve' | 'release'; toReservationId?: never }
  | { kind: 'move'; toReservationId: string }
);

export interface ReservationResponse {
  reservation: Reservation;
}

export interface ReservationMovementResponse extends ReservationResponse {
  movements: Omit<Movement, 'sequence'>[];
}

export interface ReservationsResponse {
  reservations: Reservation[];
  wallets: WalletReservationTotals[];
  lots: readonly ReservationLot[];
}
