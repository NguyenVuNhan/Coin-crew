import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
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

describe('personal contract loan planner v2, cover and #122 hook', () => {
  it('GET before any PUT returns setting: null and result: null', async () => {
    setVnDate('2026-12-02');
    const { sid } = await setupUser('u-lp-empty', 'Owner');
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    const loan = await createLoan(sid, { fundWalletId: wHouse });

    const res = await call('/api/me/personal/loans/planner', as(sid));
    expect(res.status).toBe(200);
    const body = await json<ContractLoanPlannerResponse>(res);

    expect(body.setting).toBeNull();
    expect(body.result).toBeNull();
    expect(body.alreadySaved).toEqual({});
    expect(body.incomeEstimate).toEqual({ amount: 0, months: [] });
    expect(body.paydayDay).toBe(1);
    expect(body.loans).toEqual([
      {
        id: loan.id,
        name: loan.name,
        rateMicro: 95_000,
        principalLeft: 2_000_000_000,
      },
    ]);
  });

  it('PUT fixed 35.000.000 computes interestSaving > 0 and persists setting', async () => {
    setVnDate('2026-12-02');
    const { sid } = await setupUser('u-lp-fixed', 'Owner');
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    const loan = await createLoan(sid, { fundWalletId: wHouse });

    const putRes = await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { mode: 'fixed', amount: 35_000_000 },
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const body = await json<ContractLoanPlannerResponse>(putRes);

    expect(body.setting).toEqual({ mode: 'fixed', amount: 35_000_000, percent: 0 });
    expect(body.result).not.toBeNull();
    expect(body.result!.monthlyAmount).toBe(35_000_000);
    expect(body.result!.loans).toHaveLength(1);
    expect(body.result!.loans[0]!.loanId).toBe(loan.id);
    expect(body.result!.loans[0]!.interestSaving).toBeGreaterThan(0);
    expect(body.result!.loans[0]!.principal).toBeGreaterThan(0);

    // Persisted on subsequent GET
    const getRes = await call('/api/me/personal/loans/planner', as(sid));
    expect(getRes.status).toBe(200);
    const getBody = await json<ContractLoanPlannerResponse>(getRes);
    expect(getBody.setting).toEqual({ mode: 'fixed', amount: 35_000_000, percent: 0 });
    expect(getBody.result!.monthlyAmount).toBe(35_000_000);
  });

  it('PUT percent 30 uses 3-month income average (excluding transfers, excluded, incomplete month) and skips empty months', async () => {
    setVnDate('2026-12-02');
    const userId = 'u-lp-percent';
    const { sid } = await setupUser(userId, 'Owner');
    const wMain = await createWallet(sid, { name: 'Bank', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    await createLoan(sid, { fundWalletId: wHouse });

    const incomeCat = `${userId}:salary`;

    // 2 complete months with income in the 3-month window (2026-09, 2026-10, 2026-11):
    // 2026-09 = 80M, 2026-10 = no data (skipped), 2026-11 = 100M -> avg = 90M
    await addTx(sid, {
      type: 'income',
      walletId: wMain,
      amount: 80_000_000,
      categoryId: incomeCat,
      date: '2026-09-05',
    });
    await addTx(sid, {
      type: 'income',
      walletId: wMain,
      amount: 100_000_000,
      categoryId: incomeCat,
      date: '2026-11-05',
    });

    // Older than 3 complete months (2026-08) -> ignored
    await addTx(sid, {
      type: 'income',
      walletId: wMain,
      amount: 500_000_000,
      categoryId: incomeCat,
      date: '2026-08-05',
    });

    // Transfer in window -> ignored
    await addTx(sid, {
      type: 'transfer',
      fromWalletId: wMain,
      toWalletId: wHouse,
      amountSent: 20_000_000,
      date: '2026-10-10',
    });

    // Excluded income in window -> ignored
    await addTx(sid, {
      type: 'income',
      walletId: wMain,
      amount: 50_000_000,
      categoryId: incomeCat,
      date: '2026-10-12',
      excludeFromReports: true,
    });

    // Current incomplete month (2026-12) -> ignored
    await addTx(sid, {
      type: 'income',
      walletId: wMain,
      amount: 200_000_000,
      categoryId: incomeCat,
      date: '2026-12-01',
    });

    const putRes = await postJson(
      '/api/me/personal/loans/planner',
      sid,
      { mode: 'percent', percent: 30 },
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const body = await json<ContractLoanPlannerResponse>(putRes);

    expect(body.incomeEstimate).toEqual({
      amount: 90_000_000,
      months: ['2026-09', '2026-11'],
    });
    expect(body.setting).toEqual({ mode: 'percent', amount: 0, percent: 30 });
    expect(body.result).not.toBeNull();
    expect(body.result!.monthlyAmount).toBe(Math.round(90_000_000 * 0.3));
  });

  it('rejects invalid planner inputs with 422 (percent > 100, negative amount, bad mode)', async () => {
    setVnDate('2026-12-02');
    const { sid } = await setupUser('u-lp-val', 'Owner');

    expect(
      (await postJson('/api/me/personal/loans/planner', sid, { mode: 'percent', percent: 101 }, 'PUT'))
        .status,
    ).toBe(422);
    expect(
      (await postJson('/api/me/personal/loans/planner', sid, { mode: 'percent', percent: -1 }, 'PUT'))
        .status,
    ).toBe(422);
    expect(
      (await postJson('/api/me/personal/loans/planner', sid, { mode: 'fixed', amount: -500 }, 'PUT'))
        .status,
    ).toBe(422);
    expect(
      (await postJson('/api/me/personal/loans/planner', sid, { mode: 'bogus' }, 'PUT')).status,
    ).toBe(422);
  });

  it('validates alreadySaved ownership (404 for another user loan), drops stale forDate, and clears with null', async () => {
    setVnDate('2026-06-01');
    const owner = await setupUser('u-lp-saved-1', 'Owner');
    const other = await setupUser('u-lp-saved-2', 'Other');

    const ownerLoan = await createLoan(owner.sid, {
      interest: { kind: 'yearly', mmdd: '12-25' },
      startDate: '2025-12-25',
      endDate: '2035-12-25',
      rates: [{ fromDate: '2025-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
    });
    const otherLoan = await createLoan(other.sid);

    // Putting another user's loan id in alreadySaved -> 404
    const badRes = await postJson(
      '/api/me/personal/loans/planner',
      owner.sid,
      {
        mode: 'fixed',
        amount: 35_000_000,
        alreadySaved: { [otherLoan.id]: { amount: 10_000_000, forDate: '2026-12-25' } },
      },
      'PUT',
    );
    expect(badRes.status).toBe(404);

    // Set alreadySaved for own loan's upcoming interest date
    const okRes = await postJson(
      '/api/me/personal/loans/planner',
      owner.sid,
      {
        mode: 'fixed',
        amount: 35_000_000,
        alreadySaved: { [ownerLoan.id]: { amount: 50_000_000, forDate: '2026-12-25' } },
      },
      'PUT',
    );
    expect(okRes.status).toBe(200);
    const okBody = await json<ContractLoanPlannerResponse>(okRes);
    expect(okBody.alreadySaved).toEqual({
      [ownerLoan.id]: { amount: 50_000_000, forDate: '2026-12-25' },
    });

    // When time moves past forDate (2026-12-26), stale alreadySaved is not returned
    setVnDate('2026-12-26');
    const staleRes = await call('/api/me/personal/loans/planner', as(owner.sid));
    expect(staleRes.status).toBe(200);
    const staleBody = await json<ContractLoanPlannerResponse>(staleRes);
    expect(staleBody.alreadySaved).toEqual({});

    // Back to before forDate: clearing with null removes it
    setVnDate('2026-06-01');
    const clearRes = await postJson(
      '/api/me/personal/loans/planner',
      owner.sid,
      { alreadySaved: { [ownerLoan.id]: null } },
      'PUT',
    );
    expect(clearRes.status).toBe(200);
    const clearBody = await json<ContractLoanPlannerResponse>(clearRes);
    expect(clearBody.alreadySaved).toEqual({});
  });

  it("wife's loan (paid_by other) is absent from planner loans and cover", async () => {
    setVnDate('2026-06-01');
    const { sid } = await setupUser('u-lp-other', 'Owner');
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 0 });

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
        { mode: 'fixed', amount: 35_000_000 },
        'PUT',
      ),
    );
    expect(plannerOnlyOther.loans).toEqual([]);
    expect(plannerOnlyOther.result).toBeNull();

    const getOnlyOther = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    expect(getOnlyOther.loans).toEqual([]);
    expect(getOnlyOther.result).toBeNull();

    const ownerLoan = await createLoan(sid, {
      name: 'HĐ chính',
      paidBy: 'owner',
      fundWalletId: wHouse,
    });
    const plannerWithOwner = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    expect(plannerWithOwner.loans.map((l) => l.id)).toEqual([ownerLoan.id]);

    const fundWithOwner = await json<ContractLoanFundView>(
      await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid)),
    );
    expect(fundWithOwner.cover).toBeGreaterThan(0);
    expect(fundWithOwner.cover).toBeLessThan(300_000_000);
    expect(fundWithOwner.target).toBe(fundWithOwner.cover);
  });

  it('POST /me/personal/loans/planner/adopt is removed and returns 404', async () => {
    setVnDate('2026-12-02');
    const { sid } = await setupUser('u-lp-no-adopt', 'Owner');

    const res = await postJson('/api/me/personal/loans/planner/adopt', sid, {
      plan: 'comfortable',
    });
    expect(res.status).toBe(404);
  });

  it('enforces personal switch off (403) and second account isolation (no leak / 404)', async () => {
    setVnDate('2026-12-02');
    const owner = await setupUser('u-lp-iso-1', 'Owner');
    const other = await setupUser('u-lp-iso-2', 'Other');
    const wHouse = await createWallet(owner.sid, { name: 'Quỹ nhà' });
    await createLoan(owner.sid, { fundWalletId: wHouse });
    await postJson(
      '/api/me/personal/loans/planner',
      owner.sid,
      { mode: 'fixed', amount: 35_000_000 },
      'PUT',
    );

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

    // Second account's planner sees own empty data (no leak)
    const otherPlanner = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(other.sid)),
    );
    expect(otherPlanner.setting).toBeNull();
    expect(otherPlanner.result).toBeNull();
    expect(otherPlanner.loans).toEqual([]);
    expect(otherPlanner.alreadySaved).toEqual({});
    expect(otherPlanner.incomeEstimate).toEqual({ amount: 0, months: [] });

    // Switch off -> 403 on planner and fund routes
    await switchOn('u-lp-iso-1', 0);
    expect((await call('/api/me/personal/loans/planner', as(owner.sid))).status).toBe(403);
    expect(
      (
        await postJson(
          '/api/me/personal/loans/planner',
          owner.sid,
          { mode: 'fixed', amount: 10_000_000 },
          'PUT',
        )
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

  it('planner GET and PUT stay within query budget (<= 50 queries)', async () => {
    setVnDate('2026-12-02');
    const userId = 'u-lp-budget';
    const { sid } = await setupUser(userId, 'Owner');
    const wMain = await createWallet(sid, { name: 'Bank', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 50_000_000 });
    await createLoan(sid, { name: 'HĐ 1', fundWalletId: wHouse });
    await createLoan(sid, { name: 'HĐ 2', fundWalletId: wHouse });
    await addTx(sid, {
      type: 'income',
      walletId: wMain,
      amount: 80_000_000,
      categoryId: `${userId}:salary`,
      date: '2026-11-05',
    });

    const getProbe = countingEnv();
    const getRes = await app.request('/api/me/personal/loans/planner', as(sid), getProbe.env);
    expect(getRes.status).toBe(200);
    expect(getProbe.counter.queries).toBeLessThanOrEqual(50);

    const putProbe = countingEnv();
    const putRes = await app.request(
      '/api/me/personal/loans/planner',
      {
        method: 'PUT',
        headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'fixed', amount: 35_000_000 }),
      },
      putProbe.env,
    );
    expect(putRes.status).toBe(200);
    expect(putProbe.counter.queries).toBeLessThanOrEqual(50);
  });

  it('suggestion uses the loan cover as the fund target (without collected) and skips paid-off loans', async () => {
    setVnDate('2026-06-01');
    const { sid } = await setupUser('u-lp-hook', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 500_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà', startAmount: 50_000_000 });
    const kEtf = await createKind(sid, 'ETF');

    const setFundRes = await postJson(
      `/api/me/personal/allocation/wallets/${wHouse}`,
      sid,
      { fund: { target: 1_000_000, targetCurrency: 'VND', dueMmdd: '12-31', priority: false } },
      'PUT',
    );
    expect(setFundRes.status).toBe(200);

    const loan = await createLoan(sid, { fundWalletId: wHouse });

    await createPlan(sid, {
      name: 'Kế hoạch',
      roundStep: 1,
      priorityCapPct: 100,
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });

    // Planner picks up paydayDay = 5 from current plan's day trigger
    const planner = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    expect(planner.paydayDay).toBe(5);

    const fundRes = await call(`/api/me/personal/loans/funds/${wHouse}`, as(sid));
    expect(fundRes.status).toBe(200);
    const fund = await json<ContractLoanFundView>(fundRes);
    expect(fund.coverMonths).toBe(12);
    expect(fund.stressMicro).toBe(20_000);
    expect(fund.target).toBe(fund.cover);
    expect(fund.have).toBe(50_000_000);
    expect(fund.cover).toBeGreaterThan(50_000_000);

    const suggestRes = await postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 400_000_000,
      sourceWalletId: wSalary,
    });
    expect(suggestRes.status).toBe(200);
    const suggest = await json<SuggestResponse>(suggestRes);

    const coverLine = suggest.lines.find(
      (l) => l.key === `fixed:loan-cover:${wHouse}` && l.walletId === wHouse,
    );
    expect(coverLine).toBeDefined();
    expect(coverLine!.amount).toBe(fund.cover - fund.have);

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

    // Pay off the loan -> loadLoanFundOverrides skips paid-off loans
    await postJson(`/api/me/personal/loans/${loan.id}/payments`, sid, {
      part: 'principal',
      amount: 2_000_000_000,
      date: '2026-06-01',
      source: 'other',
    });
    const suggestAfter = await json<SuggestResponse>(
      await postJson('/api/me/personal/allocation/suggest', sid, {
        amount: 50_000_000,
        sourceWalletId: wSalary,
      }),
    );
    expect(
      suggestAfter.lines.find(
        (l) => l.key === `fixed:loan-cover:${wHouse}` && l.walletId === wHouse,
      ),
    ).toBeUndefined();
  });

  it('stress and months are editable and change the cover target', async () => {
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
    expect(
      (
        await postJson(
          `/api/me/personal/loans/funds/${wHouse}`,
          sid,
          { coverMonths: 0 },
          'PUT',
        )
      ).status,
    ).toBe(422);

    // Wallet with no linked loan is rejected with 422
    const wUnlinked = await createWallet(sid, { name: 'Ví khác' });
    expect(
      (
        await postJson(
          `/api/me/personal/loans/funds/${wUnlinked}`,
          sid,
          { coverMonths: 6 },
          'PUT',
        )
      ).status,
    ).toBe(422);
  });

  it('fixed-day trigger queues one suggestion on that day, not twice, and skips personal-off users', async () => {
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

    const listed = (
      await json<AllocPlansResponse>(await call('/api/me/personal/allocation/plans', as(sid)))
    ).plans;
    expect(listed[0]!.trigger.dayOfMonth).toBe(5);

    const rWrongDay = await runAllocDayTriggers(env, new Date('2026-12-04T08:00:00.000Z'));
    expect(rWrongDay.queued).toBe(0);

    const rDay1 = await runAllocDayTriggers(env, new Date('2026-12-05T08:00:00.000Z'));
    expect(rDay1.queued).toBe(1);

    const rDay2 = await runAllocDayTriggers(env, new Date('2026-12-05T12:00:00.000Z'));
    expect(rDay2.queued).toBe(0);

    const planned = (
      await json<PlannedItemsResponse>(await call('/api/me/personal/planned', as(sid)))
    ).items;
    const suggestions = planned.filter((i) => i.kind === 'alloc_suggestion');
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]!.dueOn).toBe('2026-12-05');

    const row = await env.DB.prepare('SELECT ref_key FROM personal_planned_items WHERE id = ?')
      .bind(suggestions[0]!.id)
      .first<{ ref_key: string }>();
    expect(row?.ref_key).toBe(`${plan.id}:day:2026-12-05`);

    // Personal switch off -> skips
    await switchOn('u-lp-day', 0);
    setVnDate('2026-12-07');
    const resOff = await runAllocDayTriggers(env, new Date('2026-12-07T08:00:00.000Z'));
    expect(resOff.queued).toBe(0);
  });
});
