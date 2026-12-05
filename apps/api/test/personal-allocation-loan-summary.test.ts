import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AcceptResponse,
  AllocPlanInput,
  AllocPlanResponse,
  ContractLoanFundView,
  ContractLoanPlannerResponse,
  ContractLoanResponse,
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

async function createWallet(
  sid: string,
  input: {
    name: string;
    startAmount?: number;
    startDate?: string;
  },
): Promise<string> {
  const res = await addWallet(sid, {
    name: input.name,
    currency: 'VND',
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

async function createPlan(sid: string, input: AllocPlanInput) {
  const res = await postJson('/api/me/personal/allocation/plans', sid, input);
  expect(res.status).toBe(201);
  return (await json<AllocPlanResponse>(res)).plan;
}

async function createLoan(sid: string, overrides: Record<string, unknown> = {}) {
  const res = await postJson('/api/me/personal/loans', sid, {
    name: 'Techcombank – HĐ chính',
    lender: 'Techcombank',
    principal: 2_000_000_000,
    startDate: '2026-01-01',
    endDate: '2036-01-01',
    interest: { kind: 'yearly', mmdd: '12-25' },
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
  });
  expect(res.status).toBe(201);
  return (await json<ContractLoanResponse>(res)).loan;
}

async function addTx(sid: string, body: Record<string, unknown>) {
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

describe('personal allocation suggest loan lines and summary (#123 Task 4)', () => {
  it('orders interest, cover, principal, assets on payday; cover is 0 when funded, rises after +4pt rate hike, excludes wife loan', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-1', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    // 226M covers 12 months of stressed interest on 2B at 9.5% + 2% = 11.5% (~225.6M)
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 226_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    const ownLoan = await createLoan(sid, {
      name: 'Techcombank – HĐ chính',
      fundWalletId: wHouse,
    });
    const wifeLoan = await createLoan(sid, {
      name: 'HĐ vợ trả',
      paidBy: 'other',
      fundWalletId: wHouse,
    });

    await createPlan(sid, {
      name: 'Kế hoạch chính',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });

    const putPlannerRes = await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { mode: 'fixed', amount: 35_000_000 },
      'PUT',
    );
    expect(putPlannerRes.status).toBe(200);
    const planner = await json<ContractLoanPlannerResponse>(putPlannerRes);
    const plannedLoan = planner.result!.loans[0]!;

    // 1. Payday 60M -> interest, cover (0), principal, assets
    const sugRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 60_000_000,
      sourceWalletId: wSalary,
      basis: 'payday',
    });
    expect(sugRes.status).toBe(200);
    const sug = await json<SuggestResponse>(sugRes);

    expect(sug.loanSummary).not.toBeNull();
    expect(sug.loanSummary!.basis).toBe('payday');
    expect(sug.loanSummary!.income).toBe(60_000_000);
    expect(sug.loanSummary!.incomeSource).toBe('actual');
    expect(sug.loanSummary!.items.map((i) => i.kind)).toEqual([
      'interest',
      'cover',
      'principal',
      'assets',
    ]);

    const [intItem, covItem, prinItem, assetsItem] = sug.loanSummary!.items;
    expect(intItem).toEqual({
      kind: 'interest',
      loanId: ownLoan.id,
      loanName: ownLoan.name,
      amount: plannedLoan.interestSaving,
      short: 0,
      depositBefore: plannedLoan.depositBefore,
    });
    expect(covItem).toEqual({
      kind: 'cover',
      walletId: wHouse,
      walletName: 'Quỹ nhà',
      amount: 0,
      short: 0,
      coverMonths: 12,
      stressMicro: 20_000,
      rateMicro: 95_000,
    });
    expect(prinItem).toEqual({
      kind: 'principal',
      loanId: ownLoan.id,
      loanName: ownLoan.name,
      amount: plannedLoan.principal,
      short: 0,
    });
    expect(assetsItem).toEqual({
      kind: 'assets',
      amount: 60_000_000 - plannedLoan.interestSaving - plannedLoan.principal,
    });

    // Wife's loan never appears in summary or lines
    expect(JSON.stringify(sug.loanSummary)).not.toContain(wifeLoan.id);
    expect(sug.lines.some((l) => l.key.includes(wifeLoan.id))).toBe(false);
    // Loan fund is not duplicated in priority_fund lines
    expect(sug.lines.some((l) => l.reason === 'priority_fund' && l.walletId === wHouse)).toBe(false);

    // 2. Add a rate entry of +4 points (9.5% -> 13.5%, stressed 15.5% -> ~310M > 250M + saving)
    const rateRes = await postJson(`/api/me/personal/loans/${ownLoan.id}/rates`, sid, {
      fromDate: '2026-06-05',
      partAMicro: 70_000,
      partBMicro: 65_000, // 135_000 = 13.5%
    });
    expect(rateRes.status).toBe(201);

    const fundAfterRate = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    const plannerAfterRate = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    const newSaving = plannerAfterRate.result!.loans[0]!.interestSaving;

    const sugRateRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 60_000_000,
      sourceWalletId: wSalary,
      basis: 'payday',
    });
    expect(sugRateRes.status).toBe(200);
    const sugRate = await json<SuggestResponse>(sugRateRes);

    const covAfter = sugRate.loanSummary!.items.find((i) => i.kind === 'cover');
    expect(covAfter).toBeDefined();
    expect(covAfter!.kind).toBe('cover');
    if (covAfter!.kind === 'cover') {
      expect(covAfter!.amount).toBeGreaterThan(0);
      expect(covAfter!.rateMicro).toBe(135_000);
      // Counts this payday's interest saving so it isn't funded twice
      const expectedCoverNeed = Math.max(0, fundAfterRate.cover - 226_000_000 - newSaving);
      expect(covAfter!.amount).toBe(expectedCoverNeed);
    }

    // 3. Short income (10M) -> interest partly funded, short > 0 on interest, principal amount 0
    const sugShortRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 10_000_000,
      sourceWalletId: wSalary,
      basis: 'payday',
    });
    expect(sugShortRes.status).toBe(200);
    const sugShort = await json<SuggestResponse>(sugShortRes);

    const shortInt = sugShort.loanSummary!.items.find((i) => i.kind === 'interest');
    const shortPrin = sugShort.loanSummary!.items.find((i) => i.kind === 'principal');
    const shortAssets = sugShort.loanSummary!.items.find((i) => i.kind === 'assets');
    expect(shortInt).toMatchObject({
      kind: 'interest',
      amount: 10_000_000,
      short: newSaving - 10_000_000,
    });
    expect(shortPrin).toMatchObject({
      kind: 'principal',
      amount: 0,
    });
    expect(shortAssets).toEqual({ kind: 'assets', amount: 0 });
  });

  it('handles basis=estimate incomeSource and percent mode fallback to average when payday amount is 0', async () => {
    setVnDate('2026-06-05');
    const userId = 'u-ls-2';
    const { sid } = await setupUser(userId, 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 260_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    await createLoan(sid, {
      name: 'HĐ tháng',
      interest: { kind: 'monthly', day: 15 },
      fundWalletId: wHouse,
    });
    await createPlan(sid, {
      name: 'Kế hoạch chính',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });

    // Seed 3-month income history: Mar 70M, Apr 80M, May 90M -> average 80M
    const salaryCat = `${userId}:salary`;
    await addTx(sid, {
      type: 'income',
      walletId: wSalary,
      amount: 70_000_000,
      categoryId: salaryCat,
      date: '2026-03-05',
    });
    await addTx(sid, {
      type: 'income',
      walletId: wSalary,
      amount: 80_000_000,
      categoryId: salaryCat,
      date: '2026-04-05',
    });
    await addTx(sid, {
      type: 'income',
      walletId: wSalary,
      amount: 90_000_000,
      categoryId: salaryCat,
      date: '2026-05-05',
    });

    // Percent mode: 40% of income (40% of 80M = 32M)
    await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { mode: 'percent', percent: 40 },
      'PUT',
    );

    // 1. basis 'estimate' with amount equal to 3-month estimate -> incomeSource 'average'
    const estAvgRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 80_000_000,
      sourceWalletId: wSalary,
      basis: 'estimate',
    });
    expect(estAvgRes.status).toBe(200);
    const estAvg = await json<SuggestResponse>(estAvgRes);
    expect(estAvg.loanSummary!.basis).toBe('estimate');
    expect(estAvg.loanSummary!.income).toBe(80_000_000);
    expect(estAvg.loanSummary!.incomeSource).toBe('average');

    // 2. basis 'estimate' with custom user-typed amount -> incomeSource 'actual'
    const estCustomRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 100_000_000,
      sourceWalletId: wSalary,
      basis: 'estimate',
    });
    expect(estCustomRes.status).toBe(200);
    const estCustom = await json<SuggestResponse>(estCustomRes);
    expect(estCustom.loanSummary!.basis).toBe('estimate');
    expect(estCustom.loanSummary!.income).toBe(100_000_000);
    expect(estCustom.loanSummary!.incomeSource).toBe('actual');

    // 3. Percent mode with amount 0 on payday -> falls back to 3-month average (80M -> 32M split)
    const zeroPaydayRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 0,
      sourceWalletId: wSalary,
      basis: 'payday',
    });
    expect(zeroPaydayRes.status).toBe(200);
    const zeroPayday = await json<SuggestResponse>(zeroPaydayRes);
    expect(zeroPayday.loanSummary!.basis).toBe('payday');
    expect(zeroPayday.loanSummary!.income).toBe(80_000_000);
    expect(zeroPayday.loanSummary!.incomeSource).toBe('average');
    const zeroInt = zeroPayday.loanSummary!.items.find((i) => i.kind === 'interest')!;
    const zeroPrin = zeroPayday.loanSummary!.items.find((i) => i.kind === 'principal')!;
    // Total planned loan split = 40% of 80M = 32M, all short because payday amount was 0
    if (zeroInt.kind === 'interest' && zeroPrin.kind === 'principal') {
      expect(zeroInt.amount).toBe(0);
      expect(zeroPrin.amount).toBe(0);
      expect(zeroInt.short + zeroPrin.short).toBe(32_000_000);
    }

    // 4. Reject invalid basis with 422
    const badBasisRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 60_000_000,
      sourceWalletId: wSalary,
      basis: 'invalid',
    });
    expect(badBasisRes.status).toBe(422);
  });

  it('sets loan_interest / loan_cover / loan_principal reasons on accept parts for loan fixed lines', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-accept', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 50_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    const loan = await createLoan(sid, {
      name: 'Techcombank – HĐ chính',
      interest: { kind: 'monthly', day: 15 },
      fundWalletId: wHouse,
    });
    const plan = await createPlan(sid, {
      name: 'Kế hoạch chính',
      roundStep: 1,
      priorityCapPct: 10,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });
    await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { mode: 'fixed', amount: 35_000_000 },
      'PUT',
    );

    const sug = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 60_000_000,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );

    const intLine = sug.lines.find((l) => l.key === `fixed:loan-int:${loan.id}`)!;
    const covLine = sug.lines.find((l) => l.key === `fixed:loan-cover:${wHouse}`)!;
    const prinLine = sug.lines.find((l) => l.key === `fixed:loan-prin:${loan.id}`)!;
    expect(intLine.amount).toBeGreaterThan(0);
    expect(covLine.amount).toBeGreaterThan(0);
    expect(prinLine.amount).toBeGreaterThan(0);

    const acceptRes = await postJson('/api/me/personal/allocation/accept', sid, {
      amount: 60_000_000,
      planId: plan.id,
      sourceWalletId: wSalary,
      lines: [
        {
          walletId: wHouse,
          amount: intLine.amount + covLine.amount + prinLine.amount,
          parts: [
            { kindId: null, amount: intLine.amount, lineId: `loan-int:${loan.id}`, reason: 'fixed' },
            { kindId: null, amount: covLine.amount, lineId: `loan-cover:${wHouse}`, reason: 'fixed' },
            { kindId: null, amount: prinLine.amount, lineId: `loan-prin:${loan.id}`, reason: 'fixed' },
          ],
        },
      ],
    });
    expect(acceptRes.status).toBe(200);
    const accepted = await json<AcceptResponse>(acceptRes);
    expect(accepted.created).toBe(1);
    const meta = accepted.items[0]!.meta as {
      parts: { kindId: string | null; amount: number; lineId?: string; reason?: string }[];
    };
    expect(meta.parts).toEqual([
      { kindId: null, amount: intLine.amount, lineId: `loan-int:${loan.id}`, reason: 'loan_interest' },
      { kindId: null, amount: covLine.amount, lineId: `loan-cover:${wHouse}`, reason: 'loan_cover' },
      { kindId: null, amount: prinLine.amount, lineId: `loan-prin:${loan.id}`, reason: 'loan_principal' },
    ]);
  });

  it('returns loanSummary: null and unchanged suggestion for a non-loan user (regression)', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-noloan', 'PlainUser');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 50_000_000 });
    const wSave = await createWallet(sid, { name: 'Tiết kiệm', startAmount: 0 });
    const kEtf = await createKind(sid, 'ETF');

    await createPlan(sid, {
      name: 'Kế hoạch thường',
      roundStep: 10_000,
      priorityCapPct: 20,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [
        {
          targetType: 'category',
          targetId: kEtf,
          targetBps: 10000,
          services: [{ walletId: wSave, bps: 10000 }],
        },
      ],
    });

    const sugRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 20_000_000,
      sourceWalletId: wSalary,
      basis: 'payday',
    });
    expect(sugRes.status).toBe(200);
    const sug = await json<SuggestResponse>(sugRes);

    expect(sug.loanSummary).toBeNull();
    expect(sug.total).toBe(20_000_000);
    expect(sug.lines).toHaveLength(1);
    expect(sug.lines[0]).toMatchObject({
      section: 'split',
      walletId: wSave,
      amount: 20_000_000,
    });
  });
});
