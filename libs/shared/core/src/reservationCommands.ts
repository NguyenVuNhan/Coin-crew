import type { EntryView, WalletDetailView } from './api-types';
import type { ReservationLotSelection } from './reservations';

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
