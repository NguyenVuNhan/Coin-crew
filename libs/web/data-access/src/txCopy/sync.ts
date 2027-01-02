import type { SyncCursor, SyncResponse } from '@cc/core';
import { TX_COPY_FORMAT, type TxCopyStore } from './store';

/**
 * Fetches a single sync page from `GET /api/me/personal/sync`.
 */
export type FetchSync = (params: {
  epoch?: string;
  since?: number;
  ledgerVersion?: number;
  cursor?: SyncCursor;
}) => Promise<SyncResponse>;

export interface TxCopySyncDetail {
  status: 'current' | 'updated' | 'reset';
  prevVersion: number | null;
  nextVersion: number;
  entryIds: string[];
  removedIds: string[];
  ledgerChanged: boolean;
}

/**
 * Brings the browser's IndexedDB transaction copy up to date from the server sync endpoint,
 * returning delta details so callers can avoid duplicate financial invalidations when the
 * delta only echoes a local save that already triggered invalidation.
 */
export async function syncTxCopyWithDetails(
  store: TxCopyStore,
  fetchSync: FetchSync,
): Promise<TxCopySyncDetail> {
  const snapshot = await store.load();
  const state = snapshot?.state ?? null;

  const upToDate = state?.format === TX_COPY_FORMAT;
  // Format 2 only lacks the deposit marks, so until the server has them it asks for changes as usual.
  const hasValidCopy = Boolean(state?.ready && (upToDate || state.format === 2));
  const prevVersion = hasValidCopy ? state!.version : null;
  const firstParams = hasValidCopy
    ? { epoch: state!.epoch, since: state!.version, ledgerVersion: state!.ledgerVersion }
    : {};

  let first = await fetchSync(firstParams);
  // The server marks deposits now: a copy from before that needs them on its unchanged entries too.
  if (!upToDate && first.depositMarks && first.status !== 'reset') first = await fetchSync({});
  if (first.status === 'current') {
    return {
      status: 'current',
      prevVersion,
      nextVersion: first.version,
      entryIds: [],
      removedIds: [],
      ledgerChanged: false,
    };
  }

  const entryIds = first.entries.map((e) => e.id);
  const removedIds = [...first.removedIds];
  const laterPages: SyncResponse['entries'][] = [];
  const followUpSince = first.status === 'reset' ? undefined : firstParams.since;
  let marked = first.depositMarks === true && (first.status === 'reset' || upToDate);
  let last = first;
  while (last.cursor !== null) {
    const next = await fetchSync({
      epoch: first.epoch,
      since: followUpSince,
      ledgerVersion: firstParams.ledgerVersion,
      cursor: last.cursor,
    });
    for (const e of next.entries) entryIds.push(e.id);
    laterPages.push(next.entries);
    marked &&= next.depositMarks === true;
    last = next;
  }

  // Written only once every page is here, so a download that stops halfway keeps the copy it would replace.
  if (first.status === 'reset') await store.wipe();
  await store.apply({ entries: first.entries, removedIds: first.removedIds, ledger: first.ledger?.rows });
  for (const entries of laterPages) await store.apply({ entries, removedIds: [] });

  await store.saveState({
    format: marked ? TX_COPY_FORMAT : 2,
    epoch: first.epoch,
    version: first.version,
    ledgerVersion: first.ledger ? first.ledger.version : (state?.ledgerVersion ?? 0),
    ready: true,
  });

  return {
    status: first.status === 'reset' ? 'reset' : 'updated',
    prevVersion,
    nextVersion: first.version,
    entryIds,
    removedIds,
    ledgerChanged: first.ledger !== null,
  };
}

/**
 * Brings the browser's IndexedDB transaction copy up to date from the server sync endpoint,
 * following paginated responses and handling `current`, `delta`, and `reset` states.
 */
export async function syncTxCopy(
  store: TxCopyStore,
  fetchSync: FetchSync,
): Promise<'current' | 'updated' | 'reset'> {
  const detail = await syncTxCopyWithDetails(store, fetchSync);
  return detail.status;
}
