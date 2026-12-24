import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { AcceptResponse, AllocPlanInput, AllocPlanResponse, DistributionResponse } from '@cc/core-allocation';
import type {
  CategoriesResponse,
  EntriesResponse,
  PlannedItemsResponse,
  RecurringRuleResponse,
  WalletDetailResponse,
  WalletsResponse,
} from '@cc/core';
import { runRecurring } from '../src/personal/recurringJob';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function setVnDate(ymd: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${ymd}T08:00:00.000Z`));
}

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  const cats = (
    await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
  ).categories;
  const incomeCats = cats.filter((c) => c.type === 'income');
  return { sid, cats, incomeCats };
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

async function createWallet(
  sid: string,
  input: {
    name: string;
    currency?: string;
    kind?: 'everyday' | 'investment';
    startAmount?: number;
    startDate?: string;
    startCostVnd?: number | null;
  },
): Promise<string> {
  const res = await addWallet(sid, {
    name: input.name,
    currency: input.currency ?? 'VND',
    kind: input.kind ?? 'everyday',
    startAmount: input.startAmount ?? 0,
    startDate: input.startDate ?? '2026-01-01',
    ...(input.startCostVnd !== undefined ? { startCostVnd: input.startCostVnd } : {}),
  });
  expect(res.status).toBe(201);
  return (await json<WalletDetailResponse>(res)).wallet.id;
}

/** Turns the kind's sub-category on in the wallet (an explicit visible = 1 override, A19). */
async function createAsset(sid: string, name: string, groupName: string): Promise<string> {
  const res = await postJson('/api/me/personal/assets', sid, { name, unit: 'cp', groupName, decimals: 0 });
  expect(res.status).toBe(201);
  return (await json<{ asset: { id: string } }>(res)).asset.id;
}

async function setWalletKind(_sid: string, walletId: string, kindId: string | null) {
  if (kindId === null) return;
  const w = await env.DB.prepare('SELECT user_id FROM personal_wallets WHERE id = ?')
    .bind(walletId)
    .first<{ user_id: string }>();
  await env.DB.prepare(
    'INSERT OR REPLACE INTO personal_category_visibility (user_id, wallet_id, category_id, visible) VALUES (?, ?, ?, 1)',
  )
    .bind(w!.user_id, walletId, kindId)
    .run();
}

async function createPlan(sid: string, input: AllocPlanInput) {
  const res = await postJson('/api/me/personal/allocation/plans', sid, input);
  expect(res.status).toBe(201);
  return (await json<AllocPlanResponse>(res)).plan;
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rule_tags').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rules').run();
  await env.DB.prepare('DELETE FROM personal_wallet_rates').run();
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

describe('personal allocation accept, planned kinds, earmarks and payday trigger', () => {
  it('income in trigger category creates exactly one suggestion; editing it creates none', async () => {
    setVnDate('2026-11-30');
    const { sid, incomeCats } = await setupUser('u-alloc-trig-1', 'TrigUser1');
    const salaryCat = incomeCats[0]!;
    const otherIncomeCat = incomeCats[1] ?? salaryCat;

    const wSalary = await createWallet(sid, { name: 'Ví lương', startAmount: 10_000_000 });
    const wSavings = await createWallet(sid, { name: 'Tiết kiệm', startAmount: 0 });
    const kSavings = await createKind(sid, 'Tiết kiệm');
    await setWalletKind(sid, wSavings, kSavings);

    const plan = await createPlan(sid, {
      name: 'Kế hoạch lương',
      trigger: { categoryId: salaryCat.id, walletId: wSalary },
      kinds: [{ targetType: 'category', targetId: kSavings, targetBps: 10000, services: [{ walletId: wSavings, bps: 10000 }] }],
    });

    // Non-matching wallet creates no suggestion
    const otherWalletRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'income',
      walletId: wSavings,
      categoryId: salaryCat.id,
      amount: 1_000_000,
      date: '2026-11-30',
    });
    expect(otherWalletRes.status).toBe(201);
    const plannedBefore = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(plannedBefore.items).toHaveLength(0);

    // Matching income creates exactly one alloc_suggestion
    const incRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'income',
      walletId: wSalary,
      categoryId: salaryCat.id,
      amount: 50_000_000,
      date: '2026-11-30',
    });
    expect(incRes.status).toBe(201);
    const incEntry = (await json<EntriesResponse>(incRes)).entries[0]!;

    const plannedAfter = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(plannedAfter.items).toHaveLength(1);
    const sugg = plannedAfter.items[0]!;
    expect(sugg.kind).toBe('alloc_suggestion');
    expect(sugg.status).toBe('waiting');
    expect(sugg.meta).toMatchObject({
      planId: plan.id,
      amount: 50_000_000,
      sourceWalletId: wSalary,
    });

    // Distribution reports waitingSuggestionId
    const dist = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=kind', as(sid)),
    );
    expect(dist.waitingSuggestionId).toBe(sugg.id);

    // Editing that income creates NO second suggestion
    const editRes = await postJson(
      `/api/me/personal/transactions/${incEntry.id}`,
      sid,
      {
        type: 'income',
        walletId: wSalary,
        categoryId: otherIncomeCat.id,
        amount: 52_000_000,
        date: '2026-11-30',
      },
      'PATCH',
    );
    expect(editRes.status).toBe(200);

    const plannedAfterEdit = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(plannedAfterEdit.items).toHaveLength(1);
    expect(plannedAfterEdit.items[0]!.id).toBe(sugg.id);
  });

  it('recurring income occurrence creates one alloc_suggestion', async () => {
    setVnDate('2026-11-28');
    const { sid, incomeCats } = await setupUser('u-alloc-rec-1', 'RecUser1');
    const salaryCat = incomeCats[0]!;

    const wSalary = await createWallet(sid, { name: 'Ví lương', startAmount: 5_000_000 });
    const wSavings = await createWallet(sid, { name: 'Tiết kiệm', startAmount: 0 });
    const kSavings = await createKind(sid, 'Tiết kiệm');
    await setWalletKind(sid, wSavings, kSavings);

    const ruleRes = await postJson('/api/me/personal/recurring/rules', sid, {
      draft: {
        type: 'income',
        walletId: wSalary,
        categoryId: salaryCat.id,
        amount: 30_000_000,
        tags: [],
        note: 'Lương hàng tháng',
      },
      schedule: {
        unit: 'month',
        every: 1,
        monthDay: 30,
        startDate: '2026-11-30',
        end: { kind: 'never' },
      },
      askMe: false,
    });
    expect(ruleRes.status).toBe(201);
    const rule = (await json<RecurringRuleResponse>(ruleRes)).rule;

    const plan = await createPlan(sid, {
      name: 'Kế hoạch định kỳ',
      trigger: { ruleId: rule.id },
      kinds: [{ targetType: 'category', targetId: kSavings, targetBps: 10000, services: [{ walletId: wSavings, bps: 10000 }] }],
    });

    vi.useRealTimers();
    await runRecurring(env, new Date('2026-11-30T01:15:00.000Z'));

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    const allocSuggestions = planned.items.filter((i) => i.kind === 'alloc_suggestion');
    expect(allocSuggestions).toHaveLength(1);
    expect(allocSuggestions[0]!.meta).toMatchObject({
      planId: plan.id,
      amount: 30_000_000,
      sourceWalletId: wSalary,
    });
  });

  it('accept creates one transfer item per wallet (SSI merged), accept twice produces no duplicates, nothing moves before confirm, and confirm moves balances with pending earmark', async () => {
    setVnDate('2026-11-30');
    const { sid, incomeCats } = await setupUser('u-alloc-acc-1', 'AccUser1');
    const salaryCat = incomeCats[0]!;

    const wSalary = await createWallet(sid, { name: 'Ví lương', startAmount: 50_000_000 });
    const wSavings = await createWallet(sid, { name: 'Tiết kiệm', startAmount: 0 });
    const wSsi = await createWallet(sid, {
      name: 'SSI',
      kind: 'investment',
      startAmount: 0,
    });

    // Lines (spec §11c, B1): savings = the whole savings wallet, Cổ phiếu / ETF = one asset each.
    const aVnm = await createAsset(sid, 'VNM', 'Cổ phiếu');
    const aEtf = await createAsset(sid, 'E1VFVN30', 'ETF');
    const kSavings = `wallet:${wSavings}`;
    const kStock = `asset:${aVnm}`;
    const kEtf = `asset:${aEtf}`;

    const plan = await createPlan(sid, {
      name: 'Kế hoạch chính',
      trigger: { categoryId: salaryCat.id, walletId: wSalary },
      kinds: [
        { targetType: 'wallet', targetId: wSavings, targetBps: 5000, services: [{ walletId: wSavings, bps: 10000 }] },
        { targetType: 'asset', targetId: aVnm, targetBps: 2500, services: [{ walletId: wSsi, bps: 10000 }] },
        { targetType: 'asset', targetId: aEtf, targetBps: 2500, services: [{ walletId: wSsi, bps: 10000 }] },
      ],
    });

    // Trigger payday suggestion
    const incRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'income',
      walletId: wSalary,
      categoryId: salaryCat.id,
      amount: 10_000_000,
      date: '2026-11-30',
    });
    expect(incRes.status).toBe(201);

    const plannedBefore = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(plannedBefore.items).toHaveLength(1);
    const suggestionItemId = plannedBefore.items[0]!.id;

    // Snapshot balances before accept
    const walletsBefore = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    const salaryBalBefore = walletsBefore.wallets.find((w) => w.id === wSalary)!.balance;
    const ssiBalBefore = walletsBefore.wallets.find((w) => w.id === wSsi)!.balance;
    expect(salaryBalBefore).toBe(60_000_000);
    expect(ssiBalBefore).toBe(0);

    // Accept with two lines going to SSI (should merge into 1 alloc_transfer) + one to Savings + one back to sourceWallet (skipped)
    const acceptPayload = {
      suggestionItemId,
      amount: 10_000_000,
      planId: plan.id,
      sourceWalletId: wSalary,
      lines: [
        {
          walletId: wSavings,
          amount: 5_000_000,
          parts: [{ kindId: kSavings, amount: 5_000_000 }],
        },
        {
          walletId: wSsi,
          amount: 2_500_000,
          parts: [{ kindId: kStock, amount: 2_500_000 }],
        },
        {
          walletId: wSsi,
          amount: 2_500_000,
          parts: [{ kindId: kEtf, amount: 2_500_000 }],
        },
        {
          walletId: wSalary,
          amount: 1_000_000,
          parts: [],
        },
      ],
    };

    const accept1Res = await postJson('/api/me/personal/allocation/accept', sid, acceptPayload);
    expect(accept1Res.status).toBe(200);
    const accept1 = await json<AcceptResponse>(accept1Res);
    expect(accept1.created).toBe(2);
    expect(accept1.items).toHaveLength(2);

    // Accept twice -> no duplicates (Review Focus 4)
    const accept2Res = await postJson('/api/me/personal/allocation/accept', sid, acceptPayload);
    expect(accept2Res.status).toBe(200);
    const accept2 = await json<AcceptResponse>(accept2Res);
    expect(accept2.created).toBe(0);

    const plannedAfterAccept = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    // Suggestion is confirmed (not waiting), and exactly 2 alloc_transfer items wait
    expect(plannedAfterAccept.items).toHaveLength(2);
    expect(plannedAfterAccept.items.every((i) => i.kind === 'alloc_transfer')).toBe(true);

    const ssiItem = plannedAfterAccept.items.find((i) => i.draft?.toWalletId === wSsi)!;
    const savItem = plannedAfterAccept.items.find((i) => i.draft?.toWalletId === wSavings)!;
    expect(ssiItem).toBeDefined();
    expect(savItem).toBeDefined();
    expect(ssiItem.draft?.amount).toBe(5_000_000);
    expect(ssiItem.draft?.walletId).toBe(wSalary);
    expect(ssiItem.meta?.parts).toEqual([
      { kindId: kStock, amount: 2_500_000 },
      { kindId: kEtf, amount: 2_500_000 },
    ]);

    // Nothing moves before confirm
    const walletsBeforeConfirm = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    expect(walletsBeforeConfirm.wallets.find((w) => w.id === wSalary)!.balance).toBe(60_000_000);
    expect(walletsBeforeConfirm.wallets.find((w) => w.id === wSsi)!.balance).toBe(0);

    const distBeforeConfirm = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=kind', as(sid)),
    );
    expect(distBeforeConfirm.waitingSuggestionId).toBeNull();
    expect(distBeforeConfirm.rows.find((r) => r.id === kStock)?.pending).toBe(0);
    expect(distBeforeConfirm.rows.find((r) => r.id === kEtf)?.pending).toBe(0);

    // Confirm the SSI alloc_transfer -> moves balances & earmarks show as pending in distribution
    const confirmRes = await postJson(`/api/me/personal/planned/${ssiItem.id}/confirm`, sid, {});
    expect(confirmRes.status).toBe(200);
    const confirmBody = await json<{ ok: boolean; transactionId: string | null }>(confirmRes);
    expect(confirmBody.ok).toBe(true);
    expect(confirmBody.transactionId).toBeTruthy();

    const walletsAfterConfirm = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    expect(walletsAfterConfirm.wallets.find((w) => w.id === wSalary)!.balance).toBe(55_000_000);
    expect(walletsAfterConfirm.wallets.find((w) => w.id === wSsi)!.balance).toBe(5_000_000);

    const distAfterConfirm = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=kind', as(sid)),
    );
    const stockRow = distAfterConfirm.rows.find((r) => r.id === kStock)!;
    const etfRow = distAfterConfirm.rows.find((r) => r.id === kEtf)!;
    expect(stockRow.pending).toBe(2_500_000);
    expect(stockRow.vnd).toBe(2_500_000);
    expect(etfRow.pending).toBe(2_500_000);
    expect(etfRow.vnd).toBe(2_500_000);

    // Confirming again -> 409
    const confirmAgain = await postJson(`/api/me/personal/planned/${ssiItem.id}/confirm`, sid, {});
    expect(confirmAgain.status).toBe(409);
  });

  it('USDT destination leaves amountReceived empty and confirming without amountReceived returns 422 (Review Focus 5)', async () => {
    setVnDate('2026-11-30');
    const { sid } = await setupUser('u-alloc-usdt-1', 'UsdtUser1');

    const wSalary = await createWallet(sid, { name: 'Ví lương', startAmount: 20_000_000 });
    const wUsdt = await createWallet(sid, {
      name: 'Binance USDT',
      currency: 'USDT',
      kind: 'investment',
      startAmount: 0,
    });
    const kCrypto = await createKind(sid, 'Crypto');

    const plan = await createPlan(sid, {
      name: 'Kế hoạch crypto',
      kinds: [{ targetType: 'category', targetId: kCrypto, targetBps: 10000, services: [{ walletId: wUsdt, bps: 10000 }] }],
    });

    const acceptRes = await postJson('/api/me/personal/allocation/accept', sid, {
      amount: 2_600_000,
      planId: plan.id,
      sourceWalletId: wSalary,
      lines: [
        {
          walletId: wUsdt,
          amount: 2_600_000,
          parts: [{ kindId: `category:${kCrypto}`, amount: 2_600_000 }],
        },
      ],
    });
    expect(acceptRes.status).toBe(200);
    const acceptBody = await json<AcceptResponse>(acceptRes);
    expect(acceptBody.created).toBe(1);
    const usdtItem = acceptBody.items[0]!;
    expect(usdtItem.draft?.amountReceived).toBeUndefined();

    // Confirm with empty body -> 422
    const confirmEmpty = await postJson(`/api/me/personal/planned/${usdtItem.id}/confirm`, sid, {});
    expect(confirmEmpty.status).toBe(422);

    // Confirm with body.entry missing amountReceived -> 422
    const confirmNoReceived = await postJson(`/api/me/personal/planned/${usdtItem.id}/confirm`, sid, {
      entry: {
        type: 'transfer',
        fromWalletId: wSalary,
        toWalletId: wUsdt,
        amountSent: 2_600_000,
        date: '2026-11-30',
      },
    });
    expect(confirmNoReceived.status).toBe(422);

    // Confirm with amountReceived -> 200, balances update, earmark shows as pending
    const confirmOk = await postJson(`/api/me/personal/planned/${usdtItem.id}/confirm`, sid, {
      entry: {
        type: 'transfer',
        fromWalletId: wSalary,
        toWalletId: wUsdt,
        amountSent: 2_600_000,
        amountReceived: 100_00, // 100.00 USDT
        date: '2026-11-30',
      },
    });
    expect(confirmOk.status).toBe(200);

    const walletsAfter = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    expect(walletsAfter.wallets.find((w) => w.id === wSalary)!.balance).toBe(17_400_000);
    expect(walletsAfter.wallets.find((w) => w.id === wUsdt)!.balance).toBe(100_00);

    const dist = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=kind', as(sid)),
    );
    const cryptoRow = dist.rows.find((r) => r.id === `category:${kCrypto}`)!;
    expect(cryptoRow.pending).toBe(2_600_000);
    expect(cryptoRow.vnd).toBe(2_600_000);
  });

  it('confirming alloc_suggestion directly creates no transaction', async () => {
    setVnDate('2026-11-30');
    const { sid, incomeCats } = await setupUser('u-alloc-sugg-conf', 'SuggConfUser');
    const salaryCat = incomeCats[0]!;

    const wSalary = await createWallet(sid, { name: 'Ví lương', startAmount: 10_000_000 });
    const wSavings = await createWallet(sid, { name: 'Tiết kiệm', startAmount: 0 });
    const kSavings = await createKind(sid, 'Tiết kiệm');
    await setWalletKind(sid, wSavings, kSavings);

    await createPlan(sid, {
      name: 'Kế hoạch',
      trigger: { categoryId: salaryCat.id, walletId: wSalary },
      kinds: [{ targetType: 'category', targetId: kSavings, targetBps: 10000, services: [{ walletId: wSavings, bps: 10000 }] }],
    });

    await postJson('/api/me/personal/transactions', sid, {
      type: 'income',
      walletId: wSalary,
      categoryId: salaryCat.id,
      amount: 5_000_000,
      date: '2026-11-30',
    });

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    const suggId = planned.items[0]!.id;

    const confirmRes = await postJson(`/api/me/personal/planned/${suggId}/confirm`, sid, {});
    expect(confirmRes.status).toBe(200);
    const body = await json<{ ok: boolean; transactionId: string | null }>(confirmRes);
    expect(body).toEqual({ ok: true, transactionId: null });
  });

  it('enforces personal switch-off (403/404) and second-account isolation (404) on accept and confirm', async () => {
    setVnDate('2026-11-30');
    const { sid: sidA } = await setupUser('u-alloc-priv-a', 'PrivA');
    const { sid: sidB } = await setupUser('u-alloc-priv-b', 'PrivB');
    const sidOff = await memberSid('u-alloc-priv-off', 'PrivOff');

    const wSalaryA = await createWallet(sidA, { name: 'Ví A', startAmount: 10_000_000 });
    const wDestA = await createWallet(sidA, { name: 'Tiết kiệm A', startAmount: 0 });
    const kSavA = await createKind(sidA, 'Tiết kiệm');
    await setWalletKind(sidA, wDestA, kSavA);

    const planA = await createPlan(sidA, {
      name: 'Plan A',
      kinds: [{ targetType: 'category', targetId: kSavA, targetBps: 10000, services: [{ walletId: wDestA, bps: 10000 }] }],
    });

    const wSalaryB = await createWallet(sidB, { name: 'Ví B', startAmount: 10_000_000 });
    const wDestB = await createWallet(sidB, { name: 'Tiết kiệm B', startAmount: 0 });
    const kSavB = await createKind(sidB, 'Tiết kiệm');
    await setWalletKind(sidB, wDestB, kSavB);

    const planB = await createPlan(sidB, {
      name: 'Plan B',
      kinds: [{ targetType: 'category', targetId: kSavB, targetBps: 10000, services: [{ walletId: wDestB, bps: 10000 }] }],
    });

    // User A accepts one transfer item
    const acceptA = await postJson('/api/me/personal/allocation/accept', sidA, {
      amount: 2_000_000,
      planId: planA.id,
      sourceWalletId: wSalaryA,
      lines: [
        {
          walletId: wDestA,
          amount: 2_000_000,
          parts: [{ kindId: `category:${kSavA}`, amount: 2_000_000 }],
        },
      ],
    });
    expect(acceptA.status).toBe(200);
    const itemA = (await json<AcceptResponse>(acceptA)).items[0]!;

    // Switch-off user -> 403 or 404 on accept and confirm
    const offAccept = await postJson('/api/me/personal/allocation/accept', sidOff, {
      amount: 1_000_000,
      planId: planA.id,
      sourceWalletId: wSalaryA,
      lines: [],
    });
    expect([403, 404]).toContain(offAccept.status);

    const offConfirm = await postJson(`/api/me/personal/planned/${itemA.id}/confirm`, sidOff, {});
    expect([403, 404]).toContain(offConfirm.status);

    // Second user B cannot accept using A's plan, source wallet, or destination wallet -> 404
    const crossPlan = await postJson('/api/me/personal/allocation/accept', sidB, {
      amount: 1_000_000,
      planId: planA.id,
      sourceWalletId: wSalaryB,
      lines: [{ walletId: wDestB, amount: 1_000_000, parts: [] }],
    });
    expect(crossPlan.status).toBe(404);

    const crossSource = await postJson('/api/me/personal/allocation/accept', sidB, {
      amount: 1_000_000,
      planId: planB.id,
      sourceWalletId: wSalaryA,
      lines: [{ walletId: wDestB, amount: 1_000_000, parts: [] }],
    });
    expect(crossSource.status).toBe(404);

    const crossDest = await postJson('/api/me/personal/allocation/accept', sidB, {
      amount: 1_000_000,
      planId: planB.id,
      sourceWalletId: wSalaryB,
      lines: [{ walletId: wDestA, amount: 1_000_000, parts: [] }],
    });
    expect(crossDest.status).toBe(404);

    // Second user B cannot confirm A's alloc_transfer -> 404
    const crossConfirm = await postJson(`/api/me/personal/planned/${itemA.id}/confirm`, sidB, {});
    expect(crossConfirm.status).toBe(404);
  });
});
