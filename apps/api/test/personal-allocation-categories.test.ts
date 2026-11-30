import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AllocPlanInput,
  AllocPlanResponse,
  AllocPlansResponse,
  CategoriesResponse,
  DistributionResponse,
  SuggestRequest,
  SuggestResponse,
  WalletDetailResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

// Kinds are Đầu tư sub-categories (spec §11b, A15–A20; plan Task 15).

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function setVnDate(ymd: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${ymd}T08:00:00.000Z`));
}

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  // An allocation read seeds Đầu tư and its five sub-categories.
  expect((await call('/api/me/personal/allocation/plans', { headers: { Cookie: `sid=${sid}` } })).status).toBe(200);
  return { sid };
}

async function categories(sid: string) {
  return (await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid))))
    .categories;
}

async function createWallet(
  sid: string,
  name: string,
  startAmount = 0,
  kind: 'everyday' | 'investment' = 'everyday',
): Promise<string> {
  const res = await addWallet(sid, {
    name,
    currency: 'VND',
    kind,
    startAmount,
    startDate: '2026-01-01',
  });
  expect(res.status).toBe(201);
  return (await json<WalletDetailResponse>(res)).wallet.id;
}

/** Turns a sub-category on in exactly these wallets (Danh mục → per-wallet visibility). */
async function turnOnIn(sid: string, categoryId: string, walletIds: string[]) {
  const res = await postJson(
    `/api/me/personal/categories/${categoryId}/wallets`,
    sid,
    { walletIds },
    'PUT',
  );
  expect(res.status).toBe(200);
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_services').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_lines').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plans').run();
  await env.DB.prepare('DELETE FROM personal_alloc_wallets').run();
  await env.DB.prepare('DELETE FROM personal_category_visibility').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_asset_counts').run();
  await env.DB.prepare('DELETE FROM personal_assets').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('allocation kinds are Đầu tư sub-categories', () => {
  it('rejects a category outside Đầu tư as a plan kind (or fixed-line kind) with 422 and saves nothing', async () => {
    const userId = 'u-cat-422';
    const { sid } = await setupUser(userId, 'Cat422');
    const w = await createWallet(sid, 'VPS');
    const etf = `${userId}:invest-etf`;
    const food = (await categories(sid)).find(
      (c) => c.parentId === null && c.type === 'expense' && c.systemKey !== 'invest',
    )!;
    expect(food).toBeDefined();

    const asKind = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Food kind',
      kinds: [
        { kindId: etf, targetBps: 5000 },
        { kindId: food.id, targetBps: 5000 },
      ],
    } satisfies AllocPlanInput);
    expect(asKind.status).toBe(422);

    // The Đầu tư parent itself is not a kind.
    const parentKind = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Parent kind',
      kinds: [{ kindId: `${userId}:invest`, targetBps: 10000 }],
    } satisfies AllocPlanInput);
    expect(parentKind.status).toBe(422);

    const fixedKind = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Fixed food',
      fixed: [{ walletId: w, amount: 1_000_000, kindId: food.id }],
      kinds: [{ kindId: etf, targetBps: 10000 }],
    } satisfies AllocPlanInput);
    expect(fixedKind.status).toBe(422);

    const list = await json<AllocPlansResponse>(
      await call('/api/me/personal/allocation/plans', as(sid)),
    );
    expect(list.plans).toEqual([]);

    // A custom sub-category created under Đầu tư is accepted.
    const created = await postJson('/api/me/personal/categories', sid, {
      type: 'expense',
      name: 'Trái phiếu',
      icon: 'tag',
      parentId: `${userId}:invest`,
    });
    expect(created.status).toBe(201);
    const bondId = (await json<{ category: { id: string } }>(created)).category.id;
    const ok = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Bonds',
      kinds: [{ kindId: bondId, targetBps: 10000 }],
    } satisfies AllocPlanInput);
    expect(ok.status).toBe(201);
  });

  it("returns 404 for another user's Đầu tư sub-category, and 403 with the switch off", async () => {
    const { sid: sidA } = await setupUser('u-cat-a', 'A');
    const { sid: sidB } = await setupUser('u-cat-b', 'B');

    const res = await postJson('/api/me/personal/allocation/plans', sidB, {
      name: 'Steal',
      kinds: [{ kindId: 'u-cat-a:invest-etf', targetBps: 10000 }],
    } satisfies AllocPlanInput);
    expect(res.status).toBe(404);

    expect(
      (await call('/api/me/personal/allocation/breakdown?kindId=u-cat-a:invest-etf', as(sidB)))
        .status,
    ).toBe(404);

    await switchOn('u-cat-a', 0);
    expect((await call('/api/me/personal/allocation/distribution', as(sidA))).status).toBe(403);
    expect((await call('/api/me/personal/allocation/plans', as(sidA))).status).toBe(403);
  });

  it('defaults a kind line with no saved services to the wallets where its sub-category is turned on, split evenly', async () => {
    setVnDate('2026-11-30');
    const userId = 'u-cat-svc';
    const { sid } = await setupUser(userId, 'Svc');
    const saving = `${userId}:invest-saving`;

    const wA = await createWallet(sid, 'Tiết kiệm A');
    const wB = await createWallet(sid, 'Tiết kiệm B');
    const wC = await createWallet(sid, 'Ví khác');
    // Tiết kiệm on in A and B only (explicit visible = 1); C gets an explicit off.
    await turnOnIn(sid, saving, [wA, wB]);

    const plan = (
      await json<AllocPlanResponse>(
        await postJson('/api/me/personal/allocation/plans', sid, {
          name: 'Savings',
          roundStep: 1,
          kinds: [{ kindId: saving, targetBps: 10000 }],
        } satisfies AllocPlanInput),
      )
    ).plan;
    // The saved plan keeps no services; reads fill them in.
    expect(plan.kinds[0]!.services).toEqual([]);

    const sugRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 1_000_001,
    } satisfies SuggestRequest);
    expect(sugRes.status).toBe(200);
    const sug = await json<SuggestResponse>(sugRes);
    expect(sug.total).toBe(1_000_001);
    const split = sug.lines.filter(
      (l) => l.section === 'split' && l.kindId === saving && l.walletId !== null && l.amount > 0,
    );
    const byWallet = new Map(split.map((l) => [l.walletId, l.amount]));
    expect([...byWallet.keys()].sort()).toEqual([wA, wB].sort());
    expect(byWallet.has(wC)).toBe(false);
    expect((byWallet.get(wA) ?? 0) + (byWallet.get(wB) ?? 0)).toBe(1_000_001);
    expect(Math.abs((byWallet.get(wA) ?? 0) - (byWallet.get(wB) ?? 0))).toBeLessThanOrEqual(1);

    // Turning it off in B drops B from the split.
    await turnOnIn(sid, saving, [wA]);
    const sug2 = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 1_000_000,
      } satisfies SuggestRequest),
    );
    const split2 = sug2.lines.filter(
      (l) => l.section === 'split' && l.kindId === saving && l.walletId !== null && l.amount > 0,
    );
    expect(split2.map((l) => [l.walletId, l.amount])).toEqual([[wA, 1_000_000]]);
  });

  it('counts holdings whose Nhóm matches a sub-category (case-insensitive) and expenses recorded in it', async () => {
    setVnDate('2026-11-30');
    const userId = 'u-cat-held';
    const { sid } = await setupUser(userId, 'Held');
    const etf = `${userId}:invest-etf`;
    const saving = `${userId}:invest-saving`;

    const wSsi = await createWallet(sid, 'SSI', 30_000_000, 'investment');
    const wBank = await createWallet(sid, 'Ngân hàng', 50_000_000);
    await turnOnIn(sid, saving, [wBank]);

    const assetRes = await postJson('/api/me/personal/assets', sid, {
      name: 'E1VFVN30',
      unit: 'ccq',
      groupName: 'etf',
      decimals: 0,
    });
    expect(assetRes.status).toBe(201);
    const assetId = (await json<{ asset: { id: string } }>(assetRes)).asset.id;
    expect(
      (
        await postJson('/api/me/personal/transactions', sid, {
          type: 'buy',
          walletId: wSsi,
          assetId,
          quantity: 1000,
          amount: 20_000_000,
          date: '2026-11-02',
        })
      ).status,
    ).toBe(201);

    // Đầu tư sub-categories are expense categories, so the API only records expenses into them
    // (income taking out is covered by the core tests).
    for (const amount of [6_000_000, 4_000_000]) {
      const res = await postJson('/api/me/personal/transactions', sid, {
        type: 'expense',
        walletId: wBank,
        amount,
        categoryId: saving,
        date: '2026-11-03',
      });
      expect(res.status).toBe(201);
    }

    const dist = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=kind', as(sid)),
    );
    expect(dist.rows.find((r) => r.id === etf)).toMatchObject({ name: 'ETF', vnd: 20_000_000 });
    // 10M recorded in Tiết kiệm + the bank's 40M cash left (Tiết kiệm is the only kind on there).
    expect(dist.rows.find((r) => r.id === saving)).toMatchObject({
      name: 'Tiết kiệm',
      vnd: 50_000_000,
    });
    // SSI's free cash waits to be invested.
    expect(dist.waitingToInvest).toBe(10_000_000);
  });

  it('shows a savings wallet balance under Tiết kiệm when it is the only sub-category turned on there', async () => {
    setVnDate('2026-11-30');
    const userId = 'u-cat-cash';
    const { sid } = await setupUser(userId, 'Cash');
    const saving = `${userId}:invest-saving`;
    const etf = `${userId}:invest-etf`;
    const stock = `${userId}:invest-stock`;

    // Salary lands in the savings wallet with no category; only Tiết kiệm is on there.
    const wSav = await createWallet(sid, 'Tiết kiệm', 120_000_000);
    // SSI has ETF + Cổ phiếu on: its cash keeps waiting to be invested.
    const wSsi = await createWallet(sid, 'SSI', 7_000_000, 'investment');
    await turnOnIn(sid, saving, [wSav]);
    await turnOnIn(sid, etf, [wSsi]);
    await turnOnIn(sid, stock, [wSsi]);

    const dist = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=kind', as(sid)),
    );
    expect(dist.rows.find((r) => r.id === saving)).toMatchObject({
      name: 'Tiết kiệm',
      vnd: 120_000_000,
    });
    expect(dist.rows.some((r) => r.id === etf || r.id === stock)).toBe(false);
    expect(dist.waitingToInvest).toBe(7_000_000);

    const byWallet = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=wallet', as(sid)),
    );
    expect(byWallet.rows.find((r) => r.id === wSav)?.vnd).toBe(120_000_000);
  });
});
