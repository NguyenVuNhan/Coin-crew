import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import {
  depositInterest,
  type ContractLoanPlannerResponse,
  type ContractLoanResponse,
  type TermDepositView,
  type WalletDetailResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function setVnDate(ymd: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${ymd}T08:00:00.000Z`));
}

afterEach(async () => {
  vi.useRealTimers();
  await env.DB.prepare('DELETE FROM personal_term_deposits').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_fees').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_rates').run();
  await env.DB.prepare('DELETE FROM personal_contract_loans').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
});

async function setupUser(userId: string): Promise<string> {
  const sid = await memberSid(userId, 'Owner');
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  return sid;
}

async function createSavingWallet(sid: string, startAmount: number): Promise<string> {
  const res = await addWallet(sid, {
    name: 'Quỹ nhà',
    currency: 'VND',
    kind: 'saving',
    startAmount,
    startDate: '2026-01-01',
  });
  expect(res.status).toBe(201);
  return (await json<WalletDetailResponse>(res)).wallet.id;
}

async function createLoan(sid: string, fundWalletId: string | null) {
  const res = await postJson('/api/me/personal/loans', sid, {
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
    fundWalletId,
    rates: [{ fromDate: '2026-01-01', partAMicro: 70_000, partBMicro: 25_000 }],
    fees: [],
  });
  expect(res.status).toBe(201);
  return (await json<ContractLoanResponse>(res)).loan;
}

async function createDeposit(
  sid: string,
  walletId: string,
  startDate: string,
  endDate: string,
  amount = 50_000_000,
): Promise<TermDepositView> {
  const res = await postJson('/api/me/personal/deposits', sid, {
    walletId,
    amount,
    rateBps: 500,
    startDate,
    endDate,
  });
  expect(res.status).toBe(201);
  return (await json<{ deposit: TermDepositView }>(res)).deposit;
}

async function planner(sid: string): Promise<ContractLoanPlannerResponse> {
  const res = await call('/api/me/personal/loans/planner', as(sid));
  expect(res.status).toBe(200);
  return json<ContractLoanPlannerResponse>(res);
}

const SHORT = 600_000;

/** Wallet free balance = bill − 600k once a 50M deposit has left it; returns ids + bill. */
async function setupLoanWithShortFund(userId: string) {
  setVnDate('2026-12-05');
  const sid = await setupUser(userId);
  // 2B at 9.5% for 2026-11-15 -> 2026-12-15 (30 days).
  const bill = 15_616_438;
  const walletId = await createSavingWallet(sid, bill - SHORT + 50_000_000);
  const loan = await createLoan(sid, walletId);
  expect(loan.state.nextInterestDate).toBe('2026-12-15');
  expect(loan.state.nextInterestEstimate).toBe(bill);
  return { sid, walletId, loan, bill };
}

describe('loan planner counts term deposits from their end date', () => {
  it('a deposit ending after the next bill is not counted and shows as lockedAfterNextBill', async () => {
    const { sid, walletId, loan, bill } = await setupLoanWithShortFund('u-lpd-locked');
    const dep = await createDeposit(sid, walletId, '2026-06-20', '2026-12-20');
    expect(dep.returnAmount).toBe(51_253_425);

    const body = await planner(sid);
    const lv = body.loans.find((l) => l.id === loan.id)!;
    expect(lv.nextInterestBill).toEqual({ date: '2026-12-15', estimate: bill });
    expect(lv.saved).toBe(bill - SHORT);
    expect(lv.lockedAfterNextBill).toEqual({ amount: 51_253_425, endDate: '2026-12-20' });
  });

  it('a deposit ending on or before the next bill fills the bill and nothing is locked', async () => {
    const { sid, walletId, loan, bill } = await setupLoanWithShortFund('u-lpd-counted');
    await createDeposit(sid, walletId, '2026-06-20', '2026-12-10');

    const body = await planner(sid);
    const lv = body.loans.find((l) => l.id === loan.id)!;
    expect(lv.saved).toBe(bill);
    expect(lv.lockedAfterNextBill).toBeNull();
  });

  it('upcomingReturns lists active deposits only, sorted by end date, with whole-month terms', async () => {
    setVnDate('2026-12-05');
    const sid = await setupUser('u-lpd-upcoming');
    const walletId = await createSavingWallet(sid, 200_000_000);
    // Already ended on creation -> matured, must not be listed.
    await createDeposit(sid, walletId, '2026-03-01', '2026-09-01');
    const later = await createDeposit(sid, walletId, '2026-06-20', '2026-12-20');
    const sooner = await createDeposit(sid, walletId, '2026-06-20', '2026-12-10');

    const body = await planner(sid);
    expect(body.loans).toEqual([]);
    expect(body.upcomingReturns).toEqual([
      {
        depositId: sooner.id,
        walletId,
        endDate: '2026-12-10',
        returnAmount: 50_000_000 + depositInterest(50_000_000, 500, '2026-06-20', '2026-12-10'),
        termMonths: null,
      },
      {
        depositId: later.id,
        walletId,
        endDate: '2026-12-20',
        returnAmount: 51_253_425,
        termMonths: 6,
      },
    ]);
  });

  it('always fills upcomingReturns and lockedAfterNextBill when there are no deposits', async () => {
    setVnDate('2026-12-05');
    const sid = await setupUser('u-lpd-none');
    const walletId = await createSavingWallet(sid, 1_000_000);
    const loan = await createLoan(sid, walletId);

    const body = await planner(sid);
    expect(body.upcomingReturns).toEqual([]);
    const lv = body.loans.find((l) => l.id === loan.id)!;
    expect(lv.lockedAfterNextBill).toBeNull();
    expect(lv.saved).toBe(1_000_000);
  });
});
