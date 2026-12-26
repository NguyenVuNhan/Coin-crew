import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';
import { describe, expect, it } from 'vitest';
import { deleteTxCopy, openTxCopyStore } from '../txCopy/store';
import { deleteGroupCopy, openGroupCopyStore } from '../txCopy/groupCopy';

let seq = 0;
const nextUser = () => `blocking-user-${Date.now()}-${++seq}`;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`Timed out after ${ms}ms: ${label}`)), ms),
    ),
  ]);
}

describe('txCopy & groupCopy cross-tab IndexedDB blocking', () => {
  it('openTxCopyStore closes on versionchange so another tab deleteDB does not hang', async () => {
    const userId = nextUser();
    let closed = false;
    const store = await openTxCopyStore(userId, {
      onClose: () => {
        closed = true;
      },
    });
    expect(store).not.toBeNull();

    // Simulates another tab deleting the user's txCopy DB when Spending book is disabled.
    await withTimeout(deleteDB(`cc-tx-copy-${userId}`), 500, 'deleteDB cc-tx-copy');
    expect(closed).toBe(true);
  });

  it('openGroupCopyStore closes on versionchange so another tab deleteDB does not hang', async () => {
    const userId = nextUser();
    let closed = false;
    const store = await openGroupCopyStore(userId, {
      onClose: () => {
        closed = true;
      },
    });
    expect(store).not.toBeNull();

    await withTimeout(deleteDB(`cc-group-copy-${userId}`), 500, 'deleteDB cc-group-copy');
    expect(closed).toBe(true);
  });

  it('deleteTxCopy settles even if an uncooperative connection blocks deletion', async () => {
    const userId = nextUser();
    const stubborn = await openDB(`cc-tx-copy-${userId}`, 1, {
      upgrade(db) {
        db.createObjectStore('entries', { keyPath: 'id' });
        db.createObjectStore('ledger', { keyPath: 'id' });
        db.createObjectStore('meta');
      },
    });

    try {
      await withTimeout(deleteTxCopy(userId), 1000, 'deleteTxCopy while blocked');
    } finally {
      stubborn.close();
    }
  });

  it('deleteGroupCopy settles even if an uncooperative connection blocks deletion', async () => {
    const userId = nextUser();
    const stubborn = await openDB(`cc-group-copy-${userId}`, 1, {
      upgrade(db) {
        db.createObjectStore('rows', { keyPath: 'id' });
        db.createObjectStore('meta');
      },
    });

    try {
      await withTimeout(deleteGroupCopy(userId), 1000, 'deleteGroupCopy while blocked');
    } finally {
      stubborn.close();
    }
  });
});
