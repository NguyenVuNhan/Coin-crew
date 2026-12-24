import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { TripView } from '@cc/core';
import { apiSend, type ApiClientError } from '@cc/web-data-access/client';

/** Renames a group (admins only). The new name shows at once, then every list that carries it refetches. */
export function useRenameGroup(tripId: string) {
  const queryClient = useQueryClient();

  return useMutation<unknown, ApiClientError, string>({
    mutationFn: (name: string) => apiSend('/api/trips/' + tripId, 'PATCH', { name: name.normalize('NFC').trim() }, tripId),
    onSuccess: async (_data, name) => {
      const previous = queryClient.getQueryData<TripView>(['trip', tripId]);
      if (previous) {
        queryClient.setQueryData<TripView>(['trip', tripId], {
          ...previous,
          trip: { ...previous.trip, name: name.normalize('NFC').trim() },
        });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['trip', tripId] }),
        queryClient.invalidateQueries({ queryKey: ['trips'] }),
        queryClient.invalidateQueries({ queryKey: ['me', 'trips'] }),
      ]);
    },
  });
}
