import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  CategoriesResponse,
  EntriesResponse,
  ListResponse,
  SyncResponse,
  WalletDetailResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

const getCategories = (sid: string) => call('/api/me/personal/categories', as(sid));
const getList = (sid: string, query: string) =>
  call(`/api/me/personal/transactions${query}`, as(sid));
const getSync = (sid: string, query = '') =>
  call(`/api/me/personal/sync${query}`, as(sid));
const createEntry = (sid: string, body: unknown) =>
  postJson('/api/me/personal/transactions', sid, body);
const patchEntry = (id: string, sid: string, body: unknown) =>
  postJson(`/api/me/personal/transactions/${encodeURIComponent(id)}`, sid, body, 'PATCH');

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

async function setupUser(userId: string) {
  const sid = await memberSid(userId, userId);
  await switchOn(userId);
  await seedLegacyStarters(userId);
  const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
  const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;
  return { sid, food };
}

describe('personal entries — foreign currency (fx) read path', () => {
  it('list and sync return fx for a foreign entry and no fx key for a plain one', async () => {
    const { sid, food } = await setupUser('u-fx-read-1');
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví chính', startAmount: 1_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;

    const fx = {
      currency: 'CNY' as const,
      amount: 12000,
      rate: 3600,
      rateMode: 'rate' as const,
      rateSource: 'manual' as const,
    };

    const fxRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 432000,
      categoryId: food.id,
      date: '2026-11-16',
      fx,
    });
    expect(fxRes.status).toBe(201);
    const fxEntry = (await json<EntriesResponse>(fxRes)).entries[0]!;

    const plainRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 50000,
      categoryId: food.id,
      date: '2026-11-16',
    });
    expect(plainRes.status).toBe(201);
    const plainEntry = (await json<EntriesResponse>(plainRes)).entries[0]!;

    const listRes = await getList(sid, '?month=2026-11');
    expect(listRes.status).toBe(200);
    const listBody = await json<ListResponse>(listRes);
    const listEntries = listBody.rows
      .filter((r) => r.kind === 'entry')
      .map((r) => r.entry);

    const listFx = listEntries.find((e) => e.id === fxEntry.id);
    const listPlain = listEntries.find((e) => e.id === plainEntry.id);
    expect(listFx?.fx).toEqual(fx);
    expect(listPlain).toBeDefined();
    expect('fx' in listPlain!).toBe(false);

    const syncRes = await getSync(sid);
    expect(syncRes.status).toBe(200);
    const syncBody = await json<SyncResponse>(syncRes);

    const syncFx = syncBody.entries.find((e) => e.id === fxEntry.id);
    const syncPlain = syncBody.entries.find((e) => e.id === plainEntry.id);
    expect(syncFx?.fx).toEqual(fx);
    expect(syncPlain).toBeDefined();
    expect('fx' in syncPlain!).toBe(false);
  });

  it('after PATCH removing fx, the next sync page (since cursor) and list return the row without fx', async () => {
    const { sid, food } = await setupUser('u-fx-read-2');
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví chính', startAmount: 1_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;

    const fx = {
      currency: 'CNY' as const,
      amount: 12000,
      rate: 3600,
      rateMode: 'rate' as const,
      rateSource: 'manual' as const,
    };

    const createRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 432000,
      categoryId: food.id,
      date: '2026-11-16',
      fx,
    });
    expect(createRes.status).toBe(201);
    const created = (await json<EntriesResponse>(createRes)).entries[0]!;

    const sync1 = await json<SyncResponse>(await getSync(sid));
    expect(sync1.entries.find((e) => e.id === created.id)?.fx).toEqual(fx);

    const patchRes = await patchEntry(created.id, sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 432000,
      categoryId: food.id,
      date: '2026-11-16',
    });
    expect(patchRes.status).toBe(200);

    const sync2Res = await getSync(
      sid,
      `?since=${sync1.version}&epoch=${encodeURIComponent(sync1.epoch)}`,
    );
    expect(sync2Res.status).toBe(200);
    const sync2 = await json<SyncResponse>(sync2Res);
    expect(sync2.status).toBe('delta');
    const updatedSyncRow = sync2.entries.find((e) => e.id === created.id);
    expect(updatedSyncRow).toBeDefined();
    expect('fx' in updatedSyncRow!).toBe(false);

    const listBody = await json<ListResponse>(await getList(sid, '?month=2026-11'));
    const updatedListRow = listBody.rows
      .filter((r) => r.kind === 'entry')
      .map((r) => r.entry)
      .find((e) => e.id === created.id);
    expect(updatedListRow).toBeDefined();
    expect('fx' in updatedListRow!).toBe(false);
  });

  it('600 entries (> chunk) all get their fx across list and paged sync', async () => {
    const userId = 'u-fx-read-600';
    const sid = await memberSid(userId, userId);
    await switchOn(userId);

    const walletId = 'w-fx-read-600';
    const now = '2026-11-19T00:00:00.000Z';
    await env.DB.prepare(
      "INSERT INTO personal_wallets (id, user_id, name, currency, start_amount, start_date, is_default, created_at, updated_at) VALUES (?, ?, 'Cash', 'VND', 0, '2026-01-01', 1, ?, ?)",
    )
      .bind(walletId, userId, now, now)
      .run();

    const total = 600;
    const batchSize = 50;
    for (let i = 0; i < total; i += batchSize) {
      const stmts = [];
      const end = Math.min(i + batchSize, total);
      for (let j = i; j < end; j++) {
        const id = `tx-fx-${String(j + 1).padStart(4, '0')}`;
        stmts.push(
          env.DB.prepare(
            "INSERT INTO personal_transactions (id, user_id, wallet_id, type, amount, date, created_at, updated_at, sync_version) VALUES (?, ?, ?, 'expense', 360000, '2026-11-19', ?, ?, 0)",
          ).bind(id, userId, walletId, now, now),
          env.DB.prepare(
            "INSERT INTO personal_transaction_fx (transaction_id, user_id, currency, amount, rate, rate_mode, rate_source, created_at) VALUES (?, ?, 'CNY', ?, 3600, 'rate', 'manual', ?)",
          ).bind(id, userId, 10000 + j, now),
        );
      }
      await env.DB.batch(stmts);
    }

    // List endpoint returns all 600 entries for the month
    const listRes = await getList(sid, '?month=2026-11');
    expect(listRes.status).toBe(200);
    const listBody = await json<ListResponse>(listRes);
    const listEntries = listBody.rows
      .filter((r) => r.kind === 'entry')
      .map((r) => r.entry);
    expect(listEntries).toHaveLength(600);
    for (const e of listEntries) {
      expect(e.fx).toBeDefined();
      expect(e.fx?.currency).toBe('CNY');
      expect(e.fx?.rate).toBe(3600);
    }

    // Sync endpoint pages 500 + 100
    const p1 = await json<SyncResponse>(await getSync(sid));
    expect(p1.entries).toHaveLength(500);
    expect(p1.cursor).not.toBeNull();
    expect(p1.entries.every((e) => e.fx !== undefined && e.fx.currency === 'CNY')).toBe(true);

    const p2 = await json<SyncResponse>(
      await getSync(sid, `?cursorV=${p1.cursor!.v}&cursorId=${encodeURIComponent(p1.cursor!.id)}`),
    );
    expect(p2.entries).toHaveLength(100);
    expect(p2.cursor).toBeNull();
    expect(p2.entries.every((e) => e.fx !== undefined && e.fx.currency === 'CNY')).toBe(true);
  });
});
