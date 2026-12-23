import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import type { BatchSnapshot, PersonalActivityDetails } from '@cc/core';
import { getDb } from '@cc/api-db/client';
import type { Env } from '@cc/api-db/env';
import { personalActivityStmt, personalBatchActivityStmt } from '@cc/api-db/personalActivity';
import { purgeDeletedUsers } from '../src/auth/purgeUsers';
import { seedUser } from './helpers';

const T1 = '2026-12-23T08:00:00.000Z';
const T2 = '2026-12-23T08:05:00.000Z';

describe('personal_activity schema and write helpers', () => {
  it('creates personal_activity with its index', async () => {
    const rows = await env.DB.prepare(
      "SELECT type, name FROM sqlite_master WHERE name IN ('personal_activity', 'personal_activity_user_created_idx', 'personal_activity_batch_uq') ORDER BY name",
    ).all<{ type: string; name: string }>();

    expect(rows.results).toEqual([
      { type: 'table', name: 'personal_activity' },
      { type: 'index', name: 'personal_activity_batch_uq' },
      { type: 'index', name: 'personal_activity_user_created_idx' },
    ]);
  });

  it('personalActivityStmt writes one row', async () => {
    await seedUser('u-pa-1', 'Minh');
    const db = getDb(env);
    const details: PersonalActivityDetails = {
      entry: {
        type: 'expense',
        amount: 55000,
        currency: 'VND',
        note: 'Cà phê',
        date: '2026-12-23',
        time: '08:00',
        walletName: 'Tiền mặt',
        counterpartWalletName: null,
        categoryName: 'Ăn uống',
        tags: ['sáng'],
        assetName: null,
        quantity: null,
      },
    };

    await db.batch([
      personalActivityStmt(db, {
        userId: 'u-pa-1',
        action: 'entry_added',
        origin: 'manual',
        transactionId: 'tx-1',
        details,
        device: 'dev-abc',
        now: T1,
      }),
    ]);

    const row = await env.DB.prepare('SELECT * FROM personal_activity WHERE user_id = ?')
      .bind('u-pa-1')
      .first<{
        id: string;
        user_id: string;
        action: string;
        origin: string;
        transaction_id: string | null;
        batch_ref: string | null;
        details_json: string;
        actor_device: string | null;
        created_at: string;
      }>();

    expect(row).not.toBeNull();
    expect(row!.id).toBeTruthy();
    expect(row!.user_id).toBe('u-pa-1');
    expect(row!.action).toBe('entry_added');
    expect(row!.origin).toBe('manual');
    expect(row!.transaction_id).toBe('tx-1');
    expect(row!.batch_ref).toBeNull();
    expect(row!.actor_device).toBe('dev-abc');
    expect(row!.created_at).toBe(T1);
    expect(JSON.parse(row!.details_json)).toEqual(details);
  });

  it('personalBatchActivityStmt merges a second call with the same batch_ref', async () => {
    await seedUser('u-pa-batch', 'An');
    const db = getDb(env);

    const preview1 = Array.from({ length: 12 }, (_, i) => ({
      transactionId: `tx-a-${i + 1}`,
      note: `A${i + 1}`,
      amount: 1000 * (i + 1),
      currency: 'VND' as const,
    }));
    const preview2 = Array.from({ length: 12 }, (_, i) => ({
      transactionId: `tx-b-${i + 1}`,
      note: `B${i + 1}`,
      amount: 2000 * (i + 1),
      currency: 'VND' as const,
    }));

    const batch1: BatchSnapshot = {
      count: 2,
      totals: [
        { currency: 'VND', amount: 100000 },
        { currency: 'USD', amount: 10 },
      ],
      preview: preview1,
      label: 'december.xlsx',
    };
    const batch2: BatchSnapshot = {
      count: 3,
      totals: [
        { currency: 'VND', amount: 250000 },
        { currency: 'EUR', amount: 5 },
      ],
      preview: preview2,
      label: 'ignored-second-label.xlsx',
    };

    await db.batch([
      personalBatchActivityStmt(db, {
        id: 'pa-batch-1',
        userId: 'u-pa-batch',
        action: 'batch_added',
        origin: 'import',
        batchRef: 'import:imp-1',
        details: { batch: batch1 },
        device: 'dev-1',
        now: T1,
      }),
    ]);

    await db.batch([
      personalBatchActivityStmt(db, {
        id: 'pa-batch-2',
        userId: 'u-pa-batch',
        action: 'batch_added',
        origin: 'import',
        batchRef: 'import:imp-1',
        details: { batch: batch2 },
        device: 'dev-2',
        now: T2,
      }),
    ]);

    const rows = await env.DB.prepare('SELECT * FROM personal_activity WHERE user_id = ?')
      .bind('u-pa-batch')
      .all<{
        id: string;
        action: string;
        origin: string;
        batch_ref: string | null;
        details_json: string;
        created_at: string;
      }>();

    expect(rows.results).toHaveLength(1);
    const row = rows.results[0]!;
    expect(row.id).toBe('pa-batch-1');
    expect(row.created_at).toBe(T1);
    expect(row.batch_ref).toBe('import:imp-1');

    const parsed = JSON.parse(row.details_json) as { batch: BatchSnapshot };
    expect(parsed.batch.count).toBe(5);
    expect(parsed.batch.label).toBe('december.xlsx');
    expect(parsed.batch.totals).toEqual([
      { currency: 'EUR', amount: 5 },
      { currency: 'USD', amount: 10 },
      { currency: 'VND', amount: 350000 },
    ]);
    expect(parsed.batch.preview).toHaveLength(20);
    expect(parsed.batch.preview.slice(0, 12)).toEqual(preview1);
    expect(parsed.batch.preview.slice(12)).toEqual(preview2.slice(0, 8));
  });

  it('account purge removes personal_activity rows', async () => {
    await seedUser('u-pa-due', 'Due User');
    await seedUser('u-pa-keep', 'Keep User');
    await env.DB.prepare("UPDATE users SET delete_after = '2026-01-01T00:00:00.000Z' WHERE id = 'u-pa-due'").run();

    const db = getDb(env);
    await db.batch([
      personalActivityStmt(db, {
        userId: 'u-pa-due',
        action: 'entry_added',
        origin: 'manual',
        transactionId: 'tx-due',
        details: {},
        device: null,
        now: T1,
      }),
      personalActivityStmt(db, {
        userId: 'u-pa-keep',
        action: 'entry_added',
        origin: 'manual',
        transactionId: 'tx-keep',
        details: {},
        device: null,
        now: T1,
      }),
    ]);

    await purgeDeletedUsers(env as unknown as Env, new Date('2026-06-01T00:00:00.000Z'));

    const dueCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM personal_activity WHERE user_id = 'u-pa-due'").first<{ n: number }>();
    const keepCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM personal_activity WHERE user_id = 'u-pa-keep'").first<{ n: number }>();
    expect(dueCount?.n).toBe(0);
    expect(keepCount?.n).toBe(1);
  });
});
