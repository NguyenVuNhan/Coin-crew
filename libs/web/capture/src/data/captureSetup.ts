import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { CaptureSetupView } from '@cc/core-capture';
import { apiFetch, apiSend, type ApiClientError } from '@cc/web-data-access/client';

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

/** Two answers (AI reading, sample sharing); a bare 'yes' | 'no' answers both. */
export type CaptureConsentAnswer = 'yes' | 'no' | { ai: 'yes' | 'no'; samples: 'yes' | 'no' };

export function useSetCaptureConsent() {
  const queryClient = useQueryClient();

  return useMutation<CaptureSetupView, ApiClientError, CaptureConsentAnswer>({
    mutationFn: (answer: CaptureConsentAnswer) =>
      apiSend<CaptureSetupView>(
        '/api/me/personal/capture/consent',
        'PUT',
        typeof answer === 'string' ? { choice: answer } : answer,
      ),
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
