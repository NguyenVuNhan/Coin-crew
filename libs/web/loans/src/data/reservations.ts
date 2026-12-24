import type {
  CreateReservationInput,
  ReservationCommand,
  ReservationMovementResponse,
  ReservationResponse,
  ReservationsResponse,
} from '@cc/core-loans';
import { RESERVATIONS_KEY } from '@cc/web-data-access/financialKeys';
import { useFinancialCommand, useFinancialQuery, type WithOptionalRequestId } from '@cc/web-data-access/financialCommands';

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
