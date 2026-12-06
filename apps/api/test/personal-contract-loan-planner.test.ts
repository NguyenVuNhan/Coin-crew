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

async function acceptAndConfirmTransfer(
  sid: string,
  opts: {
    date: string;
    planId: string;
    sourceWalletId: string;
    toWalletId: string;
    amount: number;
    parts: { kindId: string | null; amount: number; lineId?: string; reason?: string }[];
    confirm?: boolean;
    skip?: boolean;
  },
): Promise<{ plannedItemId: string; transactionId: string | null }> {
  setVnDate(opts.date);
  const acceptRes = await postJson('/api/me/personal/allocation/accept', sid, {
    amount: opts.amount,
    planId: opts.planId,
    sourceWalletId: opts.sourceWalletId,
    lines: [
      {
        walletId: opts.toWalletId,
        amount: opts.amount,
        parts: opts.parts,
      },
    ],
  });
  expect(acceptRes.status).toBe(200);
  const accepted = await json<AcceptResponse>(acceptRes);
  expect(accepted.items).toHaveLength(1);
  const plannedItemId = accepted.items[0]!.id;

  if (opts.skip) {
    const skipRes = await postJson(`/api/me/personal/planned/${plannedItemId}/skip`, sid, {});
    expect(skipRes.status).toBe(200);
    return { plannedItemId, transactionId: null };
  }

  if (opts.confirm === false) {
    return { plannedItemId, transactionId: null };
  }

  const confirmRes = await postJson(`/api/me/personal/planned/${plannedItemId}/confirm`, sid, {});
  expect(confirmRes.status).toBe(200);
  const confirmed = await json<{ transactionId: string | null }>(confirmRes);
  return { plannedItemId, transactionId: confirmed.transactionId };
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

describe('personal contract loan planner v3, counted savings, cover and #122 hook', () => {
  it('GET: loan not in the current plan -> planLine null, result null', async () => {
    setVnDate('2026-12-02');
    const { sid } = await setupUser('u-lp-empty', 'Owner');
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    const loan = await createLoan(sid, { fundWalletId: wHouse });

    const res = await call('/api/me/personal/loans/planner', as(sid));
    expect(res.status).toBe(200);
    const body = await json<ContractLoanPlannerResponse>(res);

    expect(body.incomeEstimate).toEqual({ amount: 0, months: [] });
    expect(body.paydayDay).toBe(1);
    expect(body.loans).toHaveLength(1);
    expect(body.loans[0]).toEqual({
      id: loan.id,
      name: loan.name,
      rateMicro: 95_000,
      principalLeft: 2_000_000_000,
      planLine: null,
      counted: { forDate: '2026-12-15', total: 0, transfers: [] },
      typed: null,
      result: null,
    });
  });

  it('GET: fixed line -> planLine.perPayday = amount and result.loans[0].loanId = loan', async () => {
    setVnDate('2026-12-02');
    const { sid } = await setupUser('u-lp-fixed', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    const kEtf = await createKind(sid, 'ETF');
    const loan = await createLoan(sid, { fundWalletId: wHouse });

    const plan = await createPlan(sid, {
      name: 'Kế hoạch chính',
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: loan.id, mode: 'fixed', amount: 35_000_000 }],
    });

    const getRes = await call('/api/me/personal/loans/planner', as(sid));
    expect(getRes.status).toBe(200);
    const body = await json<ContractLoanPlannerResponse>(getRes);

    expect(body.paydayDay).toBe(5);
    expect(body.loans).toHaveLength(1);
    const lv = body.loans[0]!;
    expect(lv.planLine).toEqual({
      planId: plan.id,
      planName: 'Kế hoạch chính',
      mode: 'fixed',
      amount: 35_000_000,
      bps: null,
      perPayday: 35_000_000,
    });
    expect(lv.result).not.toBeNull();
    expect(lv.result!.monthlyAmount).toBe(35_000_000);
    expect(lv.result!.loans).toHaveLength(1);
    expect(lv.result!.loans[0]!.loanId).toBe(loan.id);
    expect(lv.result!.loans[0]!.interestSaving).toBeGreaterThan(0);
    expect(lv.result!.loans[0]!.principal).toBeGreaterThan(0);
  });

  it('GET: percent line uses incomeEstimate.amount (3-month average excluding transfers, excluded, incomplete month)', async () => {
    setVnDate('2026-12-02');
    const userId = 'u-lp-percent';
    const { sid } = await setupUser(userId, 'Owner');
    const wMain = await createWallet(sid, { name: 'Bank', startAmount: 100_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    const kEtf = await createKind(sid, 'ETF');
    const loan = await createLoan(sid, { fundWalletId: wHouse });

    const plan = await createPlan(sid, {
      name: 'Kế hoạch %',
      trigger: { walletId: wMain, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: loan.id, mode: 'percent', bps: 3000 }],
    });

    // Without income history -> perPayday 0 and result null
    const emptyBody = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    expect(emptyBody.loans[0]!.planLine?.perPayday).toBe(0);
    expect(emptyBody.loans[0]!.result).toBeNull();

    const incomeCat = `${userId}:salary`;
    // 2026-09 = 80M, 2026-10 = empty (skipped), 2026-11 = 100M -> avg = 90M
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
    // Older than 3 complete months -> ignored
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
    // Excluded income -> ignored
    await addTx(sid, {
      type: 'income',
      walletId: wMain,
      amount: 50_000_000,
      categoryId: incomeCat,
      date: '2026-10-12',
      excludeFromReports: true,
    });
    // Incomplete current month -> ignored
    await addTx(sid, {
      type: 'income',
      walletId: wMain,
      amount: 200_000_000,
      categoryId: incomeCat,
      date: '2026-12-01',
    });

    const getRes = await call('/api/me/personal/loans/planner', as(sid));
    expect(getRes.status).toBe(200);
    const body = await json<ContractLoanPlannerResponse>(getRes);

    expect(body.incomeEstimate).toEqual({
      amount: 90_000_000,
      months: ['2026-09', '2026-11'],
    });
    const lv = body.loans[0]!;
    expect(lv.planLine).toEqual({
      planId: plan.id,
      planName: 'Kế hoạch %',
      mode: 'percent',
      amount: null,
      bps: 3000,
      perPayday: 27_000_000,
    });
    expect(lv.result).not.toBeNull();
    expect(lv.result!.monthlyAmount).toBe(27_000_000);
  });

  it('counted: sums confirmed loan-int transfers after lastInterestDate; ignores before lastInterestDate, waiting, and skipped', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-lp-counted', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 200_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    const kEtf = await createKind(sid, 'ETF');

    const loan = await createLoan(sid, {
      startDate: '2024-12-25',
      endDate: '2035-12-25',
      interest: { kind: 'yearly', mmdd: '12-25' },
      rates: [{ fromDate: '2024-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
      fundWalletId: wHouse,
    });
    const plan = await createPlan(sid, {
      name: 'Kế hoạch chính',
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: loan.id, mode: 'fixed', amount: 35_000_000 }],
    });

    // Confirmed BEFORE lastInterestDate (2025-12-25) -> ignored
    await acceptAndConfirmTransfer(sid, {
      date: '2025-11-05',
      planId: plan.id,
      sourceWalletId: wSalary,
      toWalletId: wHouse,
      amount: 10_000_000,
      parts: [{ kindId: null, amount: 10_000_000, lineId: `loan-int:${loan.id}` }],
    });

    // Two confirmed AFTER lastInterestDate (2025-12-25) -> summed
    const t1 = await acceptAndConfirmTransfer(sid, {
      date: '2026-02-05',
      planId: plan.id,
      sourceWalletId: wSalary,
      toWalletId: wHouse,
      amount: 15_000_000,
      parts: [{ kindId: null, amount: 15_000_000, lineId: `loan-int:${loan.id}` }],
    });
    const t2 = await acceptAndConfirmTransfer(sid, {
      date: '2026-03-05',
      planId: plan.id,
      sourceWalletId: wSalary,
      toWalletId: wHouse,
      amount: 16_000_000,
      parts: [{ kindId: null, amount: 16_000_000, lineId: `loan-int:${loan.id}` }],
    });

    // Waiting (unconfirmed) -> ignored
    await acceptAndConfirmTransfer(sid, {
      date: '2026-04-05',
      planId: plan.id,
      sourceWalletId: wSalary,
      toWalletId: wHouse,
      amount: 12_000_000,
      parts: [{ kindId: null, amount: 12_000_000, lineId: `loan-int:${loan.id}` }],
      confirm: false,
    });

    // Skipped -> ignored
    await acceptAndConfirmTransfer(sid, {
      date: '2026-05-05',
      planId: plan.id,
      sourceWalletId: wSalary,
      toWalletId: wHouse,
      amount: 14_000_000,
      parts: [{ kindId: null, amount: 14_000_000, lineId: `loan-int:${loan.id}` }],
      skip: true,
    });

    setVnDate('2026-06-05');
    const body = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    const lv = body.loans[0]!;
    expect(lv.counted.forDate).toBe('2026-12-25');
    expect(lv.counted.total).toBe(31_000_000);
    expect(lv.counted.transfers).toEqual([
      {
        plannedItemId: t1.plannedItemId,
        transactionId: t1.transactionId!,
        date: '2026-02-05',
        amount: 15_000_000,
      },
      {
        plannedItemId: t2.plannedItemId,
        transactionId: t2.transactionId!,
        date: '2026-03-05',
        amount: 16_000_000,
      },
    ]);
  });

  it('counted: merged transfer caps by part and tx amount; editing tx updates count; deleting tx drops it', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-lp-merged', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 200_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    const kEtf = await createKind(sid, 'ETF');

    const loan = await createLoan(sid, {
      startDate: '2025-12-25',
      endDate: '2035-12-25',
      interest: { kind: 'yearly', mmdd: '12-25' },
      rates: [{ fromDate: '2025-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
      fundWalletId: wHouse,
    });
    const plan = await createPlan(sid, {
      name: 'Kế hoạch chính',
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: loan.id, mode: 'fixed', amount: 35_000_000 }],
    });

    // Merged transfer: loan-int 3M + loan-prin 20M = 23M
    const merged = await acceptAndConfirmTransfer(sid, {
      date: '2026-03-05',
      planId: plan.id,
      sourceWalletId: wSalary,
      toWalletId: wHouse,
      amount: 23_000_000,
      parts: [
        { kindId: null, amount: 3_000_000, lineId: `loan-int:${loan.id}` },
        { kindId: null, amount: 20_000_000, lineId: `loan-prin:${loan.id}` },
      ],
    });
    expect(merged.transactionId).not.toBeNull();

    setVnDate('2026-06-05');
    const initial = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    expect(initial.loans[0]!.counted.total).toBe(3_000_000);
    expect(initial.loans[0]!.counted.transfers).toHaveLength(1);
    expect(initial.loans[0]!.counted.transfers[0]!.amount).toBe(3_000_000);

    // Edit transaction down to 2M -> counts 2M
    const patchRes = await postJson(
      `/api/me/personal/transactions/${merged.transactionId}`,
      sid,
      {
        type: 'transfer',
        fromWalletId: wSalary,
        toWalletId: wHouse,
        amountSent: 2_000_000,
        date: '2026-03-05',
      },
      'PATCH',
    );
    expect(patchRes.status).toBe(200);

    const afterEdit = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    expect(afterEdit.loans[0]!.counted.total).toBe(2_000_000);
    expect(afterEdit.loans[0]!.counted.transfers[0]!.amount).toBe(2_000_000);

    // Delete transaction -> drops it
    const delRes = await call(`/api/me/personal/transactions/${merged.transactionId}`, {
      method: 'DELETE',
      ...as(sid),
    });
    expect(delRes.status).toBe(200);

    const afterDel = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    expect(afterDel.loans[0]!.counted.total).toBe(0);
    expect(afterDel.loans[0]!.counted.transfers).toEqual([]);
  });

  it('alreadySaved passed to engine = counted.total + typed.amount when typed.forDate equals nextInterestDate', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-lp-combined', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương', startAmount: 300_000_000 });
    const wHouse = await createWallet(sid, { name: 'Quỹ nhà' });
    const kEtf = await createKind(sid, 'ETF');

    const loan = await createLoan(sid, {
      startDate: '2025-12-25',
      endDate: '2035-12-25',
      interest: { kind: 'yearly', mmdd: '12-25' },
      rates: [{ fromDate: '2025-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
      fundWalletId: wHouse,
    });
    const plan = await createPlan(sid, {
      name: 'Kế hoạch chính',
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [{ loanId: loan.id, mode: 'fixed', amount: 35_000_000 }],
    });

    // Baseline saving with 0 saved
    const baseBody = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    const baseSaving = baseBody.loans[0]!.result!.loans[0]!.interestSaving;
    const billEst = baseBody.loans[0]!.result!.loans[0]!.billEstimate;
    expect(baseSaving).toBeGreaterThan(0);

    // Counted transfer of 100M
    await acceptAndConfirmTransfer(sid, {
      date: '2026-05-05',
      planId: plan.id,
      sourceWalletId: wSalary,
      toWalletId: wHouse,
      amount: 100_000_000,
      parts: [{ kindId: null, amount: 100_000_000, lineId: `loan-int:${loan.id}` }],
    });

    setVnDate('2026-06-05');
    // Typed amount of remaining bill so counted + typed >= billEst -> interestSaving drops to 0
    const typedAmt = Math.max(1_000_000, billEst - 100_000_000 + 5_000_000);
    const putRes = await postJson(
      '/api/me/personal/loans/planner',
      sid,
      {
        alreadySaved: {
          [loan.id]: { amount: typedAmt, forDate: '2026-12-25' },
        },
      },
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const combined = await json<ContractLoanPlannerResponse>(putRes);
    const lv = combined.loans[0]!;
    expect(lv.counted.total).toBe(100_000_000);
    expect(lv.typed).toEqual({ amount: typedAmt, forDate: '2026-12-25' });
    expect(lv.result!.loans[0]!.interestSaving).toBe(0);
    expect(lv.result!.loans[0]!.principal).toBe(35_000_000);

    // If typed.forDate does NOT match nextInterestDate, only counted.total is passed to the engine
    const mismatchRes = await postJson(
      '/api/me/personal/loans/planner',
      sid,
      {
        alreadySaved: {
          [loan.id]: { amount: typedAmt, forDate: '2027-12-25' },
        },
      },
      'PUT',
    );
    expect(mismatchRes.status).toBe(200);
    const mismatch = await json<ContractLoanPlannerResponse>(mismatchRes);
    const savingWithCountedOnly = mismatch.loans[0]!.result!.loans[0]!.interestSaving;
    expect(savingWithCountedOnly).toBeGreaterThan(0);
    expect(savingWithCountedOnly).toBeLessThan(baseSaving);
  });

  it('PUT accepts only alreadySaved; mode/amount/percent are ignored', async () => {
    setVnDate('2026-06-01');
    const { sid } = await setupUser('u-lp-put-only', 'Owner');
    const loan = await createLoan(sid, {
      startDate: '2025-12-25',
      endDate: '2035-12-25',
      interest: { kind: 'yearly', mmdd: '12-25' },
      rates: [{ fromDate: '2025-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
    });

    // Sending bogus mode/amount/percent does NOT fail validation and does NOT affect planLine/result
    const putRes = await postJson(
      '/api/me/personal/loans/planner',
      sid,
      {
        mode: 'bogus',
        amount: -999,
        percent: 999,
        alreadySaved: { [loan.id]: { amount: 12_000_000, forDate: '2026-12-25' } },
      },
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const body = await json<ContractLoanPlannerResponse>(putRes);
    expect(body.loans[0]!.planLine).toBeNull();
    expect(body.loans[0]!.result).toBeNull();
    expect(body.loans[0]!.typed).toEqual({ amount: 12_000_000, forDate: '2026-12-25' });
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
        alreadySaved: { [ownerLoan.id]: { amount: 50_000_000, forDate: '2026-12-25' } },
      },
      'PUT',
    );
    expect(okRes.status).toBe(200);
    const okBody = await json<ContractLoanPlannerResponse>(okRes);
    expect(okBody.loans[0]!.typed).toEqual({ amount: 50_000_000, forDate: '2026-12-25' });

    // When time moves past forDate (2026-12-26), stale alreadySaved is not returned
    setVnDate('2026-12-26');
    const staleRes = await call('/api/me/personal/loans/planner', as(owner.sid));
    expect(staleRes.status).toBe(200);
    const staleBody = await json<ContractLoanPlannerResponse>(staleRes);
    expect(staleBody.loans[0]!.typed).toBeNull();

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
    expect(clearBody.loans[0]!.typed).toBeNull();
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

    const getOnlyOther = await json<ContractLoanPlannerResponse>(
      await call('/api/me/personal/loans/planner', as(sid)),
    );
    expect(getOnlyOther.loans).toEqual([]);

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
    expect(otherPlanner.loans).toEqual([]);
    expect(otherPlanner.incomeEstimate).toEqual({ amount: 0, months: [] });

    // Switch off -> 403 on planner and fund routes
    await switchOn('u-lp-iso-1', 0);
    expect((await call('/api/me/personal/loans/planner', as(owner.sid))).status).toBe(403);
    expect(
      (
        await postJson(
          '/api/me/personal/loans/planner',
          owner.sid,
          { alreadySaved: {} },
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
    const kEtf = await createKind(sid, 'ETF');
    const l1 = await createLoan(sid, { name: 'HĐ 1', fundWalletId: wHouse });
    const l2 = await createLoan(sid, { name: 'HĐ 2', fundWalletId: wHouse });
    await createPlan(sid, {
      name: 'Kế hoạch chính',
      trigger: { walletId: wMain, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
      loans: [
        { loanId: l1.id, mode: 'fixed', amount: 25_000_000 },
        { loanId: l2.id, mode: 'percent', bps: 1500 },
      ],
    });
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
        body: JSON.stringify({
          alreadySaved: { [l1.id]: { amount: 5_000_000, forDate: '2026-12-15' } },
        }),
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
