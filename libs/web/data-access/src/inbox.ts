import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  AllocConfirmBatchInput,
  AllocConfirmBatchResult,
  BatchConfirmInput,
  BatchConfirmResult,
  BatchDismissInput,
  BatchDismissResult,
  DupCandidate,
  InboxItemView,
  InboxResponse,
  LearnedResponse,
} from '@cc/core';
import { apiFetch, apiSend, type ApiClientError } from './client';
import { WALLETS_KEY } from './personal';
import {
  PERSONAL_BUDGETS_KEY,
  PERSONAL_HOLDINGS_KEY,
  PERSONAL_LIST_KEY,
  PERSONAL_PLANNED_KEY,
  PERSONAL_RECURRING_KEY,
  PERSONAL_REPORT_KEY,
  PERSONAL_SUMMARY_KEY,
} from './personalMoney';
import { requestTxCopySync } from './txCopy/hooks';

export const PERSONAL_INBOX_KEY = ['me', 'personal', 'inbox'] as const;
export const PERSONAL_INBOX_LEARNED_KEY = ['me', 'personal', 'inbox', 'learned'] as const;
export const PERSONAL_INBOX_RAW_KEY = ['me', 'personal', 'inbox', 'raw'] as const;
export const PERSONAL_INBOX_DISMISSED_MATCH_KEY = [
  'me',
  'personal',
  'inbox',
  'dismissed-match',
] as const;

export { PERSONAL_PLANNED_KEY } from './personalMoney';

const MAX_BATCH_IDS = 15;
const MAX_DISMISS_BATCH_IDS = 200;
const MAX_ALLOC_CONFIRM_CHUNK = 10;
const MAX_ALLOC_BATCH_IDS = 50;

export type DismissInboxReason = 'not_payment' | 'duplicate';

export interface DismissInboxInput {
  id: string;
  reason?: DismissInboxReason;
}

export interface ResolveDuplicateInput {
  id: string;
  matchKind: DupCandidate['kind'];
  matchId: string;
  same: boolean;
  replace?: boolean;
}

export type DeleteLearnedInput =
  | { kind: 'template'; id: string }
  | { kind: 'account'; source: string; last4: string }
  | { kind: 'merchant'; merchantKey: string };

export interface DismissedMatchParams {
  amount: number | null;
  currency?: string;
  at?: string;
}

export interface DismissedMatchResponse {
  item: InboxItemView | null;
}

export interface InboxRawResponse {
  text: string;
}

async function invalidateInbox(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_PLANNED_KEY }),
  ]);
}

async function invalidateInboxWithMoney(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    invalidateInbox(queryClient),
    queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_LEARNED_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_RECURRING_KEY }),
    queryClient.invalidateQueries({ queryKey: WALLETS_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_SUMMARY_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_LIST_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_HOLDINGS_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_REPORT_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_BUDGETS_KEY }),
    requestTxCopySync(),
  ]);
}

export function useInbox(opts?: {
  enabled?: boolean;
  importId?: string | null;
}): UseQueryResult<InboxResponse, ApiClientError> {
  const importId = opts?.importId?.trim() || null;
  return useQuery<InboxResponse, ApiClientError>({
    queryKey: importId ? [...PERSONAL_INBOX_KEY, importId] : PERSONAL_INBOX_KEY,
    queryFn: () =>
      apiFetch<InboxResponse>(
        importId
          ? `/api/me/personal/inbox?import=${encodeURIComponent(importId)}`
          : '/api/me/personal/inbox',
      ),
    enabled: opts?.enabled ?? true,
  });
}

export function useConfirmBatch() {
  const queryClient = useQueryClient();

  return useMutation<BatchConfirmResult, ApiClientError, BatchConfirmInput>({
    mutationFn: async ({ ids }) => {
      if (ids.length === 0) return { results: [] };
      const results: BatchConfirmResult['results'] = [];
      for (let i = 0; i < ids.length; i += MAX_BATCH_IDS) {
        const chunk = ids.slice(i, i + MAX_BATCH_IDS);
        const res = await apiSend<BatchConfirmResult>(
          '/api/me/personal/inbox/confirm-batch',
          'POST',
          { ids: chunk },
        );
        results.push(...res.results);
      }
      return { results };
    },
    onSuccess: () => invalidateInboxWithMoney(queryClient),
  });
}

export function useDismissInboxBatch() {
  const queryClient = useQueryClient();

  return useMutation<BatchDismissResult, ApiClientError, BatchDismissInput>({
    mutationFn: async ({ ids, reason }) => {
      if (ids.length === 0) return { dismissed: [], failed: [] };
      const dismissed: string[] = [];
      const failed: string[] = [];
      for (let i = 0; i < ids.length; i += MAX_DISMISS_BATCH_IDS) {
        const chunk = ids.slice(i, i + MAX_DISMISS_BATCH_IDS);
        const res = await apiSend<BatchDismissResult>(
          '/api/me/personal/inbox/dismiss-batch',
          'POST',
          reason ? { ids: chunk, reason } : { ids: chunk },
        );
        dismissed.push(...res.dismissed);
        failed.push(...res.failed);
      }
      return { dismissed, failed };
    },
    onSuccess: async () => {
      await invalidateInbox(queryClient);
    },
  });
}

export function useAllocConfirmBatch() {
  const queryClient = useQueryClient();

  return useMutation<AllocConfirmBatchResult, ApiClientError, AllocConfirmBatchInput>({
    mutationFn: async ({ confirmIds, skipIds }) => {
      if (confirmIds.length === 0 && skipIds.length === 0) {
        return { confirmed: [], skipped: [], failed: [] };
      }

      const requests: AllocConfirmBatchInput[] = [];
      if (
        confirmIds.length <= MAX_ALLOC_CONFIRM_CHUNK &&
        confirmIds.length + skipIds.length <= MAX_ALLOC_BATCH_IDS
      ) {
        requests.push({ confirmIds, skipIds });
      } else {
        for (let i = 0; i < confirmIds.length; i += MAX_ALLOC_CONFIRM_CHUNK) {
          requests.push({
            confirmIds: confirmIds.slice(i, i + MAX_ALLOC_CONFIRM_CHUNK),
            skipIds: [],
          });
        }
        for (let i = 0; i < skipIds.length; i += MAX_ALLOC_BATCH_IDS) {
          requests.push({
            confirmIds: [],
            skipIds: skipIds.slice(i, i + MAX_ALLOC_BATCH_IDS),
          });
        }
      }

      const confirmed: string[] = [];
      const skipped: string[] = [];
      const failed: string[] = [];
      for (const payload of requests) {
        const res = await apiSend<AllocConfirmBatchResult>(
          '/api/me/personal/allocation/confirm-batch',
          'POST',
          payload,
        );
        confirmed.push(...res.confirmed);
        skipped.push(...res.skipped);
        failed.push(...res.failed);
      }
      return { confirmed, skipped, failed };
    },
    onSuccess: async (data) => {
      if (data.confirmed.length > 0) {
        await invalidateInboxWithMoney(queryClient);
      } else {
        await Promise.all([
          invalidateInbox(queryClient),
          queryClient.invalidateQueries({ queryKey: PERSONAL_RECURRING_KEY }),
        ]);
      }
    },
  });
}

export function useDismissInboxItem() {
  const queryClient = useQueryClient();

  return useMutation<{ ok: true }, ApiClientError, DismissInboxInput>({
    mutationFn: ({ id, reason }) =>
      apiSend<{ ok: true }>(
        `/api/me/personal/inbox/${encodeURIComponent(id)}/dismiss`,
        'POST',
        reason ? { reason } : {},
      ),
    onSuccess: async () => {
      await invalidateInbox(queryClient);
    },
  });
}

export function useRestoreInboxItem() {
  const queryClient = useQueryClient();

  return useMutation<{ ok: true }, ApiClientError, string>({
    mutationFn: (id: string) =>
      apiSend<{ ok: true }>(
        `/api/me/personal/inbox/${encodeURIComponent(id)}/restore`,
        'POST',
      ),
    onSuccess: () => invalidateInbox(queryClient),
  });
}

export function useResolveDuplicate() {
  const queryClient = useQueryClient();

  return useMutation<{ ok: true }, ApiClientError, ResolveDuplicateInput>({
    mutationFn: ({ id, matchKind, matchId, same, replace }) =>
      apiSend<{ ok: true }>(
        `/api/me/personal/inbox/${encodeURIComponent(id)}/resolve`,
        'POST',
        replace ? { matchKind, matchId, same, replace: true } : { matchKind, matchId, same },
      ),
    onSuccess: (_data, vars) =>
      vars.same ? invalidateInboxWithMoney(queryClient) : invalidateInbox(queryClient),
  });
}

export function useInboxRaw(
  id: string | null | undefined,
  opts?: { enabled?: boolean },
): UseQueryResult<InboxRawResponse, ApiClientError> {
  const active = Boolean(id) && (opts?.enabled ?? true);
  return useQuery<InboxRawResponse, ApiClientError>({
    queryKey: [...PERSONAL_INBOX_RAW_KEY, id ?? ''],
    queryFn: () =>
      apiFetch<InboxRawResponse>(
        `/api/me/personal/inbox/${encodeURIComponent(id!)}/raw`,
      ),
    enabled: active,
  });
}

export function useLearned(opts?: {
  enabled?: boolean;
}): UseQueryResult<LearnedResponse, ApiClientError> {
  return useQuery<LearnedResponse, ApiClientError>({
    queryKey: PERSONAL_INBOX_LEARNED_KEY,
    queryFn: () => apiFetch<LearnedResponse>('/api/me/personal/inbox/learned'),
    enabled: opts?.enabled ?? true,
  });
}

export function useDeleteLearned() {
  const queryClient = useQueryClient();

  return useMutation<void, ApiClientError, DeleteLearnedInput>({
    mutationFn: (input) => {
      if (input.kind === 'template') {
        return apiSend<void>(
          `/api/me/personal/inbox/learned/templates/${encodeURIComponent(input.id)}`,
          'DELETE',
        );
      }
      if (input.kind === 'account') {
        return apiSend<void>(
          `/api/me/personal/inbox/learned/accounts/${encodeURIComponent(input.source)}/${encodeURIComponent(input.last4)}`,
          'DELETE',
        );
      }
      return apiSend<void>(
        `/api/me/personal/inbox/learned/merchants/${encodeURIComponent(input.merchantKey)}`,
        'DELETE',
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_LEARNED_KEY }),
        invalidateInbox(queryClient),
      ]);
    },
  });
}

export function useDismissedMatch(
  params: DismissedMatchParams | null,
  opts?: { enabled?: boolean },
): UseQueryResult<DismissedMatchResponse, ApiClientError> {
  const valid =
    Boolean(params) &&
    typeof params?.amount === 'number' &&
    Number.isSafeInteger(params.amount) &&
    params.amount > 0 &&
    Boolean(params.at && params.at.trim().length > 0);
  const currency = (params?.currency ?? 'VND').toUpperCase();
  const at = params?.at?.trim() ?? '';
  const amount = params?.amount ?? 0;

  return useQuery<DismissedMatchResponse, ApiClientError>({
    queryKey: [...PERSONAL_INBOX_DISMISSED_MATCH_KEY, amount, currency, at],
    queryFn: () => {
      const qs = new URLSearchParams({
        amount: String(amount),
        currency,
        at,
      });
      return apiFetch<DismissedMatchResponse>(
        `/api/me/personal/inbox/dismissed-match?${qs.toString()}`,
      );
    },
    enabled: valid && (opts?.enabled ?? true),
  });
}
