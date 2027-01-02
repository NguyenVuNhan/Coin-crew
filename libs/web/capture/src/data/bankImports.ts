import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { InboxResponse, LearnedResponse } from '@cc/core';
import type {
  BankCheckView,
  BankCorrectInput,
  BankDecision,
  BankLinesInput,
  BankPaidBackInput,
  BankSaveInput,
  BankSaveResult,
  CheckedUpToResponse,
  ImportGroupPayment,
  ImportView,
  SavedDifference,
  ToUpdateItem,
} from '@cc/core-capture';
import { apiFetch, apiSend } from '@cc/web-data-access/client';
import { PERSONAL_INBOX_KEY, PERSONAL_PLANNED_KEY } from '@cc/web-data-access/inbox';
import { WALLETS_KEY } from '@cc/web-data-access/personal';
import {
  PERSONAL_LIST_KEY,
  PERSONAL_REPORT_KEY,
  PERSONAL_SUMMARY_KEY,
} from '@cc/web-data-access/personalMoney';
import { sanitizeInboxResponse } from '../lib/bankDeadline';
import { PERSONAL_IMPORTS_KEY } from './imports';

const BASE = '/api/me/personal/imports/bank';
const TO_UPDATE_KEY = ['me', 'personal', 'to-update'] as const;
export const CHECK_KEY = (id: string) => ['me', 'personal', 'imports', id, 'bank'] as const;

const one = (id: string) => `${BASE}/${encodeURIComponent(id)}`;

const refreshImports = (client: QueryClient) =>
  client.invalidateQueries({ queryKey: PERSONAL_IMPORTS_KEY, exact: true });

/** Saved or corrected lines change what the inbox and the money screens show. */
function refreshMoney(client: QueryClient): void {
  for (const queryKey of [
    PERSONAL_IMPORTS_KEY, PERSONAL_INBOX_KEY, PERSONAL_PLANNED_KEY, WALLETS_KEY,
    PERSONAL_LIST_KEY, PERSONAL_SUMMARY_KEY, PERSONAL_REPORT_KEY, TO_UPDATE_KEY,
  ]) {
    void client.invalidateQueries({ queryKey });
  }
}

export function useCreateBankImport() {
  return useMutation({
    mutationFn: (body: { kind: 'pictures' | 'video'; requestId: string }) => apiSend<ImportView>(BASE, 'POST', body),
  });
}

/** Sends the parts in order; the answer to the last one is the compared check. */
export function useSendBankLines() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ importId, parts }: { importId: string; parts: BankLinesInput[] }) => {
      let view: BankCheckView | undefined;
      for (const part of parts) {
        view = await apiSend<BankCheckView>(`${one(importId)}/lines`, 'PUT', part);
      }
      return view!;
    },
    onSuccess: (view, { importId }) => {
      client.setQueryData(CHECK_KEY(importId), view);
      void refreshImports(client);
    },
  });
}

export function useBankCheck(importId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: CHECK_KEY(importId ?? ''),
    queryFn: () => apiFetch<BankCheckView>(one(importId!)),
    enabled: Boolean(importId) && enabled,
  });
}

const holdsPictures = (data: unknown) => /"bankWords"|"picture:|"kind":"pictures"/.test(JSON.stringify(data) ?? '');

/**
 * Clears cached bank checks, to-update items, and picture bank words/labels on access loss. Runs for everyone
 * without access, so lists without anything from a picture stay as they are and are not read again.
 */
export function clearPictureCaches(client: QueryClient): void {
  // A check that only answered with an error holds nothing; removing it would make the open page ask again.
  client.removeQueries({ predicate: (q) => q.queryKey.at(-1) === 'bank' && q.state.data !== undefined });
  client.removeQueries({ queryKey: TO_UPDATE_KEY });
  client.removeQueries({ queryKey: [...PERSONAL_IMPORTS_KEY, 'checked-up-to'] });
  client.removeQueries({ queryKey: PERSONAL_PLANNED_KEY, predicate: (q) => holdsPictures(q.state.data) });
  const now = Date.now();
  const inbox = client.getQueryCache().findAll({ queryKey: PERSONAL_INBOX_KEY, predicate: (q) => holdsPictures(q.state.data) });
  for (const { queryKey, state } of inbox) {
    const old = state.data as InboxResponse | LearnedResponse;
    if ('days' in old) client.setQueryData(queryKey, sanitizeInboxResponse(old, false, now));
    else if ('accounts' in old) {
      client.setQueryData(queryKey, { ...old, accounts: old.accounts.filter((a) => !a.source.startsWith('picture:')) });
    } else client.removeQueries({ queryKey, exact: true });
    void client.invalidateQueries({ queryKey, exact: true });
  }
}

export function useCheckedUpTo(enabled: boolean) {
  return useQuery({
    // Under the imports key: deleting or saving refreshes it with the history.
    queryKey: [...PERSONAL_IMPORTS_KEY, 'checked-up-to'],
    queryFn: () => apiFetch<CheckedUpToResponse>(`${BASE}/checked-up-to`),
    enabled,
  });
}

function useCheckChange<T>(importId: string, path: string, money: boolean) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: T) => apiSend<BankCheckView>(`${one(importId)}/${path}`, 'POST', body),
    onSuccess: (view) => {
      client.setQueryData(CHECK_KEY(importId), view);
      if (money) refreshMoney(client);
      else void refreshImports(client);
    },
  });
}

export function useDecide(importId: string) {
  return useCheckChange<BankDecision>(importId, 'decide', false);
}

export function useCorrectEntry(importId: string) {
  return useCheckChange<BankCorrectInput>(importId, 'correct', true);
}

export function sendDifferences(importId: string, differences: SavedDifference[]) {
  return apiSend<void>(`${one(importId)}/differences`, 'PUT', { differences });
}

export function useSendDifferences(importId: string) {
  return useMutation({
    mutationFn: (differences: SavedDifference[]) => sendDifferences(importId, differences),
  });
}

export function useSaveRows(importId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: BankSaveInput) => apiSend<BankSaveResult>(`${one(importId)}/save`, 'POST', body),
    onSuccess: () => refreshMoney(client),
  });
}

export function usePaidBack(importId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: BankPaidBackInput) =>
      apiSend<{ payments: ImportGroupPayment[] }>(`${one(importId)}/paid-back`, 'POST', body),
    onSuccess: () => {
      refreshMoney(client);
      void client.invalidateQueries({ queryKey: CHECK_KEY(importId) });
    },
  });
}

export function useLeaveCheck(importId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => apiSend<{ moved: number }>(`${one(importId)}/leave`, 'POST', undefined, undefined, { keepalive: true }),
    onSuccess: () => refreshMoney(client),
  });
}

export function useToUpdate(enabled = true) {
  return useQuery({
    enabled,
    queryKey: TO_UPDATE_KEY,
    queryFn: () => apiFetch<{ items: ToUpdateItem[] }>('/api/me/personal/to-update'),
  });
}

export function useLeaveAsOther() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (transactionId: string) =>
      apiSend<void>(`/api/me/personal/to-update/${encodeURIComponent(transactionId)}`, 'DELETE'),
    onSuccess: () => client.invalidateQueries({ queryKey: TO_UPDATE_KEY }),
  });
}

function useDelete(path: (id: string) => string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiSend<void>(path(id), 'DELETE'),
    onSuccess: (_, id) => {
      // A stale query can still display bank words offline. Clear those copies immediately.
      for (const queryKey of [PERSONAL_INBOX_KEY, PERSONAL_PLANNED_KEY, TO_UPDATE_KEY]) {
        void client.resetQueries({ queryKey });
      }
      void client.resetQueries({
        queryKey: id === 'all' ? PERSONAL_IMPORTS_KEY : CHECK_KEY(id),
        predicate: (q) => q.queryKey.at(-1) === 'bank',
      });
      void refreshImports(client);
      void client.invalidateQueries({ queryKey: [...PERSONAL_IMPORTS_KEY, 'checked-up-to'] });
    },
  });
}

export function useDeleteCheck() {
  return useDelete((id) => `${one(id)}/check`);
}

export function useDeleteAllChecks() {
  return useDelete(() => `${BASE}/checks`);
}
