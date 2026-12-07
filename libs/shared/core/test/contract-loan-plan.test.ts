import { describe, expect, it } from 'vitest';
import { loanState, type ContractLoanTerms } from '../src/contractLoan';
import { coverTarget, type LoanWithState } from '../src/contractLoanPlan';

function terms(over: Partial<ContractLoanTerms> = {}): ContractLoanTerms {
  return {
    principal: 1_200_000_000,
    startDate: '2026-01-25',
    endDate: '2036-01-25',
    interest: { kind: 'monthly', day: 25 },
    principalMode: 'free',
    graceEnd: null,
    shortenOnPrepay: false,
    dayCount: 'skip_first',
    rates: [{ fromDate: '2026-01-25', partAMicro: 70_000, partBMicro: 25_000 }],
    fees: [],
    feeFreePerYear: 0,
    minPrepay: 0,
    ...over,
  };
}

function makeLoan(
  id: string,
  over: Partial<ContractLoanTerms> = {},
  today = '2026-01-25',
  payments: Parameters<typeof loanState>[1] = [],
): LoanWithState {
  const t = terms(over);
  const state = loanState(t, payments, [], today);
  return { id, terms: t, state };
}

describe('coverTarget', () => {
  it("cover = 12 months of stressed interest on today's principal", () => {
    const loan = makeLoan(
      'main',
      {
        principal: 2_600_000_000,
        startDate: '2026-01-25',
        endDate: '2036-01-25',
        interest: { kind: 'yearly', mmdd: '01-25' },
        rates: [{ fromDate: '2026-01-25', partAMicro: 70_000, partBMicro: 25_000 }], // 9.5%
      },
      '2026-01-25',
    );

    // 11.5% on 2.6e9 for 365 days = round(2.6e9 * 0.115) = 299_000_000
    expect(coverTarget([loan], '2026-01-25', 12, 20_000)).toBe(299_000_000);
  });

  it('paid-off loan gives zero cover', () => {
    const paid = makeLoan(
      'paid',
      {
        principal: 500_000_000,
        startDate: '2026-01-25',
        endDate: '2030-01-25',
      },
      '2026-02-01',
      [{ date: '2026-02-01', part: 'principal', amount: 500_000_000 }],
    );

    expect(paid.state.paidOff).toBe(true);
    expect(coverTarget([paid], '2026-02-01', 12, 20_000)).toBe(0);
  });
});
