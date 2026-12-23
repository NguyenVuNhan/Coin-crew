import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { EntriesResponse, PersonalActivityDetails, WalletDetailResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const TX = '/api/me/personal/transactions';
const DEP = '/api/me/personal/deposits';

async function log(userId: string) {
  const res = await env.DB.prepare(
    'SELECT action, transaction_id, details_json FROM personal_activity WHERE user_id = ? ORDER BY created_at ASC, rowid ASC',
  )
    .bind(userId)
    .all<{ action: string; transaction_id: string | null; details_json: string }>();
  return res.results.map((r) => ({
    action: r.action,
    transactionId: r.transaction_id,
    details: JSON.parse(r.details_json) as PersonalActivityDetails,
  }));
}

async function setup(userId: string) {
  const sid = await memberSid(userId, 'Nhan');
  await switchOn(userId);
  const wallet = async (name: string, kind: string, startAmount: number) =>
    (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name, kind, startAmount, startDate: '2026-01-01' }),
      )
    ).wallet.id;
  return {
    sid,
    bank: await wallet('Techcombank', 'everyday', 50_000_000),
    momo: await wallet('MoMo', 'everyday', 50_000_000),
    gold: await wallet('Vàng', 'investment', 0),
    saving: await wallet('Tiết kiệm', 'saving', 0),
  };
}

const del = (path: string, sid: string) =>
  call(path, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } });

describe('activity feed: a direct buy or deposit is one action', () => {
  afterEach(async () => {
    await env.DB.prepare('DELETE FROM personal_activity').run();
  });

  it('logs one row for each step of a direct buy, and names a changed payer', async () => {
    const { sid, bank, momo, gold } = await setup('u-pal-buy');
    const { asset } = await json<{ asset: { id: string } }>(
      await postJson('/api/me/personal/assets', sid, { name: 'SJC', unit: 'chỉ', groupName: 'Vàng', decimals: 0 }),
    );
    const buy = {
      type: 'buy', walletId: gold, cashWalletId: bank, assetId: asset.id, quantity: 1, amount: 15_000_000, date: '2026-06-01',
    };
    const created = await json<EntriesResponse>(await postJson(TX, sid, buy));
    const id = created.entries[0]!.id;

    expect((await postJson(`${TX}/${id}`, sid, { ...buy, cashWalletId: momo }, 'PATCH')).status).toBe(200);
    const removed = await del(`${TX}/${id}`, sid);
    expect(removed.status).toBe(200);
    const { entries } = await json<EntriesResponse>(removed);
    expect(entries).toHaveLength(3);
    expect((await postJson(`${TX}/restore`, sid, { entries })).ok).toBe(true);

    const rows = await log('u-pal-buy');
    expect(rows.map((r) => r.action)).toEqual(['entry_added', 'entry_edited', 'entry_deleted', 'entry_restored']);
    expect(rows.every((r) => r.transactionId === id)).toBe(true);
    for (const r of rows) {
      expect(r.details.entry).toMatchObject({ type: 'buy', amount: 15_000_000, walletName: 'Vàng', assetName: 'SJC' });
    }
    expect(rows[1]!.details.changes).toEqual([{ field: 'cashWallet', from: 'Techcombank', to: 'MoMo' }]);
  });

  it('logs one row for each step of a direct deposit, never the money moves', async () => {
    const { sid, bank, momo, saving } = await setup('u-pal-dep');
    const created = await json<{ deposit: { id: string } }>(
      await postJson(DEP, sid, {
        walletId: saving, cashWalletId: bank, amount: 20_000_000, rateBps: 550, startDate: '2026-06-01', endDate: '2099-06-01',
        requestId: 'pal-dep-1',
      }),
    );
    const path = `${DEP}/${created.deposit.id}`;
    expect((await postJson(path, sid, { cashWalletId: momo, requestId: 'pal-dep-2' }, 'PATCH')).status).toBe(200);
    expect((await postJson(path, sid, { cashWalletId: null, amount: 20_000_000, requestId: 'pal-dep-3' }, 'PATCH')).status).toBe(422);
    expect((await del(path, sid)).status).toBe(204);

    const rows = await log('u-pal-dep');
    expect(rows.map((r) => r.action)).toEqual(['entry_added', 'entry_edited', 'entry_deleted']);
    expect(rows[1]!.details.changes).toEqual([{ field: 'cashWallet', from: 'Techcombank', to: 'MoMo' }]);
    expect(rows[2]!.details.batch).toBeUndefined();
    expect(rows[2]!.details.entry).toMatchObject({ type: 'expense', amount: 20_000_000, walletName: 'Tiết kiệm' });
  });
});
