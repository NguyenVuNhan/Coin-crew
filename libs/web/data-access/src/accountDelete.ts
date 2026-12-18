import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiSend, type ApiClientError } from './client';

export interface ScheduleAccountDeleteResponse {
  deleteAfter: string;
}

/** Schedules deletion of the signed-in account 30 days ahead; the account works normally until then. */
export function useScheduleAccountDelete() {
  const queryClient = useQueryClient();

  return useMutation<ScheduleAccountDeleteResponse, ApiClientError, void>({
    mutationFn: () => apiSend<ScheduleAccountDeleteResponse>('/api/me/delete', 'POST'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  });
}

/** Cancels the scheduled account deletion. */
export function useCancelAccountDelete() {
  const queryClient = useQueryClient();

  return useMutation<void, ApiClientError, void>({
    mutationFn: () => apiSend<void>('/api/me/delete/cancel', 'POST'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  });
}
