import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@cc/api-db/client';
import {
  commitGuardedWrite, commitWithWriteReceipt, personalWriteVersion, requireWriteVersion,
} from '../src/personal/writeGuards';
import { seedUser } from './helpers';

describe('personal write guards', () => {
  const db = getDb(env);
  const userId = crypto.randomUUID();
  const requestId = crypto.randomUUID();
  const now = new Date().toISOString();

  beforeEach(() => seedUser(userId, 'Test'));

  it('a write after the version was read rolls everything back with 409', async () => {
    const version = await personalWriteVersion(db, userId);
    await commitGuardedWrite(db, userId, () => []);
    const write = (expected: number) => commitWithWriteReceipt(db, userId, requestId, 'same', now, async () => ({
      items: [requireWriteVersion(db, userId, expected)],
      result: { expected },
    }));

    await expect(write(version)).rejects.toMatchObject({
      code: 'CONFLICT', status: 409, message: 'Your data changed. Refresh and try again.',
    });
    expect(await personalWriteVersion(db, userId)).toBe(version + 1);
    await expect(write(version + 1)).resolves.toEqual({ expected: version + 1 });
  });

  it('the same request ID returns the saved result once', async () => {
    const prepare = vi.fn(async () => ({ items: [], result: { saved: true } }));
    const write = () => commitWithWriteReceipt(db, userId, requestId, 'same', now, prepare);
    const result = await write();
    const version = await personalWriteVersion(db, userId);
    await expect(write()).resolves.toEqual(result);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(await personalWriteVersion(db, userId)).toBe(version);
  });

  it('the same request ID with other data is refused with 409', async () => {
    const prepare = vi.fn(async () => ({ items: [], result: true }));
    await commitWithWriteReceipt(db, userId, requestId, 'first', now, prepare);
    await expect(commitWithWriteReceipt(db, userId, requestId, 'other', now, prepare))
      .rejects.toMatchObject({ code: 'CONFLICT', status: 409 });
    expect(prepare).toHaveBeenCalledTimes(1);
  });
});
