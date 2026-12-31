import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SHARING_TEXT_VERSION, type SharingChange, type SharingView } from '@cc/core';
import { apiFetch, apiSend, type ApiClientError } from './client';

export const SHARING_KEY = ['me', 'sharing'] as const;

export function useSharing(opts?: { enabled?: boolean }) {
  return useQuery<SharingView, ApiClientError>({
    queryKey: SHARING_KEY,
    queryFn: () => apiFetch<SharingView>('/api/me/sharing'),
    enabled: opts?.enabled,
  });
}

export function useSetSharing() {
  const client = useQueryClient();
  return useMutation<SharingView, ApiClientError, Omit<SharingChange, 'textVersion'>>({
    scope: { id: 'sharing' },
    mutationFn: ({ purpose, choice }) => apiSend<SharingView>('/api/me/sharing', 'PATCH', {
      purpose, choice, textVersion: SHARING_TEXT_VERSION[purpose],
    }),
    onSuccess: async (view) => {
      await client.cancelQueries({ queryKey: SHARING_KEY });
      client.setQueryData(SHARING_KEY, view);
      void client.invalidateQueries({ queryKey: ['me', 'personal', 'capture', 'setup'] });
      void client.invalidateQueries({ queryKey: ['trip'] });
    },
  });
}
