import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { AllocPlanInput, AllocPlanResponse, AllocPlansResponse } from '@cc/core-allocation';
import type { CategoriesResponse, WalletDetailResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  return { sid };
}

async function createKind(sid: string, name: string): Promise<string> {
  // A plan line is any category (spec §11c, B1); top-level expense categories show in every
  // everyday wallet by default.
  const res = await postJson('/api/me/personal/categories', sid, {
    type: 'expense',
    name,
    icon: 'tag',
    parentId: null,
  });
  expect(res.status).toBe(201);
  return (await json<{ category: { id: string } }>(res)).category.id;
}

async function createWallet(sid: string, name: string): Promise<string> {
  const res = await addWallet(sid, {
    name,
    currency: 'VND',
    startAmount: 0,
    startDate: '2026-01-01',
  });
  expect(res.status).toBe(201);
  const body = await json<WalletDetailResponse>(res);
  return body.wallet.id;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_services').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_lines').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plans').run();
  await env.DB.prepare('DELETE FROM personal_alloc_wallets').run();
  await env.DB.prepare('DELETE FROM personal_category_visibility').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rules').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('personal allocation plans CRUD', () => {
  it('rejects kinds bps != 10000 with 422 and saves nothing', async () => {
    const { sid } = await setupUser('u-plan-422-k', 'Owner');
    const k1 = await createKind(sid, 'Crypto');
    const k2 = await createKind(sid, 'ETF');

    const bad: AllocPlanInput = {
      name: 'Bad Sum',
      kinds: [
        { targetType: 'category', targetId: k1, targetBps: 5000 },
        { targetType: 'category', targetId: k2, targetBps: 4000 },
      ],
    };
    const res = await postJson('/api/me/personal/allocation/plans', sid, bad);
    expect(res.status).toBe(422);

    const listRes = await call('/api/me/personal/allocation/plans', as(sid));
    expect(listRes.status).toBe(200);
    const list = await json<AllocPlansResponse>(listRes);
    expect(list.plans).toEqual([]);
  });

  it('rejects services per kind bps != 10000 with 422 and saves nothing', async () => {
    const { sid } = await setupUser('u-plan-422-s', 'Owner');
    const k1 = await createKind(sid, 'Crypto');
    const w1 = await createWallet(sid, 'Binance');
    const w2 = await createWallet(sid, 'OKX');

    const bad: AllocPlanInput = {
      name: 'Bad Services',
      kinds: [
        {
          targetType: 'category',
          targetId: k1,
          targetBps: 10000,
          services: [
            { walletId: w1, bps: 6000 },
            { walletId: w2, bps: 3000 },
          ],
        },
      ],
    };
    const res = await postJson('/api/me/personal/allocation/plans', sid, bad);
    expect(res.status).toBe(422);

    const list = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(list.plans).toEqual([]);
  });

  it('validates leanPreset, roundStep, and priorityCapPct with 422', async () => {
    const { sid } = await setupUser('u-plan-422-opts', 'Owner');
    const k1 = await createKind(sid, 'ETF');

    const base = {
      name: 'Opts',
      kinds: [{ targetType: 'category', targetId: k1, targetBps: 10000 }],
    };

    const badLean = await postJson('/api/me/personal/allocation/plans', sid, {
      ...base,
      leanPreset: 'turbo',
    });
    expect(badLean.status).toBe(422);

    const badStep = await postJson('/api/me/personal/allocation/plans', sid, {
      ...base,
      roundStep: 5000,
    });
    expect(badStep.status).toBe(422);

    const badCapLow = await postJson('/api/me/personal/allocation/plans', sid, {
      ...base,
      priorityCapPct: -1,
    });
    expect(badCapLow.status).toBe(422);

    const badCapHigh = await postJson('/api/me/personal/allocation/plans', sid, {
      ...base,
      priorityCapPct: 101,
    });
    expect(badCapHigh.status).toBe(422);
  });

  it('returns 404 when fixed line or kind/service/trigger references another user resource', async () => {
    const owner = await setupUser('u-plan-own-1', 'Owner');
    const other = await setupUser('u-plan-own-2', 'Other');

    const ownerKind = await createKind(owner.sid, 'ETF');
    const otherWallet = await createWallet(other.sid, 'Other Bank');
    const otherKind = await createKind(other.sid, 'Other Kind');

    const resFixed = await postJson('/api/me/personal/allocation/plans', owner.sid, {
      name: 'Cross Wallet',
      fixed: [{ walletId: otherWallet, amount: 1_000_000 }],
      kinds: [{ targetType: 'category', targetId: ownerKind, targetBps: 10000 }],
    });
    expect(resFixed.status).toBe(404);

    const resKind = await postJson('/api/me/personal/allocation/plans', owner.sid, {
      name: 'Cross Kind',
      kinds: [{ targetType: 'category', targetId: otherKind, targetBps: 10000 }],
    });
    expect(resKind.status).toBe(404);

    const resTrigger = await postJson('/api/me/personal/allocation/plans', owner.sid, {
      name: 'Cross Trigger',
      trigger: { walletId: otherWallet },
      kinds: [],
    });
    expect(resTrigger.status).toBe(404);

    const list = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(owner.sid)),
    );
    expect(list.plans).toEqual([]);
  });

  it('creates plans with first as current, switches current, updates in one batch, and promotes next on delete', async () => {
    const { sid } = await setupUser('u-plan-crud', 'Owner');
    const kStocks = await createKind(sid, 'Cổ phiếu');
    const kCrypto = await createKind(sid, 'Crypto');
    const kEtf = await createKind(sid, 'ETF');
    const wHouse = await createWallet(sid, 'Trả nợ nhà');
    const wVps = await createWallet(sid, 'VPS');
    const wBinance = await createWallet(sid, 'Binance');
    const wSalary = await createWallet(sid, 'Techcombank');

    const p1Res = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Lương tháng',
      leanPreset: 'normal',
      roundStep: 10000,
      priorityCapPct: 50,
      trigger: {
        categoryId: 'u-plan-crud:salary',
        walletId: wSalary,
      },
      fixed: [{ walletId: wHouse, amount: 40_000_000 }],
      kinds: [
        { targetType: 'category', targetId: kStocks, targetBps: 5000, services: [{ walletId: wVps, bps: 10000 }] },
        { targetType: 'category', targetId: kCrypto, targetBps: 3000, services: [{ walletId: wBinance, bps: 10000 }] },
        { targetType: 'category', targetId: kEtf, targetBps: 2000 },
      ],
    } satisfies AllocPlanInput);
    expect(p1Res.status).toBe(201);
    const p1 = (await json<AllocPlanResponse>(p1Res)).plan;
    expect(p1.isCurrent).toBe(true);
    expect(p1.name).toBe('Lương tháng');
    expect(p1.trigger).toEqual({
      ruleId: null,
      categoryId: 'u-plan-crud:salary',
      walletId: wSalary,
    });
    expect(p1.fixed).toHaveLength(1);
    expect(p1.fixed[0]).toMatchObject({
      walletId: wHouse,
      amount: 40_000_000,
      kindId: null,
      ruleId: null,
    });
    expect(p1.kinds).toHaveLength(3);

    const p2Res = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Thưởng Tết',
      leanPreset: 'strong',
      roundStep: 100000,
      priorityCapPct: 25,
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    } satisfies AllocPlanInput);
    expect(p2Res.status).toBe(201);
    const p2 = (await json<AllocPlanResponse>(p2Res)).plan;
    expect(p2.isCurrent).toBe(false);

    // Update p1: replaces fixed lines & kinds & services
    const putRes = await postJson(
      `/api/me/personal/allocation/plans/${p1.id}`,
      sid,
      {
        name: 'Lương tháng v2',
        leanPreset: 'gentle',
        roundStep: 1000,
        priorityCapPct: 40,
        fixed: [],
        kinds: [
          { targetType: 'category', targetId: kStocks, targetBps: 6000, services: [{ walletId: wVps, bps: 10000 }] },
          { targetType: 'category', targetId: kEtf, targetBps: 4000 },
        ],
      } satisfies AllocPlanInput,
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const p1Updated = (await json<AllocPlanResponse>(putRes)).plan;
    expect(p1Updated.name).toBe('Lương tháng v2');
    expect(p1Updated.fixed).toEqual([]);
    expect(p1Updated.kinds.map((k) => ({ targetType: k.targetType, targetId: k.targetId, targetBps: k.targetBps }))).toEqual([
      { targetType: 'category', targetId: kStocks, targetBps: 6000 },
      { targetType: 'category', targetId: kEtf, targetBps: 4000 },
    ]);

    // Switch current to p2
    const switchRes = await postJson(
      `/api/me/personal/allocation/plans/${p2.id}/current`,
      sid,
      {},
    );
    expect(switchRes.status).toBe(200);
    const switched = (await json<AllocPlanResponse>(switchRes)).plan;
    expect(switched.isCurrent).toBe(true);

    const listAfterSwitch = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(listAfterSwitch.plans.filter((p) => p.isCurrent).map((p) => p.id)).toEqual([p2.id]);

    // Delete current (p2) -> promotes p1 back to current
    const delRes = await postJson(
      `/api/me/personal/allocation/plans/${p2.id}`,
      sid,
      {},
      'DELETE',
    );
    expect(delRes.status).toBe(200);

    const listAfterDelete = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(listAfterDelete.plans).toHaveLength(1);
    expect(listAfterDelete.plans[0]!.id).toBe(p1.id);
    expect(listAfterDelete.plans[0]!.isCurrent).toBe(true);
  });

  it('saves a plan in <= 8 D1 queries (excluding auth middleware)', async () => {
    const { sid } = await setupUser('u-plan-qcount', 'Owner');
    const k1 = await createKind(sid, 'ETF');
    const k2 = await createKind(sid, 'Crypto');
    const w1 = await createWallet(sid, 'VNDirect');
    const w2 = await createWallet(sid, 'Binance');

    let handlerQueries = 0;
    const origPrepare = env.DB.prepare.bind(env.DB);
    vi.spyOn(env.DB, 'prepare').mockImplementation((sql: string) => {
      if (
        sql.includes('personal_alloc_') ||
        sql.includes('personal_wallets') ||
        sql.includes('personal_recurring_rules') ||
        sql.includes('personal_categories')
      ) {
        handlerQueries += 1;
      }
      return origPrepare(sql);
    });

    const postRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Budgeted Plan',
      fixed: [{ walletId: w1, amount: 5_000_000 }],
      kinds: [
        { targetType: 'category', targetId: k1, targetBps: 7000, services: [{ walletId: w1, bps: 10000 }] },
        { targetType: 'category', targetId: k2, targetBps: 3000, services: [{ walletId: w2, bps: 10000 }] },
      ],
    } satisfies AllocPlanInput);
    expect(postRes.status).toBe(201);
    expect(handlerQueries).toBeLessThanOrEqual(8);

    const planId = (await json<AllocPlanResponse>(postRes)).plan.id;
    handlerQueries = 0;

    const putRes = await postJson(
      `/api/me/personal/allocation/plans/${planId}`,
      sid,
      {
        name: 'Budgeted Plan v2',
        fixed: [{ walletId: w1, amount: 6_000_000 }],
        kinds: [
          { targetType: 'category', targetId: k1, targetBps: 6000, services: [{ walletId: w1, bps: 10000 }] },
          { targetType: 'category', targetId: k2, targetBps: 4000, services: [{ walletId: w2, bps: 10000 }] },
        ],
      } satisfies AllocPlanInput,
      'PUT',
    );
    expect(putRes.status).toBe(200);
    expect(handlerQueries).toBeLessThanOrEqual(8);
  });

  it('returns 403 when personal switch is off and isolates second account with 404', async () => {
    const owner = await setupUser('u-plan-iso-1', 'Owner');
    const other = await setupUser('u-plan-iso-2', 'Other');
    await createWallet(owner.sid, 'Bank');
    const k1 = await createKind(owner.sid, 'ETF');

    const created = await postJson('/api/me/personal/allocation/plans', owner.sid, {
      name: 'Private Plan',
      kinds: [{ targetType: 'category', targetId: k1, targetBps: 10000 }],
    } satisfies AllocPlanInput);
    expect(created.status).toBe(201);
    const planId = (await json<AllocPlanResponse>(created)).plan.id;

    // Second account cannot read, update, switch current, or delete owner's plan
    const otherList = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(other.sid)),
    );
    expect(otherList.plans).toEqual([]);

    const otherPut = await postJson(
      `/api/me/personal/allocation/plans/${planId}`,
      other.sid,
      { name: 'Hijack', kinds: [] },
      'PUT',
    );
    expect(otherPut.status).toBe(404);

    const otherSwitch = await postJson(
      `/api/me/personal/allocation/plans/${planId}/current`,
      other.sid,
      {},
    );
    expect(otherSwitch.status).toBe(404);

    const otherDel = await postJson(
      `/api/me/personal/allocation/plans/${planId}`,
      other.sid,
      {},
      'DELETE',
    );
    expect(otherDel.status).toBe(404);

    // Personal switch off -> 403 on every route
    await switchOn('u-plan-iso-1', 0);

    expect((await call('/api/me/personal/allocation/plans', as(owner.sid))).status).toBe(403);
    expect(
      (
        await postJson('/api/me/personal/allocation/plans', owner.sid, {
          name: 'Off',
          kinds: [],
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await postJson(
          `/api/me/personal/allocation/plans/${planId}`,
          owner.sid,
          { name: 'Off', kinds: [] },
          'PUT',
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await postJson(
          `/api/me/personal/allocation/plans/${planId}/current`,
          owner.sid,
          {},
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await postJson(
          `/api/me/personal/allocation/plans/${planId}`,
          owner.sid,
          {},
          'DELETE',
        )
      ).status,
    ).toBe(403);
  });
});
