import type {
  CreateReservationInput,
  ReservationCommand,
  ReservationMovementResponse,
  ReservationResponse,
  ReservationsResponse,
} from '@cc/core';
import { useFinancialCommand, useFinancialQuery, type WithOptionalRequestId } from './financialCommands';

export const RESERVATIONS_KEY = ['me', 'personal', 'reservations'] as const;

const RESERVATIONS_PATH = '/api/me/personal/reservations';

export interface ReservationMoveInput {
  reservationId: string;
  input: WithOptionalRequestId<ReservationCommand>;
}

export function useReservations(opts?: { enabled?: boolean }) {
  return useFinancialQuery<ReservationsResponse>(RESERVATIONS_KEY, RESERVATIONS_PATH, opts?.enabled);
}

export function useCreateReservation() {
  return useFinancialCommand<ReservationResponse, WithOptionalRequestId<CreateReservationInput>>(
    RESERVATIONS_PATH,
    (body) => ({ path: RESERVATIONS_PATH, method: 'POST', body }),
  );
}

export function useReservationMove() {
  return useFinancialCommand<ReservationMovementResponse, ReservationMoveInput>(
    'reservation-move',
    ({ reservationId, input: body }) => ({
      path: `${RESERVATIONS_PATH}/${encodeURIComponent(reservationId)}/movements`,
      method: 'POST',
      body,
    }),
  );
}
