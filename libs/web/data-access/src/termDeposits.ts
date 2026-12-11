import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { TermDepositInput, TermDepositsResponse, TermDepositView } from '@cc/core';
import { apiFetch, apiSend, type ApiClientError } from './client';
import { LOANS_KEY } from './contractLoans';
import { WALLETS_KEY } from './personal';
import { PERSONAL_LIST_KEY, PERSONAL_REPORT_KEY, PERSONAL_SUMMARY_KEY } from './personalMoney';
import { requestTxCopySync } from './txCopy/hooks';

export const DEPOSITS_KEY = ['me', 'personal', 'deposits'] as const;

const DEPOSITS_PATH = '/api/me/personal/deposits';

/** Close a deposit early; `date` (`YYYY-MM-DD`) is the close day, today when left out. */
export interface CloseDepositInput {
  id: string;
  date?: string;
}

export interface UpdateDepositInput {
  id: string;
  input: Partial<Omit<TermDepositInput, 'walletId'>>;
}

/** A deposit writes transactions, so wallets, lists, reports and the loan planner all change with it. */
async function invalidateDepositQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: DEPOSITS_KEY }),
    queryClient.invalidateQueries({ queryKey: LOANS_KEY }),
    queryClient.invalidateQueries({ queryKey: WALLETS_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_SUMMARY_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_REPORT_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_LIST_KEY }),
    requestTxCopySync(),
  ]);
}

export function useDeposits(
  walletId?: string,
  opts?: { enabled?: boolean; status?: 'active' | 'all' },
): UseQueryResult<TermDepositsResponse, ApiClientError> {
  const status = opts?.status ?? 'active';
  return useQuery<TermDepositsResponse, ApiClientError>({
    queryKey:
      status === 'all'
        ? [...DEPOSITS_KEY, walletId ?? 'all', 'all']
        : [...DEPOSITS_KEY, walletId ?? 'all'],
    queryFn: () =>
      apiFetch<TermDepositsResponse>(
        walletId
          ? `${DEPOSITS_PATH}?walletId=${encodeURIComponent(walletId)}&status=${status}`
          : `${DEPOSITS_PATH}?status=${status}`,
      ),
    enabled: opts?.enabled ?? true,
  });
}

export function useCreateDeposit() {
  const queryClient = useQueryClient();

  return useMutation<{ deposit: TermDepositView }, ApiClientError, TermDepositInput>({
    mutationFn: (input) =>
      apiSend<{ deposit: TermDepositView }>(DEPOSITS_PATH, 'POST', input),
    onSuccess: () => invalidateDepositQueries(queryClient),
  });
}

export function useUpdateDeposit() {
  const queryClient = useQueryClient();

  return useMutation<{ deposit: TermDepositView }, ApiClientError, UpdateDepositInput>({
    mutationFn: ({ id, input }) =>
      apiSend<{ deposit: TermDepositView }>(
        `${DEPOSITS_PATH}/${encodeURIComponent(id)}`,
        'PATCH',
        input,
      ),
    onSuccess: () => invalidateDepositQueries(queryClient),
  });
}

export function useCloseDeposit() {
  const queryClient = useQueryClient();

  return useMutation<{ deposit: TermDepositView }, ApiClientError, CloseDepositInput>({
    mutationFn: ({ id, date }) =>
      apiSend<{ deposit: TermDepositView }>(
        `${DEPOSITS_PATH}/${encodeURIComponent(id)}/close`,
        'POST',
        date ? { date } : {},
      ),
    onSuccess: () => invalidateDepositQueries(queryClient),
  });
}

export function useDeleteDeposit() {
  const queryClient = useQueryClient();

  return useMutation<void, ApiClientError, string>({
    mutationFn: (id) => apiSend<void>(`${DEPOSITS_PATH}/${encodeURIComponent(id)}`, 'DELETE'),
    onSuccess: () => invalidateDepositQueries(queryClient),
  });
}
