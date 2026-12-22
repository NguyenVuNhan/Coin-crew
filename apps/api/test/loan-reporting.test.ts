import { expect, it } from 'vitest';
import type {
  BudgetsProgressResponse,
  ContractLoanResponse,
  EntriesResponse,
  EventRowsResponse,
  EventView,
  ManualLoanResponse,
  ReportCategoryDrilldown,
  ReportData,
  WalletDetailsResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const M = 1_000_000;
const startDate = '2026-10-01';
const today = '2026-12-31';

async function setup(userId: string) {
  const sid = await memberSid(userId);
  await switchOn(userId);
  await seedLegacyStarters(userId);
  const walletResponse = await addWallet(sid, { name: 'Checking', startAmount: 200 * M, startDate });
  expect(walletResponse.status).toBe(201);
  const { wallet: { id: walletId } } = await json<{ wallet: { id: string } }>(walletResponse);
  const categoryId = `${userId}:food`;
  const read = (path: string) => call(`${base}/${path}`, { headers: { Cookie: `sid=${sid}` } });
  const write = (path: string, body: unknown, method?: Parameters<typeof postJson>[3]) =>
    postJson(`${base}/${path}`, sid, body, method);
  const expense = (amount: number, date: string) => ({ type: 'expense', walletId, categoryId, amount, date });
  const report = async (month: string, wallet = '') => {
    const response = await read(`report?month=${month}&today=${today}${wallet}`);
    expect(response.status).toBe(200);
    return json<ReportData>(response);
  };
  return { walletId, categoryId, read, write, expense, report };
}

it('includes only interest in spending totals and reverses that amount in the payment month', async () => {
  const { walletId, categoryId, read, write, expense, report } = await setup('report-mixed-loan');
  const created = await write('loans/manual', {
    requestId: 'loan', name: 'Home', openingDate: startDate, openingPrincipal: 580 * M, monthlyTarget: 0,
    rows: [
      { type: 'monthly', date: '2026-11-30', principal: 0, interest: 3 * M },
      { type: 'annual', date: '2026-12-01', principal: 110 * M, interest: 10 * M },
    ],
  });
  expect(created.status).toBe(201);
  const { loan, schedule } = await json<ManualLoanResponse>(created);
  const loanAllocation = { loanId: loan.id, dueId: schedule.rows[0]!.id, principal: 0, interest: 3 * M, fee: 0, revision: 0 };
  expect((await write('transactions', {
    ...expense(3 * M, '2026-11-30'), requestId: 'monthly', loanAllocation,
  })).status).toBe(201);
  const annual = await write('transactions', {
    ...expense(120 * M, '2026-12-01'), requestId: 'annual', excludeFromReports: true,
    loanAllocation: { ...loanAllocation, dueId: schedule.rows[1]!.id, principal: 110 * M, interest: 10 * M, revision: 1 },
  });
  expect(annual.status).toBe(201);
  const { entries: [entry] } = await json<EntriesResponse>(annual);
  expect((await write('budgets', {
    target: { kind: 'category', categoryId }, currency: 'VND', amount: 20 * M,
    periodKind: 'month', monthStartDay: 1, excludedWalletIds: [], today: '2026-11-01',
  })).status).toBe(201);

  const walletScope = `&walletId=${walletId}`;
  const december = await report('2026-12', walletScope);
  const history = await json<{ principal: number }>(await read(`loans/${loan.id}/history?today=${today}`));
  expect([december.walletBalance?.netChange, december.totals.spent, 580 * M - history.principal])
    .toEqual([-120 * M, 10 * M, 110 * M]);
  expect(december.walletBalance?.closing).toBe(77 * M);
  const wallets = await json<WalletDetailsResponse>(await read('wallets'));
  expect(wallets.wallets.find((wallet) => wallet.id === walletId)?.balance).toBe(december.walletBalance?.closing);
  expect(december.healthSeries[0]).toMatchObject({ date: '2026-12-01', expense: 10 * M });
  expect(december.previousDelta.previousSpent).toBe(3 * M);
  const allWallets = await report('2026-12');
  expect(allWallets.totals.spent).toBe(10 * M);
  expect(allWallets.countedRows).toEqual([{
    kind: 'entry', entryId: entry!.id, categoryId, type: 'expense', nativeAmount: 10 * M, vndAmount: 10 * M,
  }]);
  const category = await json<ReportCategoryDrilldown>(await read(`report/category/${categoryId}?month=2026-12&today=${today}`));
  expect(category).toMatchObject({ total: 10 * M, previousTotal: 3 * M });
  const progress = () => read(`budgets/progress?today=${today}`).then(json<BudgetsProgressResponse>);
  expect((await progress()).rows.map(({ date, amount }) => [date, amount]).sort()).toEqual([
    ['2026-11-30', 3 * M], ['2026-12-01', 10 * M],
  ]);

  expect((await write(`transactions/${entry!.id}`, { requestId: 'undo-annual' }, 'DELETE')).status).toBe(200);
  const afterUndo = await report('2026-12', walletScope);
  expect(afterUndo.totals.spent).toBe(0);
  expect(afterUndo.walletBalance?.closing).toBe(197 * M);
  expect((await progress()).rows.map(({ date, amount }) => [date, amount])).toEqual([['2026-11-30', 3 * M]]);
});

it('keeps legacy split payments and ordinary event expenses on their stored report settings', async () => {
  const { walletId, categoryId, read, write, expense, report } = await setup('report-legacy-loan');
  const created = await write('loans', {
    name: 'Legacy', lender: 'Bank', principal: 100 * M, startDate, endDate: '2029-10-01',
    interest: { kind: 'monthly', day: 15 }, principalMode: 'free', paidBy: 'owner',
    rates: [{ fromDate: startDate, partAMicro: 70_000, partBMicro: 25_000 }],
    fees: [{ fromMonth: 1, feeBps: 200 }],
  });
  expect(created.status).toBe(201);
  const { loan } = await json<ContractLoanResponse>(created);
  for (const [part, amount] of [['principal', 20 * M], ['interest', 3 * M], ['fee', M]] as const) {
    expect((await write(`loans/${loan.id}/payments`, {
      part, amount, date: '2026-12-01', source: 'wallet', walletId, categoryId,
    })).status).toBe(201);
  }
  const eventResponse = await write('events', { name: 'Weekend', today: '2026-12-01', groupIds: [] });
  expect(eventResponse.status).toBe(201);
  const { event } = await json<{ event: EventView }>(eventResponse);
  expect(event.tagName).toBeTruthy();
  expect((await write('transactions', {
    ...expense(2 * M, '2026-12-02'), tags: [event.tagName],
  })).status).toBe(201);
  const result = await report('2026-12', `&walletId=${walletId}`);
  expect(result.totals.spent).toBe(6 * M);
  expect(result.walletBalance?.netChange).toBe(-26 * M);
  expect(result.tags.expense.find(({ tagId }) => tagId === event.tagId)?.amount).toBe(2 * M);
  const eventRows = await json<EventRowsResponse>(await read(`events/${event.id}/rows`));
  expect(eventRows.rows.map(({ amount }) => amount)).toEqual([2 * M]);
});

it('includes fees by default and omits excluded fees and principal-only payments', async () => {
  const { write, expense, report } = await setup('report-loan-fees');
  const created = await write('loans/manual', {
    requestId: 'loan', name: 'Home', openingDate: startDate, openingPrincipal: 100 * M, monthlyTarget: 0,
  });
  expect(created.status).toBe(201);
  const { loan } = await json<ManualLoanResponse>(created);
  const parts = [
    { principal: 10 * M, interest: 0, fee: 0 },
    { principal: 10 * M, interest: 0, fee: M },
    { principal: 10 * M, interest: 0, fee: 2 * M },
  ];
  for (const [revision, payment] of parts.entries()) {
    expect((await write('transactions', {
      ...expense(payment.principal + payment.fee, '2026-12-01'),
      requestId: `payment-${revision}`,
      ...(revision === 2 ? { excludeFromReports: true } : {}),
      loanAllocation: { ...payment, loanId: loan.id, revision },
    })).status).toBe(201);
  }
  const result = await report('2026-12');
  expect(result.totals.spent).toBe(M);
  expect(result.countedCount).toBe(1);
});
