import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AcceptResponse,
  AllocPlanInput,
  AllocPlanResponse,
  AllocPlansResponse,
  AllocWalletsResponse,
  ContractLoanFundView,
  ContractLoanPlannerResponse,
  ContractLoanResponse,
  PlannedItemsResponse,
  SuggestResponse,
  WalletDetailResponse,
} from '@cc/core';
import { runAllocDayTriggers } from '../src/personal/allocationDayTrigger';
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

async function createWallet(
  sid: string,
  input: {
    name: string;
    currency?: string;
    startAmount?: number;
    startDate?: string;
  },
): Promise<string> {
  const res = await addWallet(sid, {
    name: input.name,
    currency: input.currency ?? 'VND',
    kind: 'everyday',
    startAmount: input.startAmount ?? 0,
    startDate: input.startDate ?? '2026-01-01',
  });
  expect(res.status).toBe(201);
  return (await json<WalletDetailResponse>(res)).wallet.id;
}

async function createKind(sid: string, name: string): Promise<string> {
  const res = await postJson('/api/me/personal/categories', sid, {
    type: 'expense',
    name,
    icon: 'tag',
    parentId: null,
  });
  expect(res.status).toBe(201);
  return (await json<{ category: { id: string } }>(res)).category.id;
}

function sampleLoanInput(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Techcombank – HĐ chính',
    lender: 'Techcombank',
    principal: 2_000_000_000,
    startDate: '2026-01-01',
    endDate: '2036-01-01',
    interest: { kind: 'monthly', day: 15 },
    principalMode: 'free',
    graceEnd: null,
    shortenOnPrepay: false,
    dayCount: 'skip_first',
    feeFreePerYear: 0,
    minPrepay: 0,
    paidBy: 'owner',
    fundWalletId: null,
    rates: [{ fromDate: '2026-01-01', partAMicro: 70_000, partBMicro: 25_000 }], // 9.5%
    fees: [],
    ...overrides,
  };
}

async function createLoan(sid: string, overrides: Record<string, unknown> = {}) {
  const res = await postJson('/api/me/personal/loans', sid, sampleLoanInput(overrides));
  expect(res.status).toBe(201);
  return (await json<ContractLoanResponse>(res)).loan;
}

async function createPlan(sid: string, input: AllocPlanInput) {
  const res = await postJson('/api/me/personal/allocation/plans', sid, input);
  expect(res.status).toBe(201);
  return (await json<AllocPlanResponse>(res)).plan;
}

async function addTx(
  sid: string,
  body: Record<string, unknown>,
) {
  const res = await postJson('/api/me/personal/transactions', sid, body);
  expect(res.status).toBe(201);
  return res;
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rule_tags').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rules').run();
  await env.DB.prepare('DELETE FROM personal_wallet_rates').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_day_triggers').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_services').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_lines').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plans').run();
  await env.DB.prepare('DELETE FROM personal_alloc_wallets').run();
  await env.DB.prepare('DELETE FROM personal_loan_planner').run();
  await env.DB.prepare('DELETE FROM personal_loan_fund_settings').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_part_defaults').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_figures').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_payments').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_fees').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_rates').run();
  await env.DB.prepare('DELETE FROM personal_contract_loans').run();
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

describe('personal contract loan planner, cover and #122 hook', () => {
  it('spare months come from recorded income and spending, loan payments left out', async () => {
    setVnDate('2026-12-02');
    const userId = 'u-lp-spare';
    const { sid } = await setupUser(userId, 'Owner');
    const wMain = await createWallet(sid, { name: 'Bank', startAmount: 500_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 100_000_000 });
    const loan = await createLoan(sid, { fundWalletId: wHouse });

    const incomeCat = `${userId}:salary`;
    const expenseCat = `${userId}:food`;

    // 4 complete months: 2026-08..2026-11
    // Net spare: Aug=20M, Sep=30M, Oct=25M, Nov=35M -> sorted [20, 25, 30, 35], lower middle = 25M
    const months = [
      { ym: '2026-08', inc: 50_000_000, exp: 30_000_000 },
      { ym: '2026-09', inc: 60_000_000, exp: 30_000_000 },
      { ym: '2026-10', inc: 55_000_000, exp: 30_000_000 },
      { ym: '2026-11', inc: 65_000_000, exp: 30_000_000 },
    ];
    for (const m of months) {
      await addTx(sid, {
        type: 'income',
        walletId: wMain,
        amount: m.inc,
        categoryId: incomeCat,
        date: `${m.ym}-05`,
      });
      await addTx(sid, {
        type: 'expense',
        walletId: wMain,
        amount: m.exp,
        categoryId: expenseCat,
        date: `${m.ym}-10`,
      });
    }

    // Must be excluded: transfer between wallets
    await addTx(sid, {
      type: 'transfer',
      fromWalletId: wMain,
      toWalletId: wHouse,
      amountSent: 10_000_000,
      date: '2026-10-12',
    });

    // Must be excluded: expense with excludeFromReports = true
    await addTx(sid, {
      type: 'expense',
      walletId: wMain,
      amount: 12_000_000,
      categoryId: expenseCat,
      date: '2026-10-14',
      excludeFromReports: true,
    });

    // Must be excluded: loan interest payment even with excludeFromReports = false
    const payRes = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'interest',
      amount: 15_000_000,
      date: '2026-10-15',
      source: 'wallet',
      walletId: wHouse,
      categoryId: expenseCat,
      excludeFromReports: false,
    });
    expect(payRes.status).toBe(201);

    // Must be excluded: incomplete current month (2026-12)
    await addTx(sid, {
      type: 'income',
      walletId: wMain,
      amount: 99_000_000,
      categoryId: incomeCat,
      date: '2026-12-01',
    });

    const res = await call('/api/me/personal/loans/planner', as(sid));
    expect(res.status).toBe(200);
    const body = await json<ContractLoanPlannerResponse>(res);

    expect(body.spare.weak).toBe(false);
    expect(body.spare.months).toEqual([
      { month: '2026-08', income: 50_000_000, spending: 30_000_000 },
      { month: '2026-09', income: 60_000_000, spending: 30_000_000 },
      { month: '2026-10', income: 55_000_000, spending: 30_000_000 },
      { month: '2026-11', income: 65_000_000, spending: 30_000_000 },
    ]);
    expect(body.spare.basedOn).toEqual(['2026-08', '2026-09', '2026-10', '2026-11']);
    expect(body.spare.amount).toBe(25_000_000);
    expect(body.available).toBe(25_000_000);
    expect(body.fundingMode).toBe('off_top');
    expect(body.plans.map((p) => p.key)).toEqual(['contract', 'comfortable', 'fastest']);
  });

  it('weak estimate disables plans until an override is set', async () => {
    setVnDate('2026-12-02');
    const userId = 'u-lp-weak';
    const { sid } = await setupUser(userId, 'Owner');
    const wMain = await createWallet(sid, { name: 'Bank', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    await createLoan(sid, { fundWalletId: wHouse });

    // Only 2 complete months
    for (const ym of ['2026-10', '2026-11']) {
      await addTx(sid, {
        type: 'income',
        walletId: wMain,
        amount: 50_000_000,
        categoryId: `${userId}:salary`,
        date: `${ym}-05`,
      });
      await addTx(sid, {
        type: 'expense',
        walletId: wMain,
        amount: 20_000_000,
        categoryId: `${userId}:food`,
        date: `${ym}-10`,
      });
    }

    const res1 = await call('/api/me/personal/loans/planner', as(sid));
    expect(res1.status).toBe(200);
    const body1 = await json<ContractLoanPlannerResponse>(res1);
    expect(body1.spare.weak).toBe(true);
    expect(body1.spare.amount).toBeNull();
    expect(body1.plans).toEqual([]);

    // Cannot adopt while weak without override
    const badAdopt = await postJson('/api/me/personal/loans/planner/adopt', sid, {
      plan: 'comfortable',
    });
    expect(badAdopt.status).toBe(422);

    // Setting spareOverride enables plans
    const putRes = await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { spareOverride: 20_000_000 },
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const body2 = await json<ContractLoanPlannerResponse>(putRes);
    expect(body2.spare.weak).toBe(true);
    expect(body2.spare.amount).toBe(20_000_000);
    expect(body2.available).toBe(20_000_000);
    expect(body2.plans.map((p) => p.key)).toEqual(['contract', 'comfortable', 'fastest']);
  });

  it('adopt comfortable writes one fixed line of 8_000_000 into the current plan; adopting fastest updates the same line', async () => {
    setVnDate('2026-12-02');
    const { sid } = await setupUser('u-lp-adopt', 'Owner');
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    const wOther = await createWallet(sid, { name: 'Tiết kiệm' });
    const kEtf = await createKind(sid, 'ETF');
    await createLoan(sid, { fundWalletId: wHouse });

    // Off-top plan with one other fixed line of 4_000_000
    await createPlan(sid, {
      name: 'Kế hoạch chính',
      fixed: [{ walletId: wOther, amount: 4_000_000 }],
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });

    // spareOverride = 22M, margin = 2M -> available = 22M - 2M - 4M = 16M
    const putRes = await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { spareOverride: 22_000_000, margin: 2_000_000 },
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const planner = await json<ContractLoanPlannerResponse>(putRes);
    expect(planner.fundingMode).toBe('off_top');
    expect(planner.available).toBe(16_000_000);
    expect(planner.plans.find((p) => p.key === 'comfortable')?.monthlyExtra).toBe(8_000_000);
    expect(planner.plans.find((p) => p.key === 'fastest')?.monthlyExtra).toBe(16_000_000);

    // Adopt comfortable -> writes one fixed line of 8_000_000 for wHouse
    const adopt1 = await postJson('/api/me/personal/loans/planner/adopt', sid, {
      plan: 'comfortable',
    });
    expect(adopt1.status).toBe(200);
    const adopted1 = await json<ContractLoanPlannerResponse>(adopt1);
    expect(adopted1.adopted).toBe('comfortable');

    const plans1 = (
      await json<AllocPlansResponse>(await call('/api/me/personal/allocation/plans', as(sid)))
    ).plans;
    const current1 = plans1.find((p) => p.isCurrent)!;
    expect(current1.fixed).toHaveLength(2);
    const houseLine1 = current1.fixed.find((f) => f.walletId === wHouse);
    expect(houseLine1).toBeDefined();
    expect(houseLine1!.amount).toBe(8_000_000);

    // Adopt fastest -> updates the SAME line to 16_000_000 (does not add a third fixed line)
    const adopt2 = await postJson('/api/me/personal/loans/planner/adopt', sid, {
      plan: 'fastest',
    });
    expect(adopt2.status).toBe(200);
    const adopted2 = await json<ContractLoanPlannerResponse>(adopt2);
    expect(adopted2.adopted).toBe('fastest');
    expect(adopted2.available).toBe(16_000_000);

    const plans2 = (
      await json<AllocPlansResponse>(await call('/api/me/personal/allocation/plans', as(sid)))
    ).plans;
    const current2 = plans2.find((p) => p.isCurrent)!;
    expect(current2.fixed).toHaveLength(2);
    const houseLine2 = current2.fixed.find((f) => f.walletId === wHouse);
    expect(houseLine2).toBeDefined();
    expect(houseLine2!.id).toBe(houseLine1!.id);
    expect(houseLine2!.amount).toBe(16_000_000);

    // Share mode: house fund is a 40% percentage line -> adopt writes nothing to the plan
    const sharePlan = await createPlan(sid, {
      name: 'Kế hoạch chia %',
      kinds: [
        { targetType: 'wallet', targetId: wHouse, targetBps: 4000 },
        { targetType: 'category', targetId: kEtf, targetBps: 6000 },
      ],
    });
    const sw = await postJson(`/api/me/personal/allocation/plans/${sharePlan.id}/current`, sid, {});
    expect(sw.status).toBe(200);

    const shareGet = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    expect(shareGet.fundingMode).toBe('share');
    expect(shareGet.available).toBe(8_000_000); // 40% of (22M - 2M)

    const adoptShare = await postJson('/api/me/personal/loans/planner/adopt', sid, {
      plan: 'comfortable',
    });
    expect(adoptShare.status).toBe(200);

    const plansAfterShare = (
      await json<AllocPlansResponse>(await call('/api/me/personal/allocation/plans', as(sid)))
    ).plans;
    const currentShare = plansAfterShare.find((p) => p.id === sharePlan.id)!;
    expect(currentShare.fixed).toEqual([]);
    // Old off-top fixed line was deleted atomically when switching to share mode
    const oldOffTopPlan = plansAfterShare.find((p) => p.id === current1.id)!;
    expect(oldOffTopPlan.fixed.find((f) => f.id === houseLine1!.id)).toBeUndefined();
    expect(oldOffTopPlan.fixed).toHaveLength(1);
  });

  it('suggestion uses the loan cover as the fund target and allocationSuggest is unchanged', async () => {
    setVnDate('2026-06-01');
    const { sid } = await setupUser('u-lp-hook', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 500_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 50_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    // Stored alloc wallet row with completely different settings — must be overridden at read time, not mutated
    const setFundRes = await postJson(
      `/api/me/personal/allocation/wallets/${wHouse}`,
      sid,
      { fund: { target: 1_000_000, targetCurrency: 'VND', dueMmdd: '12-31', priority: false } },
      'PUT',
    );
    expect(setFundRes.status).toBe(200);

    await createLoan(sid, { fundWalletId: wHouse });

    await createPlan(sid, {
      name: 'Kế hoạch',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });

    const fundRes = await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid));
    expect(fundRes.status).toBe(200);
    const fund = await json<ContractLoanFundView>(fundRes);
    expect(fund.coverMonths).toBe(12);
    expect(fund.stressMicro).toBe(20_000);
    expect(fund.collected).toBe(0);
    expect(fund.target).toBe(fund.cover);
    expect(fund.have).toBe(50_000_000);
    expect(fund.cover).toBeGreaterThan(50_000_000);

    const suggestRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 400_000_000,
      sourceWalletId: wSalary,
    });
    expect(suggestRes.status).toBe(200);
    const suggest = await json<SuggestResponse>(suggestRes);

    const priLine = suggest.lines.find(
      (l) => l.reason === 'priority_fund' && l.walletId === wHouse,
    );
    expect(priLine).toBeDefined();
    expect(priLine!.amount).toBe(fund.cover - fund.have);

    // Stored personal_alloc_wallets row stays untouched
    const allocWallets = (
      await json<AllocWalletsResponse>(await call('/api/me/personal/allocation/wallets', as(sid)))
    ).wallets;
    const stored = allocWallets.find((w) => w.walletId === wHouse);
    expect(stored?.fund).toEqual({
      target: 1_000_000,
      targetCurrency: 'VND',
      dueMmdd: '12-31',
      priority: false,
    });
  });

  it('collected principal is added to the target, ignores cover top-ups, and is unaffected by later plan edits', async () => {
    setVnDate('2026-06-01');
    const userId = 'u-lp-collected';
    const { sid } = await setupUser(userId, 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 500_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 250_000_000 });
    const kEtf = await createKind(sid, 'ETF');
    const loan = await createLoan(sid, { fundWalletId: wHouse });

    const plan = await createPlan(sid, {
      name: 'Kế hoạch',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });

    await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { spareOverride: 16_000_000, margin: 0 },
      'PUT',
    );
    const adoptRes = await postJson('/api/me/personal/loans/planner/adopt', sid, {
      plan: 'comfortable',
    });
    expect(adoptRes.status).toBe(200);

    const plansNow = (
      await json<AllocPlansResponse>(await call('/api/me/personal/allocation/plans', as(sid)))
    ).plans;
    const adoptedLine = plansNow[0]!.fixed.find((f) => f.walletId === wHouse)!;
    expect(adoptedLine).toBeDefined();
    expect(adoptedLine.amount).toBe(8_000_000);

    const beforeFund = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    expect(beforeFund.collected).toBe(0);
    expect(beforeFund.target).toBe(beforeFund.cover);

    // Accept and confirm an alloc_transfer into wHouse combining:
    // - 8_000_000 from the adopted fixed line (counts)
    // - 5_000_000 priority-fund cover top-up (must NOT count)
    const acceptRes = await postJson('/api/me/personal/allocation/accept', sid, {
      amount: 13_000_000,
      planId: plan.id,
      sourceWalletId: wSalary,
      lines: [
        {
          walletId: wHouse,
          amount: 13_000_000,
          parts: [
            { kindId: null, amount: 8_000_000, lineId: adoptedLine.id, reason: 'fixed' },
            { kindId: null, amount: 5_000_000, reason: 'priority_fund' },
          ],
        },
      ],
    });
    expect(acceptRes.status).toBe(200);
    const accepted = await json<AcceptResponse>(acceptRes);
    expect(accepted.items).toHaveLength(1);

    const confirmRes = await postJson(
      `/api/me/personal/planned/${accepted.items[0]!.id}/confirm`,
      sid,
      {},
    );
    expect(confirmRes.status).toBe(200);

    // Only the 8_000_000 adopted extra line is collected; the 5_000_000 cover top-up is not counted
    const afterFund = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    expect(afterFund.collected).toBe(8_000_000);
    expect(afterFund.target).toBe(afterFund.cover + 8_000_000);

    // Changing the adopted line's amount later (e.g. lowering to 4_000_000) does NOT change already-collected 8_000_000
    await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { comfortablePct: 25 },
      'PUT',
    );
    const reAdoptRes = await postJson('/api/me/personal/loans/planner/adopt', sid, {
      plan: 'comfortable',
    });
    expect(reAdoptRes.status).toBe(200);

    const afterEditFund = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    expect(afterEditFund.collected).toBe(8_000_000);
    expect(afterEditFund.target).toBe(afterEditFund.cover + 8_000_000);

    // Recording a principal payment on a later date clears collected
    setVnDate('2026-06-15');
    const payRes = await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'principal',
      amount: 8_000_000,
      date: '2026-06-15',
      source: 'wallet',
      walletId: wHouse,
      categoryId: `${userId}:food`,
      excludeFromReports: true,
    });
    expect(payRes.status).toBe(201);

    const paidFund = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    expect(paidFund.collected).toBe(0);
    expect(paidFund.target).toBe(paidFund.cover);
  });

  it('stress and months are editable and change the target', async () => {
    setVnDate('2026-06-01');
    const { sid } = await setupUser('u-lp-fund-edit', 'Owner');
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 10_000_000 });
    await createLoan(sid, { fundWalletId: wHouse });

    const def = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    expect(def.coverMonths).toBe(12);
    expect(def.stressMicro).toBe(20_000);

    const lowerRes = await postJson(
      `/api/me/personal/loans/funds/${wHouse}`,
      sid,
      { coverMonths: 6, stressMicro: 0 },
      'PUT',
    );
    expect(lowerRes.status).toBe(200);
    const lower = await json<ContractLoanFundView>(lowerRes);
    expect(lower.coverMonths).toBe(6);
    expect(lower.stressMicro).toBe(0);
    expect(lower.cover).toBeLessThan(def.cover);
    expect(lower.target).toBe(lower.cover);

    const higherRes = await postJson(
      `/api/me/personal/loans/funds/${wHouse}`,
      sid,
      { coverMonths: 12, stressMicro: 40_000 },
      'PUT',
    );
    expect(higherRes.status).toBe(200);
    const higher = await json<ContractLoanFundView>(higherRes);
    expect(higher.coverMonths).toBe(12);
    expect(higher.stressMicro).toBe(40_000);
    expect(higher.cover).toBeGreaterThan(def.cover);

    // coverMonths < 1 is rejected with 422
    const badMonths = await postJson(
      `/api/me/personal/loans/funds/${wHouse}`,
      sid,
      { coverMonths: 0 },
      'PUT',
    );
    expect(badMonths.status).toBe(422);

    // Wallet with no linked loan is rejected with 422
    const wUnlinked = await createWallet(sid, { name: 'Ví khác' });
    const badWallet = await postJson(
      `/api/me/personal/loans/funds/${wUnlinked}`,
      sid,
      { coverMonths: 6 },
      'PUT',
    );
    expect(badWallet.status).toBe(422);
  });

  it("wife's loan (paid_by other) is not in cover or plans", async () => {
    setVnDate('2026-06-01');
    const { sid } = await setupUser('u-lp-other', 'Owner');
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 0 });

    // Only a wife's loan linked to wHouse
    await createLoan(sid, {
      name: 'HĐ vợ trả',
      paidBy: 'other',
      fundWalletId: wHouse,
    });

    const fundOnlyOther = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    expect(fundOnlyOther.cover).toBe(0);
    expect(fundOnlyOther.target).toBe(0);

    const plannerOnlyOther = await json<ContractLoanPlannerResponse>(
      await postJson(
        '/api/me/personal/loans/planner',
        sid,
        { spareOverride: 20_000_000 },
        'PUT',
      ),
    );
    expect(plannerOnlyOther.plans).toEqual([]);

    // Adding an owner loan gives cover & plans for owner loan only
    await createLoan(sid, {
      name: 'HĐ chính',
      paidBy: 'owner',
      fundWalletId: wHouse,
    });
    const fundWithOwner = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    expect(fundWithOwner.cover).toBeGreaterThan(0);

    // Cover with wife's loan + owner loan must equal cover of owner loan alone (~230M for 2B @ 11.5%)
    // (if wife's 2B loan were included, cover would be ~460M)
    expect(fundWithOwner.cover).toBeLessThan(300_000_000);
  });

  it('fixed-day trigger queues one suggestion on that day, not twice', async () => {
    setVnDate('2026-12-05');
    const { sid } = await setupUser('u-lp-day', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương' });
    const kEtf = await createKind(sid, 'ETF');

    const plan = await createPlan(sid, {
      name: 'Ngày 5 hàng tháng',
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });
    expect(plan.trigger.dayOfMonth).toBe(5);

    // Persisted on GET
    const listed = (
      await json<AllocPlansResponse>(await call('/api/me/personal/allocation/plans', as(sid)))
    ).plans;
    expect(listed[0]!.trigger.dayOfMonth).toBe(5);

    // Wrong day (day 4) -> queues nothing
    const rWrongDay = await runAllocDayTriggers(env, new Date('2026-12-04T08:00:00.000Z'));
    expect(rWrongDay.queued).toBe(0);

    // Matching day (day 5) -> queues 1 suggestion
    const rDay1 = await runAllocDayTriggers(env, new Date('2026-12-05T08:00:00.000Z'));
    expect(rDay1.queued).toBe(1);

    // Second run on same day -> idempotent, does not queue a second one
    const rDay2 = await runAllocDayTriggers(env, new Date('2026-12-05T12:00:00.000Z'));
    expect(rDay2.queued).toBe(0);

    const planned = (
      await json<PlannedItemsResponse>(await call('/api/me/personal/planned', as(sid)))
    ).items;
    const suggestions = planned.filter((i) => i.kind === 'alloc_suggestion');
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]!.dueOn).toBe('2026-12-05');

    // Verify ref_key format <plan id>:day:<YYYY-MM-DD>
    const row = await env.DB.prepare(
      'SELECT ref_key FROM personal_planned_items WHERE id = ?',
    )
      .bind(suggestions[0]!.id)
      .first<{ ref_key: string }>();
    expect(row?.ref_key).toBe(`${plan.id}:day:2026-12-05`);
  });

  it('enforces personal switch off (403) and second account isolation (404) on every new route', async () => {
    setVnDate('2026-12-02');
    const owner = await setupUser('u-lp-iso-1', 'Owner');
    const other = await setupUser('u-lp-iso-2', 'Other');
    const wHouse = await createWallet(owner.sid, { name: 'Quỹ nhà' });
    await createLoan(owner.sid, { fundWalletId: wHouse });

    // Second account cannot read or update owner's fund settings -> 404
    expect(
      (await call(`/api/me/personal/loans/funds/${wHouse}`, as(other.sid))).status,
    ).toBe(404);
    expect(
      (
        await postJson(
          `/api/me/personal/loans/funds/${wHouse}`,
          other.sid,
          { coverMonths: 6 },
          'PUT',
        )
      ).status,
    ).toBe(404);

    // Second account's planner sees no loans from owner
    const otherPlanner = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(other.sid)),
    );
    expect(otherPlanner.plans).toEqual([]);
    expect(otherPlanner.spare.months).toEqual([]);

    // Switch off -> 403 on every new route
    await switchOn('u-lp-iso-1', 0);

    expect((await call('/api/me/personal/loans/planner', as(owner.sid))).status).toBe(403);
    expect(
      (
        await postJson(
          '/api/me/personal/loans/planner',
          owner.sid,
          { spareOverride: 10_000_000 },
          'PUT',
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await postJson('/api/me/personal/loans/planner/adopt', owner.sid, {
          plan: 'contract',
        })
      ).status,
    ).toBe(403);
    expect(
      (await call(`/api/me/personal/loans/funds/${wHouse}`, as(owner.sid))).status,
    ).toBe(403);
    expect(
      (
        await postJson(
          `/api/me/personal/loans/funds/${wHouse}`,
          owner.sid,
          { coverMonths: 6 },
          'PUT',
        )
      ).status,
    ).toBe(403);
  });

  it('planner route passes linked house fund VND balance into buildLoanPlans (coveredByFund and short)', async () => {
    setVnDate('2026-12-02');
    const userId = 'u-lp-fund-cover';
    const { sid } = await setupUser(userId, 'Owner');
    const wHouse = await createWallet(sid, {
      name: 'Quỹ nhà',
      startAmount: 310_000_000,
      startDate: '2026-01-01',
    });

    await createLoan(sid, {
      principal: 2_600_000_000,
      startDate: '2025-12-25',
      endDate: '2045-12-25',
      interest: { kind: 'yearly', mmdd: '12-25' },
      principalMode: 'free',
      rates: [{ fromDate: '2025-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
      fundWalletId: wHouse,
    });

    const putRes = await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { spareOverride: 16_000_000, margin: 0 },
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const body = await json<ContractLoanPlannerResponse>(putRes);

    const contract = body.plans.find((p) => p.key === 'contract')!;
    const dec = contract.months.find((m) => m.month === '2026-12')!;
    expect(dec.required).toBe(247_000_000);
    expect(dec.coveredByFund).toBe(247_000_000);
    expect(dec.short).toBe(0);
    expect(contract.finalLump).toEqual({ date: '2045-12-25', amount: 2_600_000_000 });
  });

  it('PUT planner syncs adopted fixed line amount; upcoming shows collected + remaining monthly lines for interest_dates', async () => {
    setVnDate('2026-09-02');
    const userId = 'u-lp-drift-upcoming';
    const { sid } = await setupUser(userId, 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 500_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 300_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    const loan = await createLoan(sid, {
      principal: 2_600_000_000,
      startDate: '2025-12-25',
      endDate: '2045-12-25',
      interest: { kind: 'yearly', mmdd: '12-25' },
      principalMode: 'free',
      rates: [{ fromDate: '2025-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
      fundWalletId: wHouse,
    });

    const plan = await createPlan(sid, {
      name: 'Kế hoạch lương',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });

    await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { spareOverride: 20_000_000, margin: 0, payExtra: 'interest_dates' },
      'PUT',
    );
    const adoptRes = await json<ContractLoanPlannerResponse>(
      await postJson('/api/me/personal/loans/planner/adopt', sid, { plan: 'comfortable' }),
    );
    expect(adoptRes.adopted).toBe('comfortable');
    expect(adoptRes.adoptedLineAmount).toBe(10_000_000);

    // PUT planner changes spareOverride to 24M -> comfortable becomes 12M and fixed line updates automatically
    const putRes = await json<ContractLoanPlannerResponse>(
      await postJson('/api/me/personal/loans/planner', sid, { spareOverride: 24_000_000 }, 'PUT'),
    );
    expect(putRes.adoptedLineAmount).toBe(12_000_000);

    const allocPlans = (
      await json<AllocPlansResponse>(await call('/api/me/personal/allocation/plans', as(sid)))
    ).plans;
    const adoptedLine = allocPlans[0]!.fixed.find((f) => f.walletId === wHouse)!;
    expect(adoptedLine.amount).toBe(12_000_000);

    // Confirm one 12M extra-principal transfer so collected = 12M
    const accepted = await json<AcceptResponse>(
      await postJson('/api/me/personal/allocation/accept', sid, {
        amount: 12_000_000,
        planId: plan.id,
        sourceWalletId: wSalary,
        lines: [
          {
            walletId: wHouse,
            amount: 12_000_000,
            parts: [{ kindId: null, amount: 12_000_000, lineId: adoptedLine.id, reason: 'fixed' }],
          },
        ],
      }),
    );
    await postJson(`/api/me/personal/planned/${accepted.items[0]!.id}/confirm`, sid, {});

    // From 2026-09-02 to 2026-12-25: remaining months = (12 - 9) + 1 = 4 monthly lines (Sep, Oct, Nov, Dec)
    // Upcoming extra_principal = collected (12M) + 4 * 12M = 60M
    const loanDetail = (
      await json<ContractLoanResponse>(await call(`/api/me/personal/loans/${loan.id}`, as(sid)))
    ).loan;
    const extraUpcoming = loanDetail.upcoming.find((u) => u.kind === 'extra_principal');
    expect(extraUpcoming).toBeDefined();
    expect(extraUpcoming!.amount).toBe(12_000_000 + 4 * 12_000_000);
  });

  it('share-mode collected principal counts house-fund share transfers and skips paid-off loans in fund overrides', async () => {
    setVnDate('2026-06-01');
    const userId = 'u-lp-share-collected';
    const { sid } = await setupUser(userId, 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 500_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 250_000_000 });
    const kEtf = await createKind(sid, 'ETF');
    const loan = await createLoan(sid, { fundWalletId: wHouse });

    const sharePlan = await createPlan(sid, {
      name: 'Chia %',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary },
      kinds: [
        { targetType: 'wallet', targetId: wHouse, targetBps: 4000 },
        { targetType: 'category', targetId: kEtf, targetBps: 6000 },
      ],
    });

    await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { spareOverride: 20_000_000, margin: 0 },
      'PUT',
    );
    await postJson('/api/me/personal/loans/planner/adopt', sid, { plan: 'comfortable' });

    const acceptRes = await json<AcceptResponse>(
      await postJson('/api/me/personal/allocation/accept', sid, {
        amount: 9_000_000,
        planId: sharePlan.id,
        sourceWalletId: wSalary,
        lines: [
          {
            walletId: wHouse,
            amount: 9_000_000,
            parts: [{ kindId: `wallet:${wHouse}`, amount: 9_000_000, reason: 'share' }],
          },
        ],
      }),
    );
    await postJson(`/api/me/personal/planned/${acceptRes.items[0]!.id}/confirm`, sid, {});

    const fund = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    expect(fund.collected).toBe(9_000_000);
    expect(fund.target).toBe(fund.cover + 9_000_000);

    // Pay off the loan completely -> loadLoanFundOverrides skips paid-off loans
    await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'principal',
      amount: 2_000_000_000,
      date: '2026-06-01',
      source: 'other',
    });

    const suggest = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 50_000_000,
        sourceWalletId: wSalary,
      }),
    );
    expect(suggest.lines.find((l) => l.reason === 'priority_fund' && l.walletId === wHouse)).toBeUndefined();
  });

  it('day trigger skips users whose personal switch is off', async () => {
    setVnDate('2026-12-07');
    const { sid } = await setupUser('u-lp-day-off', 'DayOff');
    const wSalary = await createWallet(sid, { name: 'Lương' });
    const kEtf = await createKind(sid, 'ETF');

    await createPlan(sid, {
      name: 'Ngày 7 hàng tháng',
      trigger: { walletId: wSalary, dayOfMonth: 7 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });

    await switchOn('u-lp-day-off', 0);
    const res = await runAllocDayTriggers(env, new Date('2026-12-07T08:00:00.000Z'));
    expect(res.queued).toBe(0);
  });
});
