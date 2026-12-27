import { expect, it } from 'vitest';
import { loanDepositDeadline, type LoanDepositDeadlineInput } from '../src';

const M = 1_000_000;
const due = '2027-06-20';
const today = '2026-12-26';
const input: LoanDepositDeadlineInput = {
  today, startDate: today, walletId: 'v', ownCashUsed: 0,
  overview: {
    holdingsByWallet: [], outstandingPrincipal: 500 * M, monthlyTarget: null, freshContributions: 0,
    obligations: [{
      id: 'bill', date: due, type: 'annual', principal: 100 * M, interest: 0,
      paidPrincipal: 0, paidInterest: 0,
    }],
  },
};
const covered: LoanDepositDeadlineInput = {
  ...input,
  overview: {
    ...input.overview,
    holdingsByWallet: [{
      walletId: 'v', walletName: 'v',
      holdings: [{
        kind: 'deposit', depositId: 'a', amount: 100 * M, maturityDate: '2027-03-01',
        availableNow: false, availableOn: '2027-03-01',
      }],
    }],
  },
};

it('an uncovered bill is the deadline', () => {
  expect(loanDepositDeadline(input)).toBe(due);
});

it('another saving already covers the bill', () => {
  expect(loanDepositDeadline(covered)).toBeNull();
});

it('an edited saving does not cover its own bill', () => {
  expect(loanDepositDeadline({ ...covered, replacesDepositId: 'a' })).toBe(due);
});

it.each([
  ['v', 0, null],
  ['v', 100 * M, due],
  ['w', 100 * M, null],
] as const)('returned money covers the bill (wallet %s, own cash %i)', (walletId, ownCashUsed, expected) => {
  const overview = {
    ...input.overview,
    returnedSavings: [{
      depositId: 'a', walletId: 'v', walletName: 'v', amount: 100 * M, returnedOn: '2026-12-20',
    }],
  };
  expect(loanDepositDeadline({ ...input, overview, walletId, ownCashUsed })).toBe(expected);
});

it('no yearly bills means no deadline', () => {
  expect(loanDepositDeadline({ ...input, overview: { ...input.overview, obligations: [] } })).toBeNull();
});
