import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { depositInterest, type LoanOverview, type ManualLoanResponse } from '@cc/core';
import { runTermDeposits } from '../src/personal/termDepositJob';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const owner = 'linked-owner';
const M = 1_000_000;
const bill = 120 * M;
const today = '2026-12-20';
const maturity = '2027-06-10';
const june = '2027-06-20';
const interest = depositInterest(bill, 600, today, maturity);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(today + 'T08:00:00Z'));
});
afterEach(() => vi.useRealTimers());

async function setup(startAmount = 300 * M, openingPrincipal = 580 * M) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  await seedLegacyStarters(owner);
  async function create<T>(path: string, data: unknown) {
    const response = await postJson(base + path, sid, data);
    const result = await json<T>(response);
    expect(response.status, JSON.stringify(result)).toBe(201);
    return result;
  }
  const { loan, schedule } = await create<ManualLoanResponse>('/loans/manual', {
    requestId: 'open', name: 'Loan', openingDate: '2026-01-01', openingPrincipal, monthlyTarget: 40 * M,
    rows: openingPrincipal ? [{ type: 'annual', date: june, principal: bill, interest: 0 }] : [],
  });
  async function wallet(name: string) {
    const response = await addWallet(sid, { name, kind: 'saving', startAmount, startDate: '2026-01-01' });
    expect(response.status).toBe(201);
    return (await json<{ wallet: { id: string } }>(response)).wallet.id;
  }
  const walletId = await wallet('Savings');
  async function deposit(amount: number, endDate: string, startDate = today, bank = walletId) {
    const result = await create<{ deposit: { id: string } }>('/deposits', {
      walletId: bank, amount, rateBps: 600, startDate, endDate, requestId: crypto.randomUUID(),
    });
    await env.DB.prepare('UPDATE personal_term_deposits SET loan_id = ? WHERE user_id = ? AND id = ?')
      .bind(loan.id, owner, result.deposit.id).run();
    return result.deposit.id;
  }
  const path = `${base}/loans/${loan.id}`;
  async function read() {
    const response = await call(path + '/readiness', { headers: { Cookie: `sid=${sid}` } });
    expect(response.status).toBe(200);
    return json<LoanOverview & { surplusSnapshotVersion: number }>(response);
  }
  return { sid, loan, schedule, wallet, walletId, deposit, path, read, create };
}

async function matured(startAmount = bill) {
  const ctx = await setup(startAmount);
  const depositId = await ctx.deposit(bill, maturity);
  vi.setSystemTime(new Date('2027-06-11T08:00:00Z'));
  expect((await runTermDeposits(env, new Date())).matured).toBe(1);
  return { ...ctx, depositId };
}

it('counts active savings in every wallet', async () => {
  const { wallet, deposit, read, walletId } = await setup();
  const second = await wallet('Second');
  const firstId = await deposit(60 * M, maturity);
  const secondId = await deposit(40 * M, june, today, second);
  const result = await read();
  expect(result).toMatchObject({ totalReserved: 100 * M, earnedInterest: 0, returnedSavings: [] });
  expect(result.holdingsByWallet).toHaveLength(2);
  expect(result.holdingsByWallet).toEqual(expect.arrayContaining([
    expect.objectContaining({ walletId, holdings: [expect.objectContaining({ depositId: firstId, amount: 60 * M })] }),
    expect.objectContaining({ walletId: second, holdings: [expect.objectContaining({ depositId: secondId, amount: 40 * M })] }),
  ]));
});

it('linking changes no debt', async () => {
  const { loan, deposit, read } = await setup();
  const count = () => env.DB.prepare('SELECT count(*) AS n FROM personal_loan_payment_allocations WHERE user_id = ? AND loan_id = ?')
    .bind(owner, loan.id).first<number>('n');
  const before = await read();
  const payments = await count();
  await deposit(bill, maturity);
  expect((await read()).outstandingPrincipal).toBe(before.outstandingPrincipal);
  expect(await count()).toBe(payments);
});

it('a saving that ends before the bill keeps it covered', async () => {
  const { read, depositId, walletId } = await matured();
  expect(await read()).toMatchObject({
    totalReserved: 0, holdingsByWallet: [], annualGaps: [{ covered: bill }],
    returnedSavings: [{ depositId, walletId, walletName: 'Savings', amount: bill + interest, returnedOn: maturity }],
  });
});

it('spending the returned money uncovers the bill', async () => {
  const { walletId, wallet, create, read } = await matured();
  await create('/transactions', {
    type: 'transfer', fromWalletId: walletId, toWalletId: await wallet('Other'),
    date: '2027-06-11', amountSent: 100 * M, requestId: 'transfer',
  });
  expect((await read()).annualGaps[0]!.covered).toBe(20 * M + interest);
});

it('paying the bill clears the returned money', async () => {
  const { walletId, create, loan, schedule, read } = await matured(300 * M);
  await create('/transactions', {
    type: 'expense', walletId, categoryId: owner + ':food', amount: bill, date: '2027-06-11', requestId: 'payment',
    loanAllocation: { loanId: loan.id, dueId: schedule.rows[0]!.id, principal: bill, interest: 0, fee: 0, revision: 0 },
  });
  expect((await read()).returnedSavings).toMatchObject([{ amount: interest }]);
});

it("a saving waiting for the job still covers today's bill", async () => {
  const { deposit, read } = await setup();
  await deposit(bill, '2027-06-19');
  vi.setSystemTime(new Date(june + 'T08:00:00Z'));
  expect(await read()).toMatchObject({ totalReserved: bill, annualGaps: [{ covered: bill }] });
});

it('counts only new savings this month', async () => {
  const { deposit, read } = await setup();
  const start = '2026-10-01';
  const end = '2026-12-10';
  await deposit(100 * M, end, start);
  await deposit(120 * M + depositInterest(100 * M, 600, start, end), maturity);
  expect(await read()).toMatchObject({ freshContributions: 20 * M, monthlyRemaining: 20 * M, returnedSavings: [] });
});

it('a loan with no linked saving shows zero saved and still lists its bills', async () => {
  const { read, schedule } = await setup();
  const overview = await read();
  expect(overview).toMatchObject({
    totalReserved: 0, freshContributions: 0, earnedInterest: 0, reservationId: null,
    holdingsByWallet: [], annualGaps: [{ covered: 0, shortfall: bill }], returnedSavings: [],
    obligations: schedule.rows,
  });
  expect(Number.isSafeInteger(overview.surplusSnapshotVersion)).toBe(true);
});

it('settling unlinks active savings only', async () => {
  const { sid, loan, path, deposit, read } = await setup(300 * M, 0);
  const ended = await deposit(60 * M, '2026-12-10', '2026-11-01');
  const active = await deposit(40 * M, maturity);
  const rows = async () => (await env.DB.prepare(`SELECT id, loan_id, amount, start_date, end_date, status
    FROM personal_term_deposits WHERE user_id = ? ORDER BY start_date`).bind(owner).all()).results;
  const before = await rows();
  expect(before).toMatchObject([
    { id: ended, loan_id: loan.id, status: 'matured' },
    { id: active, loan_id: loan.id, status: 'active' },
  ]);
  const { totalReserved, surplusSnapshotVersion } = await read();
  expect(totalReserved).toBe(40 * M);
  const response = await postJson(path + '/settle', sid, {
    requestId: 'settle', revision: 0, confirmSettlement: true, cancelFutureDues: false,
    surplus: 'keep', expectedSurplus: totalReserved, surplusSnapshotVersion,
  });
  expect(response.status).toBe(200);
  expect(await rows()).toEqual([before[0], { ...before[1], loan_id: null }]);
});

it('keeps annual savings coverage unchanged when interest moves to yearly anchored or at-maturity', async () => {
  const { sid, path, deposit, read } = await setup();
  await deposit(bill, maturity);
  const before = await read();
  expect(before.annualGaps).toMatchObject([{ date: june, outstanding: bill, covered: bill, shortfall: 0 }]);

  // Switch to yearly anchored interest on 05/03/2027 (keeping annual bill on 2027-06-20).
  const yearly = await postJson(`${path}/manual`, sid, {
    requestId: 'yearly-interest',
    revision: 0,
    name: 'Loan',
    monthlyTarget: 40 * M,
    scheduledEndDate: '2028-06-20',
    terms: {
      rateMicro: 73_000,
      minPrincipalPerYear: bill,
      interest: { kind: 'monthly', every: 12, anchorDate: '2027-03-05' },
    },
  }, 'PATCH');
  expect(yearly.status).toBe(200);
  const afterYearly = await read();
  // Savings only count toward annual principal bills; the March interest bill stays in monthly rows.
  expect(afterYearly.annualGaps[0]).toMatchObject({ date: june, outstanding: bill, covered: bill, shortfall: 0 });
  expect(afterYearly.obligations).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'monthly', date: '2027-03-05' }),
  ]));

  // Switch to at-maturity interest: maturity interest stays in a separate monthly row and does not alter annual coverage.
  const atEnd = await postJson(`${path}/manual`, sid, {
    requestId: 'at-end-interest',
    revision: 1,
    name: 'Loan',
    monthlyTarget: 40 * M,
    scheduledEndDate: '2028-06-20',
    terms: {
      rateMicro: 73_000,
      minPrincipalPerYear: bill,
      interest: { kind: 'atEnd' },
    },
  }, 'PATCH');
  expect(atEnd.status).toBe(200);
  const afterAtEnd = await read();
  expect(afterAtEnd.annualGaps[0]).toMatchObject({ date: june, outstanding: bill, covered: bill, shortfall: 0 });
  expect(afterAtEnd.obligations).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'monthly', date: '2028-06-20' }),
    expect.objectContaining({ type: 'annual', date: '2028-06-20' }),
  ]));
});
