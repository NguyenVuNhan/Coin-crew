import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import type { AllocPlanResponse, DistributionResponse } from '@cc/core-allocation';
import type { WalletDetailResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

// Plan lines are a category, an asset or a whole wallet (spec §11c, B1–B5; plan Task 18).

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  return { sid };
}

async function createWallet(sid: string, name: string, startAmount = 0): Promise<string> {
  const res = await addWallet(sid, { name, currency: 'VND', startAmount, startDate: '2026-01-01' });
  expect(res.status).toBe(201);
  return (await json<WalletDetailResponse>(res)).wallet.id;
}

async function createCategory(sid: string, name: string): Promise<string> {
  const res = await postJson('/api/me/personal/categories', sid, {
    type: 'expense',
    name,
    icon: 'tag',
    parentId: null,
  });
  expect(res.status).toBe(201);
  return (await json<{ category: { id: string } }>(res)).category.id;
}

async function createAsset(sid: string, name: string): Promise<string> {
  const res = await postJson('/api/me/personal/assets', sid, {
    name,
    unit: 'ccq',
    groupName: 'ETF',
    decimals: 2,
  });
  expect(res.status).toBe(201);
  return (await json<{ asset: { id: string } }>(res)).asset.id;
}

async function planCount(userId: string): Promise<number> {
  const row = await env.DB.prepare('SELECT count(*) AS n FROM personal_alloc_plans WHERE user_id = ?')
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

afterEach(async () => {
  for (const t of [
    'personal_alloc_plan_services',
    'personal_alloc_plan_lines',
    'personal_alloc_plans',
    'personal_category_visibility',
    'personal_transaction_tags',
    'personal_transactions',
    'personal_categories',
    'personal_asset_counts',
    'personal_assets',
    'personal_wallet_balances',
    'personal_wallet_options',
    'personal_wallet_settings',
    'personal_wallets',
    'personal_sync_deletions',
    'personal_sync_state',
    'user_personal_settings',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
});

describe('plan line targets', () => {
  it('saves category, asset and wallet lines and reads them back', async () => {
    const { sid } = await setupUser('u-tgt-ok', 'Targets');
    const bank = await createWallet(sid, 'Bank', 10_000_000);
    const sav = await createCategory(sid, 'Tiết kiệm');
    const etf = await createAsset(sid, 'E1VFVN30');

    const res = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Main',
      kinds: [
        { targetType: 'category', targetId: sav, targetBps: 5000 },
        { targetType: 'asset', targetId: etf, targetBps: 3000 },
        { targetType: 'wallet', targetId: bank, targetBps: 2000 },
      ],
    });
    expect(res.status).toBe(201);

    const plans = await json<{ plans: AllocPlanResponse['plan'][] }>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(plans.plans[0]!.kinds.map((k) => [k.targetType, k.targetId, k.targetBps])).toEqual([
      ['category', sav, 5000],
      ['asset', etf, 3000],
      ['wallet', bank, 2000],
    ]);

    // The wallet line counts the wallet's whole value; rows are keyed `type:id`.
    const dist = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution', as(sid)),
    );
    expect(dist.rows.find((r) => r.id === `wallet:${bank}`)).toMatchObject({
      name: 'Bank',
      vnd: 10_000_000,
      targetPct: 20,
    });
    expect(dist.rows.map((r) => r.id).sort()).toEqual(
      [`asset:${etf}`, `category:${sav}`, `wallet:${bank}`].sort(),
    );
  });

  it('an unknown target type → 422, nothing saved', async () => {
    const userId = 'u-tgt-422';
    const { sid } = await setupUser(userId, 'Targets422');
    await createWallet(sid, 'Bank');
    const res = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Main',
      kinds: [{ targetType: 'group', targetId: 'ETF', targetBps: 10000 }],
    });
    expect(res.status).toBe(422);
    expect(await planCount(userId)).toBe(0);
  });

  it("another user's category, asset or wallet → 404, nothing saved", async () => {
    const { sid: otherSid } = await setupUser('u-tgt-other', 'Other');
    const otherWallet = await createWallet(otherSid, 'Theirs');
    const otherCat = await createCategory(otherSid, 'Theirs');
    const otherAsset = await createAsset(otherSid, 'BTC');

    const userId = 'u-tgt-404';
    const { sid } = await setupUser(userId, 'Targets404');
    await createWallet(sid, 'Mine');
    for (const [targetType, targetId] of [
      ['category', otherCat],
      ['asset', otherAsset],
      ['wallet', otherWallet],
    ] as const) {
      const res = await postJson('/api/me/personal/allocation/plans', sid, {
        name: 'Main',
        kinds: [{ targetType, targetId, targetBps: 10000 }],
      });
      expect(res.status, targetType).toBe(404);
    }
    expect(await planCount(userId)).toBe(0);
  });

  it('a category turned off in every wallet → 422', async () => {
    const userId = 'u-tgt-hidden';
    const { sid } = await setupUser(userId, 'Hidden');
    const w = await createWallet(sid, 'Bank');
    const cat = await createCategory(sid, 'Ẩn');
    await env.DB.prepare(
      'INSERT INTO personal_category_visibility (user_id, wallet_id, category_id, visible) VALUES (?, ?, ?, 0)',
    )
      .bind(userId, w, cat)
      .run();
    const res = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Main',
      kinds: [{ targetType: 'category', targetId: cat, targetBps: 10000 }],
    });
    expect(res.status).toBe(422);
    expect(await planCount(userId)).toBe(0);
  });
});
