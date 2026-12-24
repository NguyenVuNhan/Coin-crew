import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { CaptureKeyCreated, CaptureKeysResponse, CreditCheckView } from '@cc/core-capture';
import { apiFetch, apiSend, type ApiClientError } from '@cc/web-data-access/client';
import { WALLETS_KEY } from '@cc/web-data-access/personal';
import {
  PERSONAL_BUDGETS_KEY,
  PERSONAL_LIST_KEY,
  PERSONAL_REPORT_KEY,
  PERSONAL_SUMMARY_KEY,
} from '@cc/web-data-access/personalMoney';
import { requestTxCopySync } from '@cc/web-data-access/txCopy/hooks';

export const CAPTURE_KEYS_KEY = ['me', 'personal', 'capture', 'keys'] as const;
export const WALLET_CREDIT_CHECK_KEY = ['me', 'personal', 'wallets', 'credit-check'] as const;

export function useCaptureKeys(opts?: {
  enabled?: boolean;
}): UseQueryResult<CaptureKeysResponse, ApiClientError> {
  return useQuery<CaptureKeysResponse, ApiClientError>({
    queryKey: CAPTURE_KEYS_KEY,
    queryFn: () => apiFetch<CaptureKeysResponse>('/api/me/personal/capture/keys'),
    enabled: opts?.enabled ?? true,
  });
}

export function useCreateCaptureKey() {
  const queryClient = useQueryClient();

  return useMutation<CaptureKeyCreated, ApiClientError, { name: string }>({
    mutationFn: (input) =>
      apiSend<CaptureKeyCreated>('/api/me/personal/capture/keys', 'POST', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CAPTURE_KEYS_KEY }),
  });
}

export function useRevokeCaptureKey() {
  const queryClient = useQueryClient();

  return useMutation<void, ApiClientError, string>({
    mutationFn: (id: string) =>
      apiSend<void>(
        `/api/me/personal/capture/keys/${encodeURIComponent(id)}/revoke`,
        'POST',
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CAPTURE_KEYS_KEY }),
  });
}

export function useCreditCheck(
  walletId: string | null | undefined,
  opts?: { enabled?: boolean },
): UseQueryResult<CreditCheckView, ApiClientError> {
  const active = Boolean(walletId) && (opts?.enabled ?? true);
  return useQuery<CreditCheckView, ApiClientError>({
    queryKey: [...WALLET_CREDIT_CHECK_KEY, walletId ?? ''],
    queryFn: () =>
      apiFetch<CreditCheckView>(
        `/api/me/personal/wallets/${encodeURIComponent(walletId!)}/credit-check`,
      ),
    enabled: active,
  });
}

export function useWalletCredit(
  walletId: string | null | undefined,
  opts?: { enabled?: boolean },
): UseQueryResult<CreditCheckView, ApiClientError> {
  return useCreditCheck(walletId, opts);
}

export function useSetWalletCredit() {
  const queryClient = useQueryClient();

  return useMutation<
    { creditLimit: number | null },
    ApiClientError,
    { walletId: string; creditLimit: number | null }
  >({
    mutationFn: ({ walletId, creditLimit }) =>
      apiSend<{ creditLimit: number | null }>(
        `/api/me/personal/wallets/${encodeURIComponent(walletId)}/credit`,
        'PUT',
        { creditLimit },
      ),
    onSuccess: (_data, vars) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [...WALLET_CREDIT_CHECK_KEY, vars.walletId] }),
        queryClient.invalidateQueries({ queryKey: WALLETS_KEY }),
      ]),
  });
}

export function useFixCreditCheck() {
  const queryClient = useQueryClient();

  return useMutation<{ entryId: string | null }, ApiClientError, string>({
    mutationFn: (walletId: string) =>
      apiSend<{ entryId: string | null }>(
        `/api/me/personal/wallets/${encodeURIComponent(walletId)}/credit-check/fix`,
        'POST',
      ),
    onSuccess: (_data, walletId) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: [...WALLET_CREDIT_CHECK_KEY, walletId] }),
        queryClient.invalidateQueries({ queryKey: WALLETS_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_SUMMARY_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_LIST_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_REPORT_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_BUDGETS_KEY }),
        requestTxCopySync(),
      ]),
  });
}

export function useDismissCreditCheck() {
  const queryClient = useQueryClient();

  return useMutation<{ ok: true }, ApiClientError, string>({
    mutationFn: (walletId: string) =>
      apiSend<{ ok: true }>(
        `/api/me/personal/wallets/${encodeURIComponent(walletId)}/credit-check/dismiss`,
        'POST',
      ),
    onSuccess: (_data, walletId) =>
      queryClient.invalidateQueries({ queryKey: [...WALLET_CREDIT_CHECK_KEY, walletId] }),
  });
}
