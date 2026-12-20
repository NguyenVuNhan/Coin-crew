import {
  hashKey, useMutation, useQuery, useQueryClient, type MutationFunctionContext, type QueryClient,
} from '@tanstack/react-query';
import type { MeResponse } from '@cc/core';
import { sessionStore } from '@cc/web-platform/session';
import { apiFetch, apiSend, ApiClientError } from './client';
import { invalidateFinancialQueries } from './financialQueries';
import { useMe } from './hooks';
import { requestTxCopySync } from './txCopy/hooks';

export type WithOptionalRequestId<Input> = Input extends { requestId: string }
  ? Omit<Input, 'requestId'> & { requestId?: string }
  : Input;

interface CommandRequest {
  path: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body: object & { requestId?: string };
  requestIdInQuery?: boolean;
}

// A command with an unknown outcome can be retried after the originating hook unmounts.
// A distinct owner, URL, or payload gets a different receipt.
const pendingByClient = new WeakMap<QueryClient, Map<string, string>>();
const preparedCommands = new WeakMap<MutationFunctionContext, {
  request: CommandRequest;
  requestId: string;
  fingerprint: string;
  pending: Map<string, string>;
  storageKey: string | undefined;
}>();

async function receiptStorageKey(fingerprint: string): Promise<string | undefined> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprint));
    const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `cc-pending-financial-write-${hex}`;
  } catch {
    return undefined;
  }
}

function storedReceipt(key: string | undefined): string | undefined {
  try {
    return key ? sessionStorage.getItem(key) ?? undefined : undefined;
  } catch {
    return undefined;
  }
}

function storeReceipt(key: string | undefined, requestId: string | null) {
  if (!key) return;
  try {
    if (requestId === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, requestId);
  } catch {
    // Restricted browsers can still retry through the in-memory map.
  }
}

export function currentFinancialOwner(client: QueryClient): string | undefined {
  return client.getQueryData<MeResponse>(['me'])?.user?.id;
}

function ownerChanged() {
  return new ApiClientError('UNAUTHENTICATED', 401, 'The signed-in account changed.');
}

export function useFinancialQuery<Data>(
  key: readonly unknown[],
  path: string,
  enabled = true,
) {
  const client = useQueryClient();
  const owner = useMe({ enabled }).data?.user?.id;
  const token = sessionStore.token();
  const requireOwner = () => {
    if (!owner || owner !== currentFinancialOwner(client) || token !== sessionStore.token()) {
      throw ownerChanged();
    }
  };
  return useQuery<Data, ApiClientError>({
    queryKey: [...key, { owner }],
    enabled: Boolean(owner) && enabled,
    queryFn: async ({ signal }) => {
      requireOwner();
      const result = await apiFetch<Data>(path, { signal });
      requireOwner();
      return result;
    },
  });
}

function hasUnknownOutcome(error: unknown): boolean {
  return !(error instanceof ApiClientError) || error.status === 0 || error.status >= 500;
}

export function useFinancialCommand<Data, Input>(
  key: string,
  request: (input: Input) => CommandRequest,
  invalidate = invalidateFinancialQueries,
) {
  const client = useQueryClient();
  const owner = useMe({ enabled: false }).data?.user?.id;
  const token = sessionStore.token();
  const stillOwnsCommand = () => owner === currentFinancialOwner(client) && token === sessionStore.token();

  const refresh = () => {
    if (!stillOwnsCommand()) return;
    return Promise.all([invalidate(client), requestTxCopySync(owner)]);
  };

  return useMutation<Data, ApiClientError, Input>({
    // React Query retains the original options of a paused mutation when this key changes.
    mutationKey: ['financial-write', owner, key],
    networkMode: 'online',
    retry: (count, error) => count === 0 && stillOwnsCommand() && hasUnknownOutcome(error),
    onMutate: async (input, context) => {
      if (!owner || !stillOwnsCommand()) throw ownerChanged();
      const { path, method, body, requestIdInQuery } = request(input);
      const { requestId: suppliedId, ...payload } = body;
      const fingerprint = hashKey([sessionStore.apiBase(), owner, method, path, payload, suppliedId]);
      // Only the request ID and a digest of the command are stored across a reload.
      const storageKey = await receiptStorageKey(fingerprint);
      if (!stillOwnsCommand()) throw ownerChanged();
      let pending = pendingByClient.get(client);
      if (!pending) {
        pending = new Map();
        pendingByClient.set(client, pending);
      }
      const requestId = suppliedId ?? pending.get(fingerprint) ?? storedReceipt(storageKey) ??
        (crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
          byte.toString(16).padStart(2, '0')).join(''));
      pending.set(fingerprint, requestId);
      storeReceipt(storageKey, requestId);
      // Some receipts fingerprint the raw body, so preserve field order on replay.
      const orderedBody = JSON.parse(hashKey([{ ...payload, requestId }]))[0];
      preparedCommands.set(context, {
        request: { path, method, body: orderedBody, requestIdInQuery },
        requestId,
        fingerprint,
        pending,
        storageKey,
      });
    },
    mutationFn: async (_input, context) => {
      if (!owner || !stillOwnsCommand()) throw ownerChanged();
      const command = preparedCommands.get(context);
      if (!command) throw ownerChanged();
      const {
        request: { path, method, body, requestIdInQuery },
        requestId, fingerprint, pending, storageKey,
      } = command;
      const clearReceipt = () => {
        if (pending.get(fingerprint) === requestId) pending.delete(fingerprint);
        if (storedReceipt(storageKey) === requestId) storeReceipt(storageKey, null);
      };
      const sendPath = requestIdInQuery ? `${path}?requestId=${encodeURIComponent(requestId)}` : path;
      try {
        const result = await apiSend<Data>(sendPath, method, requestIdInQuery ? undefined : body);
        clearReceipt();
        if (!stillOwnsCommand()) throw ownerChanged();
        return result;
      } catch (error) {
        if (!hasUnknownOutcome(error)) clearReceipt();
        throw error;
      }
    },
    onSuccess: refresh,
    onError: (error) => error.status === 409 ? refresh() : undefined,
  });
}
