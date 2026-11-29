import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  AcceptRequest,
  AcceptResponse,
  AllocKindResponse,
  AllocKindsResponse,
  AllocPlanInput,
  AllocPlanResponse,
  AllocPlansResponse,
  AllocWalletFundView,
  AllocWalletResponse,
  AllocWalletsResponse,
  BreakdownResponse,
  DistributionResponse,
  SuggestRequest,
  SuggestResponse,
  WalletRateResponse,
} from '@cc/core';
import { apiFetch, apiSend, type ApiClientError } from './client';
import { WALLETS_KEY } from './personal';
import {
  PERSONAL_HOLDINGS_KEY,
  PERSONAL_PLANNED_KEY,
  PERSONAL_REPORT_KEY,
  PERSONAL_SUMMARY_KEY,
} from './personalMoney';

export const ALLOC_KINDS_KEY = ['me', 'personal', 'allocation', 'kinds'] as const;
export const ALLOC_WALLETS_KEY = ['me', 'personal', 'allocation', 'wallets'] as const;
export const ALLOC_PLANS_KEY = ['me', 'personal', 'allocation', 'plans'] as const;
export const ALLOC_DISTRIBUTION_KEY = ['me', 'personal', 'allocation', 'distribution'] as const;
export const ALLOC_BREAKDOWN_KEY = ['me', 'personal', 'allocation', 'breakdown'] as const;
export const ALLOC_SUGGEST_KEY = ['me', 'personal', 'allocation', 'suggest'] as const;

export interface SaveAllocWalletInput {
  walletId: string;
  kindId: string | null;
  fund: AllocWalletFundView | null;
}

export interface SetWalletRateInput {
  walletId: string;
  vndAmount: number;
}

export interface SaveAllocPlanInput {
  id?: string;
  input: AllocPlanInput;
}

export interface BreakdownParams {
  kindId?: string | null;
  walletId?: string | null;
}

async function invalidateAllocationCore(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ALLOC_DISTRIBUTION_KEY }),
    queryClient.invalidateQueries({ queryKey: ALLOC_BREAKDOWN_KEY }),
    queryClient.invalidateQueries({ queryKey: ALLOC_SUGGEST_KEY }),
    queryClient.invalidateQueries({ queryKey: ALLOC_PLANS_KEY }),
    queryClient.invalidateQueries({ queryKey: WALLETS_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_PLANNED_KEY }),
  ]);
}

export function useAllocKinds(opts?: {
  enabled?: boolean;
}): UseQueryResult<AllocKindsResponse, ApiClientError> {
  return useQuery<AllocKindsResponse, ApiClientError>({
    queryKey: ALLOC_KINDS_KEY,
    queryFn: () => apiFetch<AllocKindsResponse>('/api/me/personal/allocation/kinds'),
    enabled: opts?.enabled ?? true,
  });
}

export function useCreateAllocKind() {
  const queryClient = useQueryClient();

  return useMutation<AllocKindResponse, ApiClientError, { name: string }>({
    mutationFn: (input) =>
      apiSend<AllocKindResponse>('/api/me/personal/allocation/kinds', 'POST', input),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ALLOC_KINDS_KEY }),
        invalidateAllocationCore(queryClient),
      ]),
  });
}

export function useUpdateAllocKind() {
  const queryClient = useQueryClient();

  return useMutation<
    AllocKindResponse,
    ApiClientError,
    { id: string; name?: string; assetGroupName?: string | null }
  >({
    mutationFn: ({ id, ...body }) =>
      apiSend<AllocKindResponse>(
        `/api/me/personal/allocation/kinds/${encodeURIComponent(id)}`,
        'PATCH',
        body,
      ),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ALLOC_KINDS_KEY }),
        invalidateAllocationCore(queryClient),
      ]),
  });
}

export function useDeleteAllocKind() {
  const queryClient = useQueryClient();

  return useMutation<void, ApiClientError, string>({
    mutationFn: (id) =>
      apiSend<void>(`/api/me/personal/allocation/kinds/${encodeURIComponent(id)}`, 'DELETE'),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ALLOC_KINDS_KEY }),
        invalidateAllocationCore(queryClient),
      ]),
  });
}

export function useAllocWallets(opts?: {
  enabled?: boolean;
}): UseQueryResult<AllocWalletsResponse, ApiClientError> {
  return useQuery<AllocWalletsResponse, ApiClientError>({
    queryKey: ALLOC_WALLETS_KEY,
    queryFn: () => apiFetch<AllocWalletsResponse>('/api/me/personal/allocation/wallets'),
    enabled: opts?.enabled ?? true,
  });
}

export function useSaveAllocWallet() {
  const queryClient = useQueryClient();

  return useMutation<AllocWalletResponse, ApiClientError, SaveAllocWalletInput>({
    mutationFn: ({ walletId, kindId, fund }) =>
      apiSend<AllocWalletResponse>(
        `/api/me/personal/allocation/wallets/${encodeURIComponent(walletId)}`,
        'PUT',
        { kindId, fund },
      ),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ALLOC_WALLETS_KEY }),
        invalidateAllocationCore(queryClient),
      ]),
  });
}

export function useSetWalletRate() {
  const queryClient = useQueryClient();

  return useMutation<WalletRateResponse, ApiClientError, SetWalletRateInput>({
    mutationFn: ({ walletId, vndAmount }) =>
      apiSend<WalletRateResponse>(
        `/api/me/personal/wallets/${encodeURIComponent(walletId)}/rate`,
        'PUT',
        { vndAmount },
      ),
    onSuccess: () =>
      Promise.all([
        invalidateAllocationCore(queryClient),
        queryClient.invalidateQueries({ queryKey: PERSONAL_SUMMARY_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_HOLDINGS_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_REPORT_KEY }),
      ]),
  });
}

export function useAllocPlans(opts?: {
  enabled?: boolean;
}): UseQueryResult<AllocPlansResponse, ApiClientError> {
  return useQuery<AllocPlansResponse, ApiClientError>({
    queryKey: ALLOC_PLANS_KEY,
    queryFn: () => apiFetch<AllocPlansResponse>('/api/me/personal/allocation/plans'),
    enabled: opts?.enabled ?? true,
  });
}

export function useSaveAllocPlan() {
  const queryClient = useQueryClient();

  return useMutation<AllocPlanResponse, ApiClientError, SaveAllocPlanInput>({
    mutationFn: ({ id, input }) =>
      id
        ? apiSend<AllocPlanResponse>(
            `/api/me/personal/allocation/plans/${encodeURIComponent(id)}`,
            'PUT',
            input,
          )
        : apiSend<AllocPlanResponse>('/api/me/personal/allocation/plans', 'POST', input),
    onSuccess: () => invalidateAllocationCore(queryClient),
  });
}

export function useSetCurrentPlan() {
  const queryClient = useQueryClient();

  return useMutation<AllocPlanResponse, ApiClientError, string>({
    mutationFn: (id) =>
      apiSend<AllocPlanResponse>(
        `/api/me/personal/allocation/plans/${encodeURIComponent(id)}/current`,
        'POST',
      ),
    onSuccess: () => invalidateAllocationCore(queryClient),
  });
}

export function useDeleteAllocPlan() {
  const queryClient = useQueryClient();

  return useMutation<void, ApiClientError, string>({
    mutationFn: (id) =>
      apiSend<void>(`/api/me/personal/allocation/plans/${encodeURIComponent(id)}`, 'DELETE'),
    onSuccess: () => invalidateAllocationCore(queryClient),
  });
}

export function useDistribution(
  by: 'kind' | 'wallet' = 'kind',
  opts?: { enabled?: boolean },
): UseQueryResult<DistributionResponse, ApiClientError> {
  return useQuery<DistributionResponse, ApiClientError>({
    queryKey: [...ALLOC_DISTRIBUTION_KEY, by],
    queryFn: () =>
      apiFetch<DistributionResponse>(
        `/api/me/personal/allocation/distribution?by=${encodeURIComponent(by)}`,
      ),
    enabled: opts?.enabled ?? true,
  });
}

export function useBreakdown(
  params: BreakdownParams | null,
  opts?: { enabled?: boolean },
): UseQueryResult<BreakdownResponse, ApiClientError> {
  const kindId = params?.kindId ?? null;
  const walletId = params?.walletId ?? null;
  const hasTarget = (kindId !== null && walletId === null) || (kindId === null && walletId !== null);

  return useQuery<BreakdownResponse, ApiClientError>({
    queryKey: [...ALLOC_BREAKDOWN_KEY, kindId, walletId],
    queryFn: () => {
      const qs =
        kindId !== null
          ? `kindId=${encodeURIComponent(kindId)}`
          : `walletId=${encodeURIComponent(walletId!)}`;
      return apiFetch<BreakdownResponse>(`/api/me/personal/allocation/breakdown?${qs}`);
    },
    enabled: hasTarget && (opts?.enabled ?? true),
  });
}

export function useSuggestion(
  input: SuggestRequest | null,
  opts?: { enabled?: boolean },
): UseQueryResult<SuggestResponse, ApiClientError> {
  return useQuery<SuggestResponse, ApiClientError>({
    queryKey: [...ALLOC_SUGGEST_KEY, input],
    queryFn: () =>
      apiSend<SuggestResponse>('/api/me/personal/allocation/suggest', 'POST', input),
    enabled: input !== null && (opts?.enabled ?? true),
  });
}

export function useAcceptSuggestion() {
  const queryClient = useQueryClient();

  return useMutation<AcceptResponse, ApiClientError, AcceptRequest>({
    mutationFn: (input) =>
      apiSend<AcceptResponse>('/api/me/personal/allocation/accept', 'POST', input),
    onSuccess: () => invalidateAllocationCore(queryClient),
  });
}
