import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  ContractLoanPlannerResponse,
  ContractLoanResponse,
  TermDepositView,
  WalletDetailResponse,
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

async function createSavingWallet(
  sid: string,
  name: string,
  startAmount: number,
): Promise<string> {
  const res = await addWallet(sid, {
    name,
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
  amount: number,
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

describe('loan planner deposit-to-bill pairings', () => {
  it('pairs a deposit ending 2027-01-10 with the 2027-01-15 bill and includes its share in depositBills', async () => {
    setVnDate('2026-12-05');
    const sid = await setupUser('u-lpdb-pair');
    const walletId = await createSavingWallet(sid, 'Quỹ nhà', 200_000_000);
    const loan = await createLoan(sid, walletId);

    // Small deposit: returnAmount is well below the ~16.1M monthly bill -> covered = false
    const dep = await createDeposit(sid, walletId, '2026-12-01', '2027-01-10', 5_000_000);

    const body = await planner(sid);
    expect(body.depositPairings).toHaveLength(1);
    const pairing = body.depositPairings![0]!;
    expect(pairing.depositId).toBe(dep.id);
    expect(pairing.reason).toBeNull();
    expect(pairing.bill).not.toBeNull();
    expect(pairing.bill!.loanId).toBe(loan.id);
    expect(pairing.bill!.loanName).toBe(loan.name);
    expect(pairing.bill!.date).toBe('2027-01-15');
    expect(pairing.bill!.amount).toBe(dep.returnAmount);
    expect(pairing.bill!.covered).toBe(false);

    expect(body.depositBills).toHaveLength(1);
    expect(body.depositBills![0]).toMatchObject({
      loanId: loan.id,
      loanName: loan.name,
      walletId,
      date: '2027-01-15',
      total: dep.returnAmount,
      deposits: [{ depositId: dep.id, endDate: '2027-01-10', amount: dep.returnAmount }],
    });
    expect(body.depositBills![0]!.short).toBeGreaterThan(0);
  });

  it('pairs a deposit ending ON a bill date with that same bill and marks covered when large enough', async () => {
    setVnDate('2026-12-05');
    const sid = await setupUser('u-lpdb-on-date');
    const walletId = await createSavingWallet(sid, 'Quỹ nhà', 200_000_000);
    const loan = await createLoan(sid, walletId);

    // Large deposit ending directly on the 2027-01-15 bill date -> covered = true
    const dep = await createDeposit(sid, walletId, '2026-12-01', '2027-01-15', 50_000_000);

    const body = await planner(sid);
    expect(body.depositPairings).toHaveLength(1);
    const pairing = body.depositPairings![0]!;
    expect(pairing.depositId).toBe(dep.id);
    expect(pairing.reason).toBeNull();
    expect(pairing.bill).not.toBeNull();
    expect(pairing.bill!.loanId).toBe(loan.id);
    expect(pairing.bill!.date).toBe('2027-01-15');
    expect(pairing.bill!.covered).toBe(true);
    expect(pairing.bill!.amount).toBe(pairing.bill!.estimate);
  });

  it('gives bill: null and reason: no_loan for a deposit in a second saving wallet with no loan, and preserves upcomingReturns order', async () => {
    setVnDate('2026-12-05');
    const sid = await setupUser('u-lpdb-multi');
    const loanWalletId = await createSavingWallet(sid, 'Quỹ nhà', 200_000_000);
    const otherWalletId = await createSavingWallet(sid, 'Quỹ riêng', 200_000_000);
    const loan = await createLoan(sid, loanWalletId);

    // Create in reverse end-date order so upcomingReturns sorting is exercised
    const dLate = await createDeposit(sid, loanWalletId, '2026-12-01', '2027-01-15', 50_000_000);
    const dNoLoan = await createDeposit(sid, otherWalletId, '2026-12-01', '2027-01-12', 10_000_000);
    const dEarly = await createDeposit(sid, loanWalletId, '2026-12-01', '2027-01-10', 5_000_000);

    const body = await planner(sid);
    expect(body.upcomingReturns!.map((r) => r.depositId)).toEqual([
      dEarly.id,
      dNoLoan.id,
      dLate.id,
    ]);
    expect(body.depositPairings!.map((p) => p.depositId)).toEqual(
      body.upcomingReturns!.map((r) => r.depositId),
    );

    const noLoanPairing = body.depositPairings!.find((p) => p.depositId === dNoLoan.id)!;
    expect(noLoanPairing).toEqual({
      depositId: dNoLoan.id,
      bill: null,
      reason: 'no_loan',
    });

    const earlyPairing = body.depositPairings!.find((p) => p.depositId === dEarly.id)!;
    expect(earlyPairing.bill?.loanId).toBe(loan.id);
    expect(earlyPairing.bill?.date).toBe('2027-01-15');
    expect(earlyPairing.bill?.covered).toBe(true);
  });

  it('returns empty depositPairings and depositBills when there are no deposits', async () => {
    setVnDate('2026-12-05');
    const sid = await setupUser('u-lpdb-empty');
    const walletId = await createSavingWallet(sid, 'Quỹ nhà', 1_000_000);
    await createLoan(sid, walletId);

    const body = await planner(sid);
    expect(body.upcomingReturns).toEqual([]);
    expect(body.depositPairings).toEqual([]);
    expect(body.depositBills).toEqual([]);
  });
});
