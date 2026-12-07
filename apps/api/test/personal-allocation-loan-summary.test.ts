import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AcceptResponse,
  AllocPlanInput,
  AllocPlanResponse,
  ContractLoanFundView,
  ContractLoanPlannerResponse,
  ContractLoanResponse,
  DistributionResponse,
  SuggestResponse,
  WalletDetailResponse,
} from '@cc/core';
import { app, call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function setVnDate(ymd: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${ymd}T08:00:00.000Z`));
}

function countingEnv() {
  const counter = { queries: 0 };
  const DB = new Proxy(env.DB, {
    get(target, prop) {
      if (prop === 'prepare') {
        return (q: string) => {
          counter.queries += 1;
          return target.prepare(q);
        };
      }
      const value = Reflect.get(target, prop) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  return { env: { ...env, DB }, counter };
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
    kind?: 'everyday' | 'investment' | 'saving';
    startAmount?: number;
    startDate?: string;
  },
): Promise<string> {
  const res = await addWallet(sid, {
    name: input.name,
    currency: 'VND',
    kind: input.kind ?? 'everyday',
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
  await env.DB.prepare('DELETE FROM personal_alloc_plan_loans').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_day_triggers').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_services').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_lines').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plans').run();
  await env.DB.prepare('DELETE FROM personal_alloc_wallets').run();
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

describe('personal allocation suggest per-loan lines and summary (#123 v3 Task 2)', () => {
  it('no loan lines in the run plan -> no loan-int/loan-prin fixed lines', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-noline', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', kind: 'saving', startAmount: 250_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    await createLoan(sid, { fundWalletId: wHouse });
    await createPlan(sid, {
      name: 'Kế hoạch không có khoản vay',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [],
    });

    const sugRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 60_000_000,
      sourceWalletId: wSalary,
      basis: 'payday',
    });
    expect(sugRes.status).toBe(200);
    const sug = await json<SuggestResponse>(sugRes);

    expect(sug.lines.some((l) => l.key.startsWith('fixed:loan-int:'))).toBe(false);
    expect(sug.lines.some((l) => l.key.startsWith('fixed:loan-prin:'))).toBe(false);
    expect(sug.loanSummary?.items.some((i) => i.kind === 'interest' || i.kind === 'principal')).toBe(
      false,
    );
  });

  it('fixed loan line 35M -> interest + principal lines sum <= 35M and go to fund wallet; orders interest, cover, principal, assets', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-1', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    // 50M < ~185M yearly bill so interestSaving > 0; cover also needs top-up
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', kind: 'saving', startAmount: 50_000_000 });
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
      priorityCapPct: 10,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: ownLoan.id, mode: 'fixed', amount: 35_000_000 }],
    });

    const planner = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    const plannedLoan = planner.loans[0]!.result!.loans[0]!;
    const fundBefore = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );

    // 1. Payday 60M -> interest, cover (capped at 10% = 6M), principal, assets
    const sugRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 60_000_000,
      sourceWalletId: wSalary,
      basis: 'payday',
    });
    expect(sugRes.status).toBe(200);
    const sug = await json<SuggestResponse>(sugRes);

    const intLine = sug.lines.find((l) => l.key === `fixed:loan-int:${ownLoan.id}`);
    const prinLine = sug.lines.find((l) => l.key === `fixed:loan-prin:${ownLoan.id}`);
    expect(intLine).toBeDefined();
    expect(prinLine).toBeDefined();
    expect(intLine!.walletId).toBe(wHouse);
    expect(prinLine!.walletId).toBe(wHouse);
    expect(intLine!.amount + prinLine!.amount).toBeLessThanOrEqual(35_000_000);
    expect(intLine!.amount + prinLine!.amount).toBe(35_000_000);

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

    const expectedCoverNeed = Math.max(0, fundBefore.cover - 50_000_000 - plannedLoan.interestSaving);
    const expectedCoverFunded = Math.min(expectedCoverNeed, 6_000_000);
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
      amount: expectedCoverFunded,
      short: expectedCoverNeed - expectedCoverFunded,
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
      amount: 60_000_000 - plannedLoan.interestSaving - expectedCoverFunded - plannedLoan.principal,
    });

    // Wife's loan never appears in summary or lines
    expect(JSON.stringify(sug.loanSummary)).not.toContain(wifeLoan.id);
    expect(sug.lines.some((l) => l.key.includes(wifeLoan.id))).toBe(false);
    // Loan fund is not duplicated in priority_fund lines
    expect(sug.lines.some((l) => l.reason === 'priority_fund' && l.walletId === wHouse)).toBe(false);

    // 2. Add a rate entry of +4 points (9.5% -> 13.5%)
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
    const newSaving = plannerAfterRate.loans[0]!.result!.loans[0]!.interestSaving;

    const sugRateRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 60_000_000,
      sourceWalletId: wSalary,
      basis: 'payday',
    });
    expect(sugRateRes.status).toBe(200);
    const sugRate = await json<SuggestResponse>(sugRateRes);

    const covAfter = sugRate.loanSummary!.items.find((i) => i.kind === 'cover');
    expect(covAfter).toBeDefined();
    if (covAfter && covAfter.kind === 'cover') {
      expect(covAfter.amount).toBeGreaterThan(0);
      expect(covAfter.rateMicro).toBe(135_000);
      const expectedAfterNeed = Math.max(0, fundAfterRate.cover - 50_000_000 - newSaving);
      expect(covAfter.amount + covAfter.short).toBe(expectedAfterNeed);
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

  it('percent line 30% of amount 40_000_000 -> 12_000_000 budget, and handles estimate/fallback', async () => {
    setVnDate('2026-06-05');
    const userId = 'u-ls-2';
    const { sid } = await setupUser(userId, 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', kind: 'saving', startAmount: 0 });
    const kEtf = await createKind(sid, 'ETF');

    // Smaller loan so monthly interest (~7.9M) fits inside 12M budget -> both interest & principal > 0
    const loan = await createLoan(sid, {
      name: 'HĐ tháng',
      principal: 1_000_000_000,
      interest: { kind: 'monthly', day: 15 },
      fundWalletId: wHouse,
    });
    await createPlan(sid, {
      name: 'Kế hoạch chính',
      roundStep: 1,
      priorityCapPct: 0,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 7000 }],
      loans: [{ loanId: loan.id, mode: 'percent', bps: 3000 }], // 30%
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

    // 1. Payday 40M -> 30% = 12M budget -> interest + principal = 12M
    const sug40 = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 40_000_000,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );
    const int40 = sug40.lines.find((l) => l.key === `fixed:loan-int:${loan.id}`)!;
    const prin40 = sug40.lines.find((l) => l.key === `fixed:loan-prin:${loan.id}`)!;
    expect(int40.amount).toBeGreaterThan(0);
    expect(prin40.amount).toBeGreaterThan(0);
    expect(int40.amount + prin40.amount).toBe(12_000_000);

    // 2. basis 'estimate' with amount equal to 3-month estimate -> incomeSource 'average'
    const estAvg = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 80_000_000,
        sourceWalletId: wSalary,
        basis: 'estimate',
      }),
    );
    expect(estAvg.loanSummary!.basis).toBe('estimate');
    expect(estAvg.loanSummary!.income).toBe(80_000_000);
    expect(estAvg.loanSummary!.incomeSource).toBe('average');

    // 3. Percent mode with amount 0 on payday -> falls back to 3-month average (80M -> 24M split)
    const zeroPayday = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 0,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );
    expect(zeroPayday.loanSummary!.basis).toBe('payday');
    expect(zeroPayday.loanSummary!.income).toBe(80_000_000);
    expect(zeroPayday.loanSummary!.incomeSource).toBe('average');
    const zeroInt = zeroPayday.loanSummary!.items.find((i) => i.kind === 'interest')!;
    const zeroPrin = zeroPayday.loanSummary!.items.find((i) => i.kind === 'principal')!;
    if (zeroInt.kind === 'interest' && zeroPrin.kind === 'principal') {
      expect(zeroInt.amount).toBe(0);
      expect(zeroPrin.amount).toBe(0);
      expect(zeroInt.short + zeroPrin.short).toBe(24_000_000);
    }

    // 4. Reject invalid basis with 422
    const badBasisRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 60_000_000,
      sourceWalletId: wSalary,
      basis: 'invalid',
    });
    expect(badBasisRes.status).toBe(422);
  });

  it('basis payday + paydayDate 2027-01-05 with today 2027-01-09 plans for the 2027-01-05 payday', async () => {
    setVnDate('2027-01-09');
    const { sid } = await setupUser('u-ls-payday-date', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', kind: 'saving', startAmount: 0 });
    const kEtf = await createKind(sid, 'ETF');

    // Monthly interest on the 15th:
    // - On 2027-01-05 (paydayDay 5), nextPayday is 2027-01-05 -> targets 2027-01-15 (depositBefore 2027-01-10)
    // - On 2027-01-09 (paydayDay 5), nextPayday is 2027-02-05 -> skips 2027-01-15 and targets 2027-02-15 (depositBefore 2027-02-10)
    const loan = await createLoan(sid, {
      name: 'HĐ tháng',
      interest: { kind: 'monthly', day: 15 },
      fundWalletId: wHouse,
    });
    await createPlan(sid, {
      name: 'Kế hoạch ngày 5',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: loan.id, mode: 'fixed', amount: 35_000_000 }],
    });

    const sugWithPaydayDate = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 60_000_000,
        sourceWalletId: wSalary,
        basis: 'payday',
        paydayDate: '2027-01-05',
      }),
    );
    const intWithDate = sugWithPaydayDate.loanSummary!.items.find((i) => i.kind === 'interest')!;
    expect(intWithDate.kind).toBe('interest');
    if (intWithDate.kind === 'interest') {
      expect(intWithDate.depositBefore).toBe('2027-01-10');
    }

    // Without paydayDate (today 2027-01-09), it targets 2027-02-15 (depositBefore 2027-02-10)
    const sugWithoutDate = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 60_000_000,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );
    const intWithoutDate = sugWithoutDate.loanSummary!.items.find((i) => i.kind === 'interest')!;
    if (intWithoutDate.kind === 'interest') {
      expect(intWithoutDate.depositBefore).toBe('2027-02-10');
    }
  });

  it('cover: when the cap or income is 0 and the need is > 0, the cover item has short = need and amount 0', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-cover-short', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', kind: 'saving', startAmount: 50_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    await createLoan(sid, { fundWalletId: wHouse });
    const fund = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    const expectedNeed = fund.cover - 50_000_000;
    expect(expectedNeed).toBeGreaterThan(0);

    // Case 1: priorityCapPct = 0 -> cap is 0, need > 0 -> short = need, amount = 0
    const planCap0 = await createPlan(sid, {
      name: 'Cap 0',
      roundStep: 1,
      priorityCapPct: 0,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });
    const sugCap0 = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 60_000_000,
        planId: planCap0.id,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );
    const covCap0 = sugCap0.loanSummary!.items.find((i) => i.kind === 'cover')!;
    expect(covCap0).toMatchObject({
      kind: 'cover',
      walletId: wHouse,
      amount: 0,
      short: expectedNeed,
    });

    // Case 2: income = 0 -> cap is 0, need > 0 -> short = need, amount = 0
    const planCap100 = await createPlan(sid, {
      name: 'Cap 100',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });
    const sugInc0 = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 0,
        planId: planCap100.id,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );
    const covInc0 = sugInc0.loanSummary!.items.find((i) => i.kind === 'cover')!;
    expect(covInc0).toMatchObject({
      kind: 'cover',
      walletId: wHouse,
      amount: 0,
      short: expectedNeed,
    });
  });

  it('loan without a fund wallet -> interest/principal summary items have noFund: true and short 0', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-nofund', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    const loan = await createLoan(sid, {
      name: 'HĐ không có quỹ',
      fundWalletId: null,
    });
    await createPlan(sid, {
      name: 'Kế hoạch chính',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: loan.id, mode: 'fixed', amount: 35_000_000 }],
    });

    const sug = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 60_000_000,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );

    expect(sug.loanSummary).not.toBeNull();
    const intItem = sug.loanSummary!.items.find((i) => i.kind === 'interest')!;
    const prinItem = sug.loanSummary!.items.find((i) => i.kind === 'principal')!;
    expect(intItem).toMatchObject({
      kind: 'interest',
      loanId: loan.id,
      amount: 0,
      short: 0,
      noFund: true,
    });
    expect(prinItem).toMatchObject({
      kind: 'principal',
      loanId: loan.id,
      amount: 0,
      short: 0,
      noFund: true,
    });
    expect(sug.lines.some((l) => l.key.startsWith('fixed:loan-'))).toBe(false);
  });

  it('sets loan_interest / loan_cover / loan_principal reasons on accept parts for loan fixed lines', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-accept', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', kind: 'saving', startAmount: 0 });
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
      loans: [{ loanId: loan.id, mode: 'fixed', amount: 35_000_000 }],
    });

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

  it('POST /me/personal/allocation/suggest with a loan in the plan stays within query budget (<= 50 queries)', async () => {
    setVnDate('2026-06-05');
    const userId = 'u-ls-budget';
    const { sid } = await setupUser(userId, 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', kind: 'saving', startAmount: 150_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    const loan = await createLoan(sid, {
      name: 'Techcombank – HĐ chính',
      fundWalletId: wHouse,
    });
    await createPlan(sid, {
      name: 'Kế hoạch chính',
      roundStep: 1,
      priorityCapPct: 50,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: loan.id, mode: 'fixed', amount: 35_000_000 }],
    });
    await addTx(sid, {
      type: 'income',
      walletId: wSalary,
      amount: 80_000_000,
      categoryId: `${userId}:salary`,
      date: '2026-05-05',
    });

    const probe = countingEnv();
    const sugRes = await app.request(
      '/api/me/personal/allocation/suggest',
      {
        method: 'POST',
        headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: 60_000_000,
          sourceWalletId: wSalary,
          basis: 'payday',
        }),
      },
      probe.env,
    );
    expect(sugRes.status).toBe(200);
    const sug = await json<SuggestResponse>(sugRes);
    expect(sug.loanSummary).not.toBeNull();
    expect(probe.counter.queries).toBeLessThanOrEqual(50);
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

  it('uses saving wallet balance as alreadySaved when computing payday interest saving', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-saved-bal', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 300_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', kind: 'saving', startAmount: 0 });
    const kEtf = await createKind(sid, 'ETF');

    const loan = await createLoan(sid, {
      name: 'Techcombank – HĐ chính',
      fundWalletId: wHouse,
    });
    await createPlan(sid, {
      name: 'Kế hoạch chính',
      roundStep: 1,
      priorityCapPct: 0,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: loan.id, mode: 'fixed', amount: 35_000_000 }],
    });

    const sug0 = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 60_000_000,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );
    const int0 = sug0.loanSummary!.items.find((i) => i.kind === 'interest')!;
    expect(int0.kind).toBe('interest');
    const savingAt0 = int0.kind === 'interest' ? int0.amount : 0;
    expect(savingAt0).toBeGreaterThan(0);

    // Transfer 250M into Quỹ nhà -> covers the entire ~185M bill -> interest saving drops to 0
    await addTx(sid, {
      type: 'transfer',
      fromWalletId: wSalary,
      toWalletId: wHouse,
      amountSent: 250_000_000,
      date: '2026-06-04',
    });

    const sugFull = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 60_000_000,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );
    const intFull = sugFull.loanSummary!.items.find((i) => i.kind === 'interest')!;
    const prinFull = sugFull.loanSummary!.items.find((i) => i.kind === 'principal')!;
    expect(intFull.kind === 'interest' && intFull.amount).toBe(0);
    expect(prinFull.kind === 'principal' && prinFull.amount).toBe(35_000_000);
  });

  it('40/35/5 kinds + 20% loan normalizes distribution targetPct and splits remaining 80% in proportion', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-ls-40355', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 200_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', kind: 'saving', startAmount: 0 });
    // Held in 50 : 43.75 : 6.25 ratio (normalized 40 / 35 / 5 out of 80)
    const w1 = await createWallet(sid, { name: 'Tiết kiệm', kind: 'investment', startAmount: 50_000_000 });
    const w2 = await createWallet(sid, { name: 'ETF', kind: 'investment', startAmount: 43_750_000 });
    const w3 = await createWallet(sid, { name: 'Crypto', kind: 'investment', startAmount: 6_250_000 });

    const loan = await createLoan(sid, {
      name: 'Vay nhà',
      principal: 1_000_000_000,
      interest: { kind: 'monthly', day: 15 },
      fundWalletId: wHouse,
    });
    await createPlan(sid, {
      name: '40/35/5 + 20% vay',
      leanPreset: 'none',
      roundStep: 1,
      priorityCapPct: 0,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [
        { targetType: 'wallet', targetId: w1, targetBps: 4000, services: [{ walletId: w1, bps: 10000 }] },
        { targetType: 'wallet', targetId: w2, targetBps: 3500, services: [{ walletId: w2, bps: 10000 }] },
        { targetType: 'wallet', targetId: w3, targetBps: 500, services: [{ walletId: w3, bps: 10000 }] },
      ],
      loans: [{ loanId: loan.id, mode: 'percent', bps: 2000 }],
    });

    const distKind = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=kind', as(sid)),
    );
    expect(distKind.rows.find((r) => r.id === `wallet:${w1}`)).toMatchObject({ targetPct: 50, gap: 0 });
    expect(distKind.rows.find((r) => r.id === `wallet:${w2}`)).toMatchObject({ targetPct: 43.75, gap: 0 });
    expect(distKind.rows.find((r) => r.id === `wallet:${w3}`)).toMatchObject({ targetPct: 6.25, gap: 0 });

    const distWallet = await json<DistributionResponse>(
      await call('/api/me/personal/allocation/distribution?by=wallet', as(sid)),
    );
    expect(distWallet.rows.find((r) => r.id === w1)).toMatchObject({ targetPct: 50, gap: 0 });
    expect(distWallet.rows.find((r) => r.id === w2)).toMatchObject({ targetPct: 43.75, gap: 0 });
    expect(distWallet.rows.find((r) => r.id === w3)).toMatchObject({ targetPct: 6.25, gap: 0 });

    const sug = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 100_000_000,
        sourceWalletId: wSalary,
        basis: 'payday',
      }),
    );
    const loanInt = sug.lines.find((l) => l.key === `fixed:loan-int:${loan.id}`)!;
    const loanPrin = sug.lines.find((l) => l.key === `fixed:loan-prin:${loan.id}`)!;
    expect(loanInt.amount + loanPrin.amount).toBe(20_000_000);

    const splitLines = sug.lines.filter((l) => l.section === 'split');
    expect(splitLines.find((l) => l.walletId === w1)).toMatchObject({ amount: 40_000_000, reason: 'on_target' });
    expect(splitLines.find((l) => l.walletId === w2)).toMatchObject({ amount: 35_000_000, reason: 'on_target' });
    expect(splitLines.find((l) => l.walletId === w3)).toMatchObject({ amount: 5_000_000, reason: 'on_target' });
  });
});
