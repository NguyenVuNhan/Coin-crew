import type { EntryView, WalletDetailView } from './api-types';
import type { ReservationLot, ReservationLotSelection } from './reservations';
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

export interface ReservationFunding {
  reservationId: string;
  amount: number;
  lots?: readonly ReservationLotSelection[];
}

export interface EntryReservationInput {
  reservationReleases?: ReservationFunding[];
  reservationTransfers?: ReservationFunding[];
}

export interface WalletReservationTotals {
  walletId: string;
  liquidMinor: number;
  availableMinor: number;
  reservedMinor: number;
  lockedMinor: number;
}

export type ReservationWalletView = WalletDetailView & Omit<WalletReservationTotals, 'walletId'>;
export type ReservationEntryView = EntryView & EntryReservationInput;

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
