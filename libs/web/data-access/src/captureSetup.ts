import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { CaptureSetupView } from '@cc/core';
import { apiFetch, apiSend, type ApiClientError } from './client';

export const CAPTURE_SETUP_KEY = ['me', 'personal', 'capture', 'setup'] as const;

export function useCaptureSetup(opts?: {
  enabled?: boolean;
  refetchInterval?: number | false;
}): UseQueryResult<CaptureSetupView, ApiClientError> {
  return useQuery<CaptureSetupView, ApiClientError>({
    queryKey: CAPTURE_SETUP_KEY,
    queryFn: () => apiFetch<CaptureSetupView>('/api/me/personal/capture/setup'),
    enabled: opts?.enabled ?? true,
    refetchInterval: opts?.refetchInterval,
  });
}

export function useSetCaptureConsent() {
  const queryClient = useQueryClient();

  return useMutation<CaptureSetupView, ApiClientError, 'yes' | 'no'>({
    mutationFn: (choice: 'yes' | 'no') =>
      apiSend<CaptureSetupView>('/api/me/personal/capture/consent', 'PUT', { choice }),
    onSuccess: (result) => {
      queryClient.setQueryData(CAPTURE_SETUP_KEY, result);
    },
  });
}

export function useSetCaptureApps() {
  const queryClient = useQueryClient();

  return useMutation<CaptureSetupView, ApiClientError, string[]>({
    mutationFn: (apps: string[]) =>
      apiSend<CaptureSetupView>('/api/me/personal/capture/apps', 'PUT', { apps }),
    onSuccess: (result) => {
      queryClient.setQueryData(CAPTURE_SETUP_KEY, result);
    },
  });
}
