import { useRef, useState } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type {
  ImportAnswers,
  ImportAssignInput,
  ImportAssignResult,
  ImportCheckInput,
  ImportCheckResult,
  ImportCreateInput,
  ImportDetailView,
  ImportListResponse,
  ImportMappingResponse,
  ImportRowsResult,
  ImportUndoResult,
  ImportView,
} from '@cc/core-capture';
import type { ImportRow } from '@cc/core';
import { apiFetch, apiSend, type ApiClientError } from '@cc/web-data-access/client';
import { PERSONAL_INBOX_KEY, PERSONAL_PLANNED_KEY } from '@cc/web-data-access/inbox';
import { WALLETS_KEY } from '@cc/web-data-access/personal';
import {
  PERSONAL_ASSETS_KEY,
  PERSONAL_BUDGETS_KEY,
  PERSONAL_CATEGORIES_KEY,
  PERSONAL_HOLDINGS_KEY,
  PERSONAL_LIST_KEY,
  PERSONAL_REPORT_KEY,
  PERSONAL_SUMMARY_KEY,
} from '@cc/web-data-access/personalMoney';
import { requestTxCopySync } from '@cc/web-data-access/txCopy/hooks';

export const PERSONAL_IMPORTS_KEY = ['me', 'personal', 'imports'] as const;
export const PERSONAL_IMPORT_KEY = (id: string) => ['me', 'personal', 'imports', id] as const;
export const PERSONAL_IMPORT_MAPPING_KEY = (fingerprint: string) =>
  ['me', 'personal', 'imports', 'mapping', fingerprint] as const;

const CHECK_PART_SIZE = 200;
const SEND_PART_SIZE = 50;
const MAX_UNDO_BATCHES = 200;

export interface SendImportRowsInput {
  importId: string;
  rows: ImportRow[];
  answers?: ImportAnswers;
}

export interface AssignImportNameInput extends ImportAssignInput {
  importId: string;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return [[]];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function mergeCheckResults(parts: ImportCheckResult[]): ImportCheckResult {
  if (parts.length === 1) return parts[0]!;

  const wallets = new Map<string, ImportCheckResult['unknown']['wallets'][number]>();
  const transferNoDest = new Map<
    string,
    ImportCheckResult['unknown']['transferNoDestination'][number]
  >();
  const categories = new Map<string, ImportCheckResult['unknown']['categories'][number]>();
  const assets = new Map<string, ImportCheckResult['unknown']['assets'][number]>();

  let noWalletCount = 0;
  const rows: ImportCheckResult['rows'] = [];

  for (const part of parts) {
    rows.push(...part.rows);
    noWalletCount += part.unknown.noWalletCount;

    for (const w of part.unknown.wallets) {
      const prev = wallets.get(w.nameKey);
      if (prev) {
        prev.count += w.count;
        prev.suggestedWalletId ??= w.suggestedWalletId;
      } else {
        wallets.set(w.nameKey, { ...w });
      }
    }

    for (const t of part.unknown.transferNoDestination) {
      const prev = transferNoDest.get(t.fromNameKey);
      if (prev) {
        prev.count += t.count;
        prev.suggestedWalletId ??= t.suggestedWalletId;
      } else {
        transferNoDest.set(t.fromNameKey, { ...t });
      }
    }

    for (const c of part.unknown.categories) {
      const key = `${c.type}\n${c.nameKey}`;
      const prev = categories.get(key);
      if (prev) {
        prev.count += c.count;
        prev.suggestedCategoryId ??= c.suggestedCategoryId;
      } else {
        categories.set(key, { ...c });
      }
    }

    for (const a of part.unknown.assets) {
      const key = a.name.toLowerCase();
      const prev = assets.get(key);
      if (prev) {
        prev.count += a.count;
        prev.suggestedAssetId ??= a.suggestedAssetId;
      } else {
        assets.set(key, { ...a });
      }
    }
  }

  return {
    rows,
    unknown: {
      wallets: Array.from(wallets.values()),
      noWalletCount,
      transferNoDestination: Array.from(transferNoDest.values()),
      categories: Array.from(categories.values()),
      assets: Array.from(assets.values()),
    },
    allowance: parts[parts.length - 1]!.allowance,
  };
}

async function invalidateAfterImportChange(
  queryClient: QueryClient,
  importId?: string,
): Promise<void> {
  const tasks: Promise<unknown>[] = [
    queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_IMPORTS_KEY }),
    queryClient.invalidateQueries({ queryKey: PERSONAL_PLANNED_KEY }),
  ];
  if (importId) {
    tasks.push(queryClient.invalidateQueries({ queryKey: PERSONAL_IMPORT_KEY(importId) }));
  }
  await Promise.all(tasks);
}

export function useImportMapping(
  fingerprint: string | null | undefined,
  opts?: { enabled?: boolean },
): UseQueryResult<ImportMappingResponse, ApiClientError> {
  return useQuery<ImportMappingResponse, ApiClientError>({
    queryKey: PERSONAL_IMPORT_MAPPING_KEY(fingerprint ?? ''),
    queryFn: () =>
      apiFetch<ImportMappingResponse>(
        `/api/me/personal/imports/mapping/${encodeURIComponent(fingerprint!)}`,
      ),
    enabled: Boolean(fingerprint) && (opts?.enabled ?? true),
  });
}

export function useImportCheck(): UseMutationResult<
  ImportCheckResult,
  ApiClientError,
  ImportCheckInput
> & { progress: { checked: number; total: number } } {
  const [progress, setProgress] = useState<{ checked: number; total: number }>({
    checked: 0,
    total: 0,
  });
  const completedPartsRef = useRef<Map<number, { sig: string; result: ImportCheckResult }>>(
    new Map(),
  );

  const mutation = useMutation<ImportCheckResult, ApiClientError, ImportCheckInput>({
    mutationFn: async (input) => {
      const total = input.rows.length;
      const chunks = chunkArray(input.rows, CHECK_PART_SIZE);
      const parts: ImportCheckResult[] = [];
      let checked = 0;

      // Count already-completed matching parts upfront so progress starts accurately on retry
      const chunkSigs = chunks.map((rows) =>
        JSON.stringify({
          provider: input.provider,
          headerFingerprint: input.headerFingerprint,
          rows,
        }),
      );
      for (let i = 0; i < chunks.length; i++) {
        const cached = completedPartsRef.current.get(i);
        if (cached && cached.sig === chunkSigs[i]) {
          checked += chunks[i]!.length;
        }
      }
      setProgress({ checked, total });

      for (let i = 0; i < chunks.length; i++) {
        const rows = chunks[i]!;
        const sig = chunkSigs[i]!;
        const cached = completedPartsRef.current.get(i);
        if (cached && cached.sig === sig) {
          parts.push(cached.result);
          continue;
        }
        const res = await apiSend<ImportCheckResult>('/api/me/personal/imports/check', 'POST', {
          provider: input.provider,
          headerFingerprint: input.headerFingerprint,
          rows,
        });
        completedPartsRef.current.set(i, { sig, result: res });
        parts.push(res);
        checked += rows.length;
        setProgress({ checked: Math.min(total, checked), total });
      }

      completedPartsRef.current.clear();
      return mergeCheckResults(parts);
    },
  });

  return { ...mutation, progress };
}

export function useCreateImport(): UseMutationResult<
  ImportView,
  ApiClientError,
  ImportCreateInput
> {
  const queryClient = useQueryClient();
  return useMutation<ImportView, ApiClientError, ImportCreateInput>({
    mutationFn: (input) => apiSend<ImportView>('/api/me/personal/imports', 'POST', input),
    onSuccess: async (data) => {
      await invalidateAfterImportChange(queryClient, data.id);
    },
  });
}

export function useSendImportRows(): UseMutationResult<
  ImportRowsResult,
  ApiClientError,
  SendImportRowsInput
> & { progress: { sent: number; total: number } } {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ sent: number; total: number }>({
    sent: 0,
    total: 0,
  });

  const mutation = useMutation<ImportRowsResult, ApiClientError, SendImportRowsInput>({
    mutationFn: async (input) => {
      const total = input.rows.length;
      setProgress({ sent: 0, total });

      const chunks = chunkArray(input.rows, SEND_PART_SIZE);
      let totalSent = 0;
      let totalSkipped = 0;
      let lastImport: ImportView | undefined;

      for (let i = 0; i < chunks.length; i++) {
        const isFirst = i === 0;
        const isLast = i === chunks.length - 1;
        const res = await apiSend<ImportRowsResult>(
          `/api/me/personal/imports/${encodeURIComponent(input.importId)}/rows`,
          'POST',
          {
            rows: chunks[i],
            ...(isFirst && input.answers ? { answers: input.answers } : {}),
            last: isLast,
          },
        );
        totalSent += res.sent;
        totalSkipped += res.skippedSeen;
        lastImport = res.import;
        setProgress({
          sent: Math.min(total, (i + 1) * SEND_PART_SIZE),
          total,
        });
      }

      return {
        sent: totalSent,
        skippedSeen: totalSkipped,
        import: lastImport!,
      };
    },
    onSuccess: async (_data, variables) => {
      await Promise.all([
        invalidateAfterImportChange(queryClient, variables.importId),
        queryClient.invalidateQueries({ queryKey: PERSONAL_ASSETS_KEY }),
        queryClient.invalidateQueries({ queryKey: WALLETS_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_CATEGORIES_KEY }),
      ]);
    },
  });

  return { ...mutation, progress };
}

export function useAssignImportName(): UseMutationResult<
  ImportAssignResult,
  ApiClientError,
  AssignImportNameInput
> {
  const queryClient = useQueryClient();
  return useMutation<ImportAssignResult, ApiClientError, AssignImportNameInput>({
    mutationFn: ({ importId, ...body }) =>
      apiSend<ImportAssignResult>(
        `/api/me/personal/imports/${encodeURIComponent(importId)}/assign`,
        'POST',
        body,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: PERSONAL_INBOX_KEY });
    },
  });
}

export function useImports(opts?: {
  enabled?: boolean;
}): UseQueryResult<ImportListResponse, ApiClientError> {
  return useQuery<ImportListResponse, ApiClientError>({
    queryKey: PERSONAL_IMPORTS_KEY,
    queryFn: () => apiFetch<ImportListResponse>('/api/me/personal/imports'),
    enabled: opts?.enabled ?? true,
  });
}

export function useImport(
  id: string | null | undefined,
  opts?: { enabled?: boolean },
): UseQueryResult<ImportDetailView, ApiClientError> {
  return useQuery<ImportDetailView, ApiClientError>({
    queryKey: PERSONAL_IMPORT_KEY(id ?? ''),
    queryFn: () =>
      apiFetch<ImportDetailView>(`/api/me/personal/imports/${encodeURIComponent(id!)}`),
    enabled: Boolean(id) && (opts?.enabled ?? true),
  });
}

export function useUndoImport(): UseMutationResult<ImportUndoResult, ApiClientError, string> & {
  progress: { removed: number };
} {
  const queryClient = useQueryClient();
  const [progress, setProgress] = useState<{ removed: number }>({ removed: 0 });

  const mutation = useMutation<ImportUndoResult, ApiClientError, string>({
    mutationFn: async (id) => {
      let totalRemoved = 0;
      let lastResult: ImportUndoResult | undefined;
      setProgress({ removed: 0 });

      for (let i = 0; i < MAX_UNDO_BATCHES; i++) {
        const res = await apiSend<ImportUndoResult>(
          `/api/me/personal/imports/${encodeURIComponent(id)}/undo`,
          'POST',
          {},
        );
        totalRemoved += res.removed;
        lastResult = res;
        setProgress({ removed: totalRemoved });
        if (res.done) break;
      }

      return {
        done: lastResult!.done,
        removed: totalRemoved,
        import: lastResult!.import,
      };
    },
    onSuccess: async (_data, id) => {
      await Promise.all([
        invalidateAfterImportChange(queryClient, id),
        queryClient.invalidateQueries({ queryKey: WALLETS_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_SUMMARY_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_LIST_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_HOLDINGS_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_REPORT_KEY }),
        queryClient.invalidateQueries({ queryKey: PERSONAL_BUDGETS_KEY }),
        requestTxCopySync(),
      ]);
    },
  });

  return { ...mutation, progress };
}
