import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AllocPlanInput,
  AllocPlanResponse,
  BreakdownResponse,
  CategoriesResponse,
  DistributionResponse,
  SuggestRequest,
  SuggestResponse,
  WalletDetailResponse,
} from '@cc/core';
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
  return { sid };
}

/**
 * A kind is a Đầu tư sub-category (spec §11b). An allocation read seeds Đầu tư and its five
 * sub-categories; other names are created under it through the categories API.
 */
async function createKind(sid: string, name: string): Promise<string> {
  expect((await call('/api/me/personal/allocation/plans', as(sid))).status).toBe(200);
  const cats = (
    await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
  ).categories;
  const parent = cats.find((c) => c.systemKey === 'invest')!;
  expect(parent).toBeDefined();
  const found = cats.find((c) => c.parentId === parent.id && c.name === name);
  if (found) return found.id;
  const res = await postJson('/api/me/personal/categories', sid, {
    type: 'expense',
    name,
    icon: 'tag',
    parentId: parent.id,
  });
  expect(res.status).toBe(201);
  return (await json<{ category: { id: string } }>(res)).category.id;
}

async function createAsset(
  sid: string,
  input: { name: string; unit: string; groupName: string; decimals?: number },
): Promise<string> {
  const res = await postJson('/api/me/personal/assets', sid, {
    name: input.name,
    unit: input.unit,
    groupName: input.groupName,
    decimals: input.decimals ?? 2,
  });
  expect(res.status).toBe(201);
  const body = await json<{ asset: { id: string } }>(res);
  return body.asset.id;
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

/** Money recorded in a kind's sub-category: an expense into it counts as put in (A17). */
async function putInKind(sid: string, walletId: string, kindId: string, amount: number) {
  const res = await postJson('/api/me/personal/transactions', sid, {
    type: 'expense',
    walletId,
    amount,
    categoryId: kindId,
    date: '2026-11-05',
  });
  expect(res.status).toBe(201);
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

describe('personal allocation distribution, breakdown and live suggestion', () => {
  it('returns distribution matching holdings at cost + money recorded in the sub-category, by=wallet sums equal by=kind sums, lists unrated wallets, and handles no plan', async () => {
    setVnDate('2026-11-30');
    const { sid } = await setupUser('u-dist-1', 'DistUser');

    // Everyday spending wallet without kind -> excluded from distribution
    await createWallet(sid, { name: 'Ví chi tiêu', startAmount: 15_000_000 });

    // Everyday savings wallet: 20M recorded in the "Tiết kiệm" sub-category -> 20M
    const wSavings = await createWallet(sid, { name: 'Tiết kiệm bank', startAmount: 20_000_000 });
    const kSavings = await createKind(sid, 'Tiết kiệm');
    await setWalletKind(sid, wSavings, kSavings);
    await putInKind(sid, wSavings, kSavings, 20_000_000);

    // Investment wallet SSI with 25M start -> buy 20M of VNM (Cổ phiếu), leaving 5M waitingToInvest
    const wSsi = await createWallet(sid, {
      name: 'SSI',
      kind: 'investment',
      startAmount: 25_000_000,
    });
    const aVnm = await createAsset(sid, {
      name: 'VNM',
      unit: 'cp',
      groupName: 'Cổ phiếu',
      decimals: 0,
    });
    const buyVnm = await postJson('/api/me/personal/transactions', sid, {
      type: 'buy',
      walletId: wSsi,
      assetId: aVnm,
      quantity: 200,
      amount: 20_000_000,
      date: '2026-11-10',
    });
    expect(buyVnm.status).toBe(201);

    // Unrated USDT wallet -> appears in unrated and excluded from rows
    const wUnrated = await createWallet(sid, {
      name: 'Binance USDT',
      currency: 'USDT',
      kind: 'investment',
      startAmount: 0,
    });
    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const incomeCat = cats.find((c) => c.type === 'income')!;
    const incRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'income',
      walletId: wUnrated,
      amount: 100_000,
      categoryId: incomeCat.id,
      date: '2026-11-12',
    });
    expect(incRes.status).toBe(201);

    // No plan yet -> plan: null, targetPct: null, gap: null
    const byKindRes = await call('/api/me/personal/allocation/distribution?by=kind', as(sid));
    expect(byKindRes.status).toBe(200);
    const byKind = await json<DistributionResponse>(byKindRes);

    expect(byKind.plan).toBeNull();
    expect(byKind.waitingSuggestionId).toBeNull();
    expect(byKind.waitingToInvest).toBe(5_000_000);
    expect(byKind.unrated).toEqual([
      { walletId: wUnrated, name: 'Binance USDT', currency: 'USDT' },
    ]);

    expect(byKind.rows).toHaveLength(2);
    for (const row of byKind.rows) {
      expect(row.targetPct).toBeNull();
      expect(row.gap).toBeNull();
      expect(row.pending).toBe(0);
    }
    const kindSum = byKind.rows.reduce((s, r) => s + r.vnd, 0);
    expect(kindSum).toBe(40_000_000);

    // by=wallet sums equal by=kind sums
    const byWalletRes = await call('/api/me/personal/allocation/distribution?by=wallet', as(sid));
    expect(byWalletRes.status).toBe(200);
    const byWallet = await json<DistributionResponse>(byWalletRes);
    const walletSum = byWallet.rows.reduce((s, r) => s + r.vnd, 0);
    expect(walletSum).toBe(kindSum);
    expect(byWallet.waitingToInvest).toBe(5_000_000);

    // Breakdown by kindId and by walletId
    const stockRow = byKind.rows.find((r) => r.name === 'Cổ phiếu')!;
    const bkKindRes = await call(
      `/api/me/personal/allocation/breakdown?kindId=${stockRow.id}`,
      as(sid),
    );
    expect(bkKindRes.status).toBe(200);
    const bkKind = await json<BreakdownResponse>(bkKindRes);
    expect(bkKind.byWallet).toEqual([
      expect.objectContaining({ walletId: wSsi, name: 'SSI', vnd: 20_000_000, pending: 0 }),
    ]);
    expect(bkKind.byAsset).toEqual([
      expect.objectContaining({ assetId: aVnm, name: 'VNM', walletId: wSsi, vnd: 20_000_000 }),
    ]);

    const bkWalletRes = await call(
      `/api/me/personal/allocation/breakdown?walletId=${wSsi}`,
      as(sid),
    );
    expect(bkWalletRes.status).toBe(200);
    const bkWallet = await json<BreakdownResponse>(bkWalletRes);
    expect(bkWallet.byWallet.reduce((s, r) => s + r.vnd, 0)).toBe(25_000_000);
    expect(bkWallet.byAsset).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ assetId: aVnm, name: 'VNM', vnd: 20_000_000 }),
        expect.objectContaining({ assetId: null, vnd: 5_000_000 }),
      ]),
    );
  });

  it('computes owner-case suggestion (10M and 1M) matching Task 2 exact numbers', async () => {
    setVnDate('2026-11-30');
    const { sid } = await setupUser('u-owner-case', 'Owner');

    // Held: Tiết kiệm 20M, Crypto 60M, Cổ phiếu 20M (total 100M)
    const wSav = await createWallet(sid, { name: 'Tiết kiệm', startAmount: 20_000_000 });
    const wCry = await createWallet(sid, {
      name: 'Binance',
      kind: 'investment',
      startAmount: 60_000_000,
    });
    const wStk = await createWallet(sid, {
      name: 'SSI',
      kind: 'investment',
      startAmount: 20_000_000,
    });

    const aBtc = await createAsset(sid, {
      name: 'Bitcoin',
      unit: 'BTC',
      groupName: 'Crypto',
      decimals: 8,
    });
    const aVnm = await createAsset(sid, {
      name: 'VNM',
      unit: 'cp',
      groupName: 'Cổ phiếu',
      decimals: 0,
    });

    expect(
      (
        await postJson('/api/me/personal/transactions', sid, {
          type: 'buy',
          walletId: wCry,
          assetId: aBtc,
          quantity: 100_000_000,
          amount: 60_000_000,
          date: '2026-11-01',
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await postJson('/api/me/personal/transactions', sid, {
          type: 'buy',
          walletId: wStk,
          assetId: aVnm,
          quantity: 200,
          amount: 20_000_000,
          date: '2026-11-01',
        })
      ).status,
    ).toBe(201);

    const kCry = await createKind(sid, 'Crypto');
    const kStk = await createKind(sid, 'Cổ phiếu');
    const kSav = await createKind(sid, 'Tiết kiệm');
    await setWalletKind(sid, wSav, kSav);
    await putInKind(sid, wSav, kSav, 20_000_000);

    await createPlan(sid, {
      name: 'Kế hoạch chính',
      leanPreset: 'normal',
      roundStep: 10_000,
      kinds: [
        { kindId: kSav, targetBps: 5000, services: [{ walletId: wSav, bps: 10000 }] },
        { kindId: kCry, targetBps: 3000, services: [{ walletId: wCry, bps: 10000 }] },
        { kindId: kStk, targetBps: 2000, services: [{ walletId: wStk, bps: 10000 }] },
      ],
    });

    // Distribution with plan shows targetPct and signed gap
    const dist = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=kind', as(sid)),
    );
    expect(dist.plan?.name).toBe('Kế hoạch chính');
    const savDist = dist.rows.find((r) => r.id === kSav)!;
    const cryDist = dist.rows.find((r) => r.id === kCry)!;
    const stkDist = dist.rows.find((r) => r.id === kStk)!;
    expect(savDist).toMatchObject({ vnd: 20_000_000, pct: 20, targetPct: 50, gap: -30_000_000 });
    expect(cryDist).toMatchObject({ vnd: 60_000_000, pct: 60, targetPct: 30, gap: 30_000_000 });
    expect(stkDist).toMatchObject({ vnd: 20_000_000, pct: 20, targetPct: 20, gap: 0 });

    // Owner case 10M -> [7_810_000, 940_000, 1_250_000]
    const res10 = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 10_000_000,
    } satisfies SuggestRequest);
    expect(res10.status).toBe(200);
    const sug10 = await json<SuggestResponse>(res10);
    expect(sug10.total).toBe(10_000_000);
    expect(sug10.billsWindowEnd).toBe('2026-12-30');
    expect(sug10.lines.find((l) => l.kindId === kSav)?.amount).toBe(7_810_000);
    expect(sug10.lines.find((l) => l.kindId === kCry)?.amount).toBe(940_000);
    expect(sug10.lines.find((l) => l.kindId === kStk)?.amount).toBe(1_250_000);

    // Owner case 1M -> [780_000, 90_000, 130_000]
    const res1 = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 1_000_000,
    } satisfies SuggestRequest);
    expect(res1.status).toBe(200);
    const sug1 = await json<SuggestResponse>(res1);
    expect(sug1.total).toBe(1_000_000);
    expect(sug1.lines.find((l) => l.kindId === kSav)?.amount).toBe(780_000);
    expect(sug1.lines.find((l) => l.kindId === kCry)?.amount).toBe(90_000);
    expect(sug1.lines.find((l) => l.kindId === kStk)?.amount).toBe(130_000);

    // AllocLockError -> 409 with { diff }
    const lockedRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 1_000_000,
      locks: {
        [`split:${kSav}:${wSav}`]: 500_000,
        [`split:${kCry}:${wCry}`]: 400_000,
        [`split:${kStk}:${wStk}`]: 300_000,
      },
    } satisfies SuggestRequest);
    expect(lockedRes.status).toBe(409);
    const lockedBody = await json<{ diff: number }>(lockedRes);
    expect(lockedBody.diff).toBe(200_000);
  });

  it('skips an archived wallet in a plan with not_in_plan and never returns 500 (Review Focus 1)', async () => {
    setVnDate('2026-11-30');
    const userId = 'u-archived-plan';
    const { sid } = await setupUser(userId, 'Archived');

    const wActive = await createWallet(sid, { name: 'VPS', startAmount: 10_000_000 });
    const wArchived = await createWallet(sid, { name: 'Old Broker', startAmount: 5_000_000 });
    const wFixedArchived = await createWallet(sid, { name: 'Old Loan', startAmount: 0 });
    const kStk = await createKind(sid, 'Cổ phiếu');
    await setWalletKind(sid, wActive, kStk);
    await setWalletKind(sid, wArchived, kStk);

    await createPlan(sid, {
      name: 'With Archived',
      leanPreset: 'none',
      roundStep: 10_000,
      fixed: [{ walletId: wFixedArchived, amount: 2_000_000 }],
      kinds: [
        {
          kindId: kStk,
          targetBps: 10000,
          services: [
            { walletId: wActive, bps: 5000 },
            { walletId: wArchived, bps: 5000 },
          ],
        },
      ],
    });

    // Archive wArchived and wFixedArchived
    const now = '2026-11-30T00:00:00.000Z';
    await env.DB.prepare(
      'UPDATE personal_wallet_settings SET archived_at = ? WHERE wallet_id IN (?, ?)',
    )
      .bind(now, wArchived, wFixedArchived)
      .run();

    // Distribution still succeeds and skips archived wallets
    const distRes = await call('/api/me/personal/allocation/distribution?by=wallet', as(sid));
    expect(distRes.status).toBe(200);
    const dist = await json<DistributionResponse>(distRes);
    expect(dist.rows.map((r) => r.id)).toEqual([wActive]);

    // Suggest succeeds (200), skips archived wallets with 'not_in_plan', total === amount
    const sugRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 10_000_000,
    } satisfies SuggestRequest);
    expect(sugRes.status).toBe(200);
    const sug = await json<SuggestResponse>(sugRes);
    expect(sug.total).toBe(10_000_000);

    const archivedSvcLine = sug.lines.find((l) => l.walletId === wArchived);
    expect(archivedSvcLine).toMatchObject({ amount: 0, reason: 'not_in_plan' });

    const archivedFixedLine = sug.lines.find((l) => l.walletId === wFixedArchived);
    expect(archivedFixedLine).toMatchObject({ amount: 0, reason: 'not_in_plan' });

    const activeLine = sug.lines.find((l) => l.walletId === wActive);
    expect(activeLine?.amount).toBe(10_000_000);
    expect(sug.transfers).toEqual([
      { walletId: wActive, amount: 10_000_000, parts: [{ kindId: kStk, amount: 10_000_000 }] },
    ]);
  });

  it('folds recurring bills, recurring buys, and fixed-line-to-plan-kind into suggestion', async () => {
    setVnDate('2026-11-30');
    const userId = 'u-rec-sug';
    const { sid } = await setupUser(userId, 'RecUser');

    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 50_000_000 });
    const wSav = await createWallet(sid, { name: 'Tiết kiệm', startAmount: 10_000_000 });
    const wSsi = await createWallet(sid, {
      name: 'SSI',
      kind: 'investment',
      startAmount: 0,
    });

    const aEtf = await createAsset(sid, {
      name: 'E1VFVN30',
      unit: 'ccq',
      groupName: 'ETF',
      decimals: 2,
    });
    const kEtf = await createKind(sid, 'ETF');
    const kSav = await createKind(sid, 'Tiết kiệm');
    await setWalletKind(sid, wSav, kSav);

    // Seed active recurring rules:
    // 1. Trigger income rule on 28th of every month -> next trigger after 2026-11-30 is 2026-12-28
    // 2. Expense rule (bill) on salary wallet on 15th: 2_000_000
    // 3. Buy rule for ETF on SSI on 10th: 3_000_000
    const now = '2026-11-30T00:00:00.000Z';
    const insertRule = async (
      id: string,
      type: 'expense' | 'income' | 'transfer' | 'buy',
      draft: object,
      schedule: object,
    ) => {
      await env.DB.prepare(
        `INSERT INTO personal_recurring_rules
          (id, user_id, type, draft, schedule, ask_me, status, next_due_on, last_confirmed_on, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, 'active', '2026-12-10', '2026-11-01', ?, ?)`,
      )
        .bind(id, userId, type, JSON.stringify(draft), JSON.stringify(schedule), now, now)
        .run();
    };

    await insertRule(
      'rule-salary',
      'income',
      { type: 'income', walletId: wSalary, amount: 50_000_000, tags: [], note: 'Lương' },
      { unit: 'month', every: 1, monthDay: 28, startDate: '2026-01-28', end: { kind: 'never' } },
    );
    await insertRule(
      'rule-bill',
      'expense',
      { type: 'expense', walletId: wSalary, amount: 2_000_000, tags: [], note: 'Tiền điện' },
      { unit: 'month', every: 1, monthDay: 15, startDate: '2026-01-15', end: { kind: 'never' } },
    );
    await insertRule(
      'rule-etf',
      'buy',
      { type: 'buy', walletId: wSsi, assetId: aEtf, amount: 3_000_000, tags: [], note: 'Mua ETF' },
      { unit: 'month', every: 1, monthDay: 10, startDate: '2026-01-10', end: { kind: 'never' } },
    );

    await createPlan(sid, {
      name: 'Payday',
      leanPreset: 'none',
      roundStep: 10_000,
      trigger: { ruleId: 'rule-salary', walletId: wSalary },
      kinds: [
        { kindId: kSav, targetBps: 5000, services: [{ walletId: wSav, bps: 10000 }] },
        { kindId: kEtf, targetBps: 5000, services: [{ walletId: wSsi, bps: 10000 }] },
      ],
    });

    // Amount 6_000_000 -> 2M bill -> 4M free -> 50/50 would be 2M each, but ETF has 3M recurring buy floor!
    // So ETF gets 3M (with advice current=3M, suggested=2M), Savings gets 1M.
    const sugRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 6_000_000,
    } satisfies SuggestRequest);
    expect(sugRes.status).toBe(200);
    const sug = await json<SuggestResponse>(sugRes);
    expect(sug.billsWindowEnd).toBe('2026-12-28');
    expect(sug.total).toBe(6_000_000);
    expect(sug.lines.find((l) => l.section === 'bills')?.amount).toBe(2_000_000);
    expect(sug.lines.find((l) => l.kindId === kEtf)?.amount).toBe(3_000_000);
    expect(sug.lines.find((l) => l.kindId === kSav)?.amount).toBe(1_000_000);
    expect(sug.advice).toEqual([
      { ruleId: 'rule-etf', kindId: kEtf, current: 3_000_000, suggested: 2_000_000 },
    ]);
  });

  it('adds fixed line amount to destination kind held before leaning and returns waitingSuggestionId in distribution', async () => {
    setVnDate('2026-11-30');
    const userId = 'u-fixed-held';
    const { sid } = await setupUser(userId, 'FixedHeld');

    const wSav = await createWallet(sid, { name: 'Tiết kiệm', startAmount: 10_000_000 });
    const wStk = await createWallet(sid, { name: 'Cổ phiếu', startAmount: 10_000_000 });
    const kSav = await createKind(sid, 'Tiết kiệm');
    const kStk = await createKind(sid, 'Cổ phiếu');
    await setWalletKind(sid, wSav, kSav);
    await setWalletKind(sid, wStk, kStk);
    await putInKind(sid, wSav, kSav, 10_000_000);
    await putInKind(sid, wStk, kStk, 10_000_000);

    // Both start at 10M held (50/50), target 50/50, normal lean.
    // Fixed line sends 20M to wSav (which belongs to kSav) -> effective held becomes kSav=30M, kStk=10M.
    // Remaining 10M splits leaning toward kStk (which is now behind kSav).
    await createPlan(sid, {
      name: 'FixedCountsTowardKind',
      leanPreset: 'normal',
      roundStep: 10_000,
      fixed: [{ walletId: wSav, amount: 20_000_000 }],
      kinds: [
        { kindId: kSav, targetBps: 5000, services: [{ walletId: wSav, bps: 10000 }] },
        { kindId: kStk, targetBps: 5000, services: [{ walletId: wStk, bps: 10000 }] },
      ],
    });

    const sugRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 30_000_000,
    } satisfies SuggestRequest);
    expect(sugRes.status).toBe(200);
    const sug = await json<SuggestResponse>(sugRes);
    expect(sug.total).toBe(30_000_000);
    const splitSav = sug.lines.find((l) => l.section === 'split' && l.kindId === kSav)!;
    const splitStk = sug.lines.find((l) => l.section === 'split' && l.kindId === kStk)!;
    // With kSav effective held 30M vs kStk 10M, kStk must get strictly more of the 10M split (7.5M vs 2.5M)
    expect(splitStk.amount).toBe(7_500_000);
    expect(splitSav.amount).toBe(2_500_000);

    // Waiting alloc_suggestion planned item shows up in distribution.waitingSuggestionId
    await env.DB.prepare(
      `INSERT INTO personal_planned_items
        (id, user_id, kind, ref_key, due_on, status, created_on)
       VALUES ('sug-item-1', ?, 'alloc_suggestion', 'plan:tx1', '2026-11-30', 'waiting', '2026-11-30')`,
    )
      .bind(userId)
      .run();

    const dist = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=kind', as(sid)),
    );
    expect(dist.waitingSuggestionId).toBe('sug-item-1');
  });

  it('uses at most 16 D1 statements including auth for suggest', async () => {
    setVnDate('2026-11-30');
    const { sid } = await setupUser('u-sug-qcount', 'QueryUser');

    const wSav = await createWallet(sid, { name: 'Tiết kiệm', startAmount: 20_000_000 });
    const kSav = await createKind(sid, 'Tiết kiệm');
    await setWalletKind(sid, wSav, kSav);
    await createPlan(sid, {
      name: 'Budgeted',
      kinds: [{ kindId: kSav, targetBps: 10000, services: [{ walletId: wSav, bps: 10000 }] }],
    });

    // Warm wallet cache with one GET /wallets call
    expect((await call('/api/me/personal/wallets', as(sid))).status).toBe(200);

    let totalQueries = 0;
    const origPrepare = env.DB.prepare.bind(env.DB);
    vi.spyOn(env.DB, 'prepare').mockImplementation((sql: string) => {
      totalQueries += 1;
      return origPrepare(sql);
    });

    const sugRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 5_000_000,
    } satisfies SuggestRequest);
    expect(sugRes.status).toBe(200);
    // 16 measured after spec 11b: +1 seeding Đầu tư (no-op read), +1 replaying every entry so
    // money recorded in a sub-category counts (A17). Well inside the 50-query rule.
    expect(totalQueries).toBeLessThanOrEqual(16);
  });

  it('returns 403 when personal switch is off and isolates second account with 404', async () => {
    const owner = await setupUser('u-run-iso-1', 'Owner');
    const other = await setupUser('u-run-iso-2', 'Other');

    const wOwner = await createWallet(owner.sid, { name: 'Owner Wallet', startAmount: 10_000_000 });
    const kOwner = await createKind(owner.sid, 'Tiết kiệm');
    await setWalletKind(owner.sid, wOwner, kOwner);
    const planOwner = await createPlan(owner.sid, {
      name: 'Owner Plan',
      kinds: [{ kindId: kOwner, targetBps: 10000, services: [{ walletId: wOwner, bps: 10000 }] }],
    });

    // Second account -> 404 on owner's kind, wallet, planId, sourceWalletId
    expect(
      (await call(`/api/me/personal/allocation/breakdown?kindId=${kOwner}`, as(other.sid))).status,
    ).toBe(404);
    expect(
      (await call(`/api/me/personal/allocation/breakdown?walletId=${wOwner}`, as(other.sid))).status,
    ).toBe(404);
    expect(
      (
        await postJson('/api/me/personal/allocation/suggest', other.sid, {
          amount: 1_000_000,
          planId: planOwner.id,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await postJson('/api/me/personal/allocation/suggest', other.sid, {
          amount: 1_000_000,
          sourceWalletId: wOwner,
        })
      ).status,
    ).toBe(404);

    // Switch off -> 403 on all 3 routes
    await switchOn('u-run-iso-1', 0);
    expect(
      (await call('/api/me/personal/allocation/distribution', as(owner.sid))).status,
    ).toBe(403);
    expect(
      (await call(`/api/me/personal/allocation/breakdown?kindId=${kOwner}`, as(owner.sid))).status,
    ).toBe(403);
    expect(
      (
        await postJson('/api/me/personal/allocation/suggest', owner.sid, {
          amount: 1_000_000,
        })
      ).status,
    ).toBe(403);
  });
});
