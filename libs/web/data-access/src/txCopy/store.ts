import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { SyncEntryRow, SyncLedgerRow } from '@cc/core';

// Older copies need a full download to pick up reportAmount and deposit marks on unchanged entries.
export const TX_COPY_FORMAT = 3;

export interface TxCopyState {
  format: number;
  epoch: string;
  version: number;
  ledgerVersion: number;
  ready: boolean;
}

export interface TxCopySnapshot {
  state: TxCopyState;
  entries: SyncEntryRow[];
  ledger: SyncLedgerRow[];
}

export interface TxCopyStore {
  load(): Promise<TxCopySnapshot | null>;
  apply(change: { entries: SyncEntryRow[]; removedIds: string[]; ledger?: SyncLedgerRow[] }): Promise<void>;
  saveState(state: TxCopyState): Promise<void>;
  wipe(): Promise<void>;
}

interface TxCopySchema extends DBSchema {
  entries: {
    key: string;
    value: SyncEntryRow;
  };
  ledger: {
    key: string;
    value: SyncLedgerRow;
  };
  meta: {
    key: string;
    value: TxCopyState;
  };
}

const DB_VERSION = 1;
const IDB_OPEN_TIMEOUT_MS = 1500;
const IDB_DELETE_BLOCKED_TIMEOUT_MS = 250;
const IDB_DELETE_TIMEOUT_MS = 1500;

/** Open connections by user id, so `deleteTxCopy` can close them first (an open connection blocks deletion). */
const openConnections = new Map<string, IDBPDatabase<TxCopySchema>>();
/** Bumped on every `deleteTxCopy`, so an in-flight `openDB` closes itself instead of blocking deletion. */
const openingGeneration = new Map<string, number>();
const STATE_KEY = 'state';

function dbName(userId: string): string {
  return `cc-tx-copy-${userId}`;
}

function createStore(db: IDBPDatabase<TxCopySchema>): TxCopyStore {
  async function wipe(): Promise<void> {
    const tx = db.transaction(['entries', 'ledger', 'meta'], 'readwrite');
    await Promise.all([
      tx.objectStore('entries').clear(),
      tx.objectStore('ledger').clear(),
      tx.objectStore('meta').clear(),
      tx.done,
    ]);
  }

  return {
    async load(): Promise<TxCopySnapshot | null> {
      const state = await db.get('meta', STATE_KEY);
      if (!state) return null;
      // Both older formats still work offline. Sync fetches a full copy on reconnect.
      if (state.format !== 1 && state.format !== 2 && state.format !== TX_COPY_FORMAT) {
        await wipe();
        return null;
      }

      const tx = db.transaction(['entries', 'ledger'], 'readonly');
      const [entries, ledger] = await Promise.all([
        tx.objectStore('entries').getAll(),
        tx.objectStore('ledger').getAll(),
        tx.done,
      ]);
      return { state, entries, ledger };
    },

    async apply(change): Promise<void> {
      const tx = db.transaction(['entries', 'ledger'], 'readwrite');
      const entryStore = tx.objectStore('entries');
      const ops: Promise<unknown>[] = [];

      for (const entry of change.entries) {
        ops.push(entryStore.put(entry));
      }
      for (const id of change.removedIds) {
        ops.push(entryStore.delete(id));
      }
      if (change.ledger !== undefined) {
        const ledgerStore = tx.objectStore('ledger');
        ops.push(ledgerStore.clear());
        for (const row of change.ledger) {
          ops.push(ledgerStore.put(row));
        }
      }
      ops.push(tx.done);
      await Promise.all(ops);
    },

    async saveState(state: TxCopyState): Promise<void> {
      await db.put('meta', state, STATE_KEY);
    },

    wipe,
  };
}

/**
 * Opens the browser's IndexedDB copy of `/transactions` for `userId`.
 * Returns `null` (never throws) when IndexedDB is unavailable or opening fails.
 */
export async function openTxCopyStore(
  userId: string,
  opts?: { onClose?: () => void },
): Promise<TxCopyStore | null> {
  if (typeof globalThis.indexedDB === 'undefined' || globalThis.indexedDB === null) {
    return null;
  }

  const gen = openingGeneration.get(userId) ?? 0;
  let openedDb: IDBPDatabase<TxCopySchema> | null = null;
  let timedOut = false;

  const releaseConnection = (db: IDBPDatabase<TxCopySchema> | IDBDatabase | null) => {
    if (openedDb && openConnections.get(userId) === openedDb) {
      openConnections.delete(userId);
    }
    try {
      db?.close();
    } catch {
      // Closing an already-closing connection is a no-op.
    }
    opts?.onClose?.();
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const openPromise = openDB<TxCopySchema>(dbName(userId), DB_VERSION, {
      upgrade(upgradeDb) {
        if (!upgradeDb.objectStoreNames.contains('entries')) {
          upgradeDb.createObjectStore('entries', { keyPath: 'id' });
        }
        if (!upgradeDb.objectStoreNames.contains('ledger')) {
          upgradeDb.createObjectStore('ledger', { keyPath: 'id' });
        }
        if (!upgradeDb.objectStoreNames.contains('meta')) {
          upgradeDb.createObjectStore('meta');
        }
      },
      blocking(_currentVersion, _blockedVersion, event) {
        // Another tab is deleting or upgrading this database: close immediately so it never hangs.
        releaseConnection(openedDb ?? (event.target as IDBDatabase | null));
      },
      terminated() {
        releaseConnection(null);
      },
    });

    const db = await Promise.race([
      openPromise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve(null);
        }, IDB_OPEN_TIMEOUT_MS);
      }),
    ]);

    if (timer !== undefined) clearTimeout(timer);

    if (!db) {
      void openPromise.then((lateDb) => lateDb.close()).catch(() => {});
      return null;
    }

    if (timedOut || (openingGeneration.get(userId) ?? 0) !== gen) {
      db.close();
      return null;
    }

    openedDb = db;
    openConnections.get(userId)?.close();
    openConnections.set(userId, db);
    return createStore(db);
  } catch {
    if (timer !== undefined) clearTimeout(timer);
    return null;
  }
}

/**
 * Deletes the IndexedDB copy of `/transactions` for `userId`.
 * Best-effort: never throws, including when IndexedDB is unavailable.
 */
export async function deleteTxCopy(userId: string): Promise<void> {
  if (typeof globalThis.indexedDB === 'undefined' || globalThis.indexedDB === null) {
    return;
  }

  openingGeneration.set(userId, (openingGeneration.get(userId) ?? 0) + 1);
  let hardTimer: ReturnType<typeof setTimeout> | undefined;
  let blockedTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    openConnections.get(userId)?.close();
    openConnections.delete(userId);
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (hardTimer !== undefined) clearTimeout(hardTimer);
        if (blockedTimer !== undefined) clearTimeout(blockedTimer);
        resolve();
      };
      hardTimer = setTimeout(done, IDB_DELETE_TIMEOUT_MS);
      void deleteDB(dbName(userId), {
        blocked() {
          if (blockedTimer === undefined) {
            blockedTimer = setTimeout(done, IDB_DELETE_BLOCKED_TIMEOUT_MS);
          }
        },
      }).then(done, done);
    });
  } catch {
    if (hardTimer !== undefined) clearTimeout(hardTimer);
    if (blockedTimer !== undefined) clearTimeout(blockedTimer);
    // Best-effort: storage cleanup must never throw.
  }
}
