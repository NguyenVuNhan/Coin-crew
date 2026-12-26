import { expect, it } from 'vitest';
import { loanSavings, type LinkedSaving } from '../src';

const M = 1_000_000;
const a: LinkedSaving = {
  id: 'a', walletId: 'v', amount: 100 * M, startDate: '2026-06-01', paidFromOther: false,
  returned: { amount: 103 * M, date: '2026-12-10' },
};
const b = { ...a, id: 'b', startDate: '2026-12-12', amount: 40 * M, returned: null };
const closed = {
  ...a, startDate: '2026-12-03', amount: 40 * M, returned: { amount: 40 * M, date: '2026-12-15' },
};
const mature = {
  ...a, amount: 120 * M, returned: { amount: 120 * M, date: '2026-12-10' },
};

function check(savings: LinkedSaving[], balance: number, fresh: number, remaining: number,
  payments: { date: string; amount: number }[] = []) {
  expect(loanSavings({
    savings, today: '2026-12-20', balances: new Map([['v', balance * M]]),
    payments: payments.map(payment => ({ walletId: 'v', ...payment })),
  })).toEqual({
    newThisMonth: fresh * M,
    returned: remaining ? [{
      depositId: 'a', walletId: 'v', amount: remaining * M, returnedOn: savings[0]?.returned?.date,
    }] : [],
  });
}

it('only the top-up of a renewal is new', () => {
  check([a, { ...b, amount: 123 * M }], 0, 20, 0);
});

it('money from another wallet is new while returned money waits', () => {
  check([a, { ...b, paidFromOther: true }], 103, 40, 103);
});

it('a saving closed in its first month stops counting', () => {
  check([closed], 40, 0, 40);
});

it('closing and saving again still counts once', () => {
  check([closed, { ...b, startDate: '2026-12-15' }], 0, 40, 0);
});

it("paying the loan keeps the month's saving", () => {
  check([closed], 0, 40, 0, [{ date: '2026-12-16', amount: 40 * M }]);
});

it('a saving after the bill was paid is new', () => {
  check([mature, { ...b, startDate: '2026-12-18' }], 0, 40, 0,
    [{ date: '2026-12-15', amount: 120 * M }]);
});

it('never shows more than the wallet holds', () => {
  check([mature], 30, 0, 30);
});

it('forgets returned money after 31 days', () => {
  check([{ ...mature, returned: { amount: 120 * M, date: '2026-11-18' } },
    { ...b, amount: 120 * M, startDate: '2026-12-20' }], 120, 120, 0);
});

it('saving in another wallet does not use it', () => {
  check([{ ...a, returned: { amount: 100 * M, date: '2026-12-10' } },
    { ...b, amount: 100 * M, walletId: 'w' }], 100, 100, 100);
});

it('linking an older saving adds nothing to this month', () => {
  check([{ ...a, startDate: '2026-10-01', returned: null }], 0, 0, 0);
});

it('uses returned money on day 31', () => {
  check([{ ...mature, returned: { amount: 120 * M, date: '2026-11-19' } },
    { ...b, startDate: '2026-12-20' }], 120, 0, 80);
});

it('applies same-day payments after returns and before openings', () => {
  check([mature, { ...b, startDate: '2026-12-10' }], 0, 40, 0,
    [{ date: '2026-12-10', amount: 120 * M }]);
});

it('a saving closed on the day it started shows as come back and is not new', () => {
  check([{ ...closed, startDate: '2026-12-15' }], 40, 0, 40);
});

it('closing and saving again on one day counts once', () => {
  check([{ ...closed, startDate: '2026-12-15' }, { ...b, startDate: '2026-12-15' }], 0, 40, 0);
  // Whatever the order of the ids.
  check([{ ...closed, startDate: '2026-12-15', id: 'z' }, { ...b, startDate: '2026-12-15' }], 0, 40, 0);
});
