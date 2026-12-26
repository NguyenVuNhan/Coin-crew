import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import { commitPersonalWrite } from '@cc/api-db/personalSync';
import { personalSyncState, personalWriteReceipts } from '@cc/api-db/schema';
import { ApiError, isDbError } from '@cc/api-util/errors';

type WriteItem = BatchItem<'sqlite'>;
const versionGuardError = 'NOT NULL constraint failed: personal_sync_state.version';

export function writeConflict(message = 'Your data changed. Refresh and try again.'): ApiError {
  return new ApiError('CONFLICT', 409, message);
}

export async function commitGuardedWrite(
  db: Db, userId: string, build: (v: SQL) => WriteItem[],
): Promise<void> {
  try {
    await commitPersonalWrite(db, userId, build);
  } catch (err) {
    if (
      isDbError(err, versionGuardError) ||
      isDbError(err, 'NOT NULL constraint failed: personal_sync_deletions.version') ||
      isDbError(err, 'NOT NULL constraint failed: personal_transactions.sync_version')
    ) {
      throw writeConflict();
    }
    throw err;
  }
}

export async function personalWriteVersion(db: Db, userId: string): Promise<number> {
  const row = await db.select({ version: personalSyncState.version }).from(personalSyncState)
    .where(eq(personalSyncState.userId, userId)).get();
  return row?.version ?? 0;
}

/** commitPersonalWrite has already incremented the version when this guard runs. */
export function requireWriteVersion(db: Db, userId: string, version: number): WriteItem {
  return db.update(personalSyncState).set({ version: sql`NULL` }).where(and(
    eq(personalSyncState.userId, userId),
    sql`version <> ${version + 1}`,
  ));
}

export async function commitWithWriteReceipt<T>(
  db: Db, userId: string, requestId: string, fingerprint: string, now: string,
  prepare: () => Promise<{ items: WriteItem[]; result: T }>,
): Promise<T> {
  const receipt = async (): Promise<T | undefined> => {
    const row = await db.select().from(personalWriteReceipts).where(and(
      eq(personalWriteReceipts.userId, userId), eq(personalWriteReceipts.requestId, requestId),
    )).get();
    if (!row) return undefined;
    if (row.fingerprint !== fingerprint) throw writeConflict('Request ID was already used for a different write.');
    return JSON.parse(row.resultJson) as T;
  };
  const prior = await receipt();
  if (prior !== undefined) return prior;
  try {
    const { items, result } = await prepare();
    await commitGuardedWrite(db, userId, () => [
      db.insert(personalWriteReceipts).values({ userId, requestId, fingerprint, resultJson: JSON.stringify(result), createdAt: now }),
      ...items,
    ]);
    return result;
  } catch (err) {
    const replayed = await receipt();
    if (replayed !== undefined) return replayed;
    throw err;
  }
}
