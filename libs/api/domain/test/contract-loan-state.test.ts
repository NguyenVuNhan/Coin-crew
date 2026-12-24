import { describe, expect, it } from 'vitest';
import { type ContractLoanTerms, interestDates, loanState, periodInterest, rateOn } from '../src/contractLoan';
import type { LoanInterestSchedule } from '@cc/core';

const PRINCIPAL = 2_600_000_000;

function terms(over: Partial<ContractLoanTerms> = {}): ContractLoanTerms {
  return {
    principal: PRINCIPAL,
    startDate: '2026-01-25',
    endDate: '2046-01-25',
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

function withSchedule(interest: LoanInterestSchedule): ContractLoanTerms {
  return terms({ interest });
}

describe('contract loan rates and interest', () => {
  it('rateOn adds both parts of the latest entry and throws with none', () => {
    const rates = [
      { fromDate: '2026-01-25', partAMicro: 70_000, partBMicro: 25_000 },
      { fromDate: '2026-12-11', partAMicro: 70_000, partBMicro: 40_000 },
    ];
    expect(rateOn(rates, '2026-12-10')).toBe(95_000);
    expect(rateOn(rates, '2026-12-11')).toBe(110_000);
    expect(() => rateOn(rates, '2026-01-24')).toThrow();
  });

  it('fixed rate, one month', () => {
    expect(periodInterest(terms(), [], '2026-11-25', '2026-12-25')).toBe(
      Math.round((2_600_000_000 * 95_000 * 30) / 365e6),
    );
    expect(periodInterest(terms(), [], '2026-11-25', '2026-12-25')).toBe(20_301_370);
  });

  it('rate change mid-period', () => {
    const t = terms({
      rates: [
        { fromDate: '2026-01-25', partAMicro: 70_000, partBMicro: 25_000 },
        { fromDate: '2026-12-11', partAMicro: 70_000, partBMicro: 40_000 },
      ],
    });
    expect(periodInterest(t, [], '2026-11-25', '2026-12-25')).toBe(21_904_110);
  });

  it('yearly interest dates', () => {
    expect(
      interestDates(withSchedule({ kind: 'yearly', mmdd: '12-25' }), '2026-01-01', '2028-12-31'),
    ).toEqual(['2026-12-25', '2027-12-25', '2028-12-25']);
  });

  it('weekly interest dates', () => {
    expect(
      interestDates(withSchedule({ kind: 'weekly', weekday: 1 }), '2026-12-01', '2026-12-15'),
    ).toEqual(['2026-12-07', '2026-12-14']);
  });

  it('monthly day 31 clamps to month end', () => {
    expect(
      interestDates(withSchedule({ kind: 'monthly', day: 31 }), '2027-02-01', '2027-03-31'),
    ).toEqual(['2027-02-28', '2027-03-31']);
  });

  it('yearly interest dates every 2 years anchored after startDate', () => {
    const t = terms({
      startDate: '2024-03-15',
      endDate: '2035-01-01',
      interest: { kind: 'yearly', mmdd: '12-25', every: 2 },
    });
    expect(interestDates(t, '2024-03-15', '2031-01-01')).toEqual([
      '2024-12-25',
      '2026-12-25',
      '2028-12-25',
      '2030-12-25',
    ]);
    // Querying from a mid-schedule date keeps the same startDate anchor.
    expect(interestDates(t, '2025-06-01', '2031-01-01')).toEqual([
      '2026-12-25',
      '2028-12-25',
      '2030-12-25',
    ]);
  });

  it('monthly day 31 every 3 months clamps to month end', () => {
    const t = terms({
      startDate: '2026-01-10',
      endDate: '2030-01-01',
      interest: { kind: 'monthly', day: 31, every: 3 },
    });
    expect(interestDates(t, '2026-01-10', '2026-08-01')).toEqual([
      '2026-01-31',
      '2026-04-30',
      '2026-07-31',
    ]);
  });

  it('every absent equals every 1', () => {
    const withoutEvery = withSchedule({ kind: 'yearly', mmdd: '12-25' });
    const withEvery1 = withSchedule({ kind: 'yearly', mmdd: '12-25', every: 1 });
    expect(interestDates(withEvery1, '2026-01-01', '2028-12-31')).toEqual(
      interestDates(withoutEvery, '2026-01-01', '2028-12-31'),
    );
  });

  it('periodInterest over a 2-year period on 2.6B at 9.5% with no payments', () => {
    const t = terms({
      startDate: '2024-12-25',
      endDate: '2030-12-25',
      interest: { kind: 'yearly', mmdd: '12-25', every: 2 },
      rates: [{ fromDate: '2024-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
    });
    expect(periodInterest(t, [], '2024-12-25', '2026-12-25')).toBe(494_000_000);
  });

  it('principal payment lowers interest from that day', () => {
    const t = terms();
    const state = loanState(
      t,
      [{ date: '2026-12-11', part: 'principal', amount: 100_000_000 }],
      [],
      '2026-12-24',
    );
    const expected = Math.round((2.6e9 * 0.095 * 15) / 365 + (2.5e9 * 0.095 * 15) / 365);
    expect(state.principalLeft).toBe(2_500_000_000);
    expect(state.nextInterestDate).toBe('2026-12-25');
    expect(state.nextInterestEstimate).toBe(expected);
    expect(
      periodInterest(t, [{ date: '2026-12-11', principalLeft: 2_500_000_000 }], '2026-11-25', '2026-12-25'),
    ).toBe(expected);
  });
});

describe('contract loan state', () => {
  it('bank figure overrides replay', () => {
    const state = loanState(
      terms(),
      [],
      [{ date: '2026-12-01', principalLeft: 2_500_000_000, interestDue: null }],
      '2026-12-02',
    );
    expect(state.principalLeft).toBe(2_500_000_000);
    expect(state.figureDiff).toEqual({ date: '2026-12-01', app: 2_600_000_000, bank: 2_500_000_000 });
  });

  it('ignores payments on or before the latest figure', () => {
    const state = loanState(
      terms(),
      [{ date: '2026-11-30', part: 'principal', amount: 50_000_000 }],
      [{ date: '2026-12-01', principalLeft: 2_500_000_000, interestDue: null }],
      '2026-12-02',
    );
    expect(state.principalLeft).toBe(2_500_000_000);
    expect(state.figureDiff).toEqual({ date: '2026-12-01', app: 2_550_000_000, bank: 2_500_000_000 });
  });

  it('interest paid clears accrued', () => {
    const t = terms();
    const periodAmount = periodInterest(t, [], '2026-11-25', '2026-12-25');
    const unpaid = loanState(t, [], [{ date: '2026-11-25', principalLeft: PRINCIPAL, interestDue: null }], '2026-12-26');
    expect(unpaid.interestOverdue).toBe(periodAmount);

    const paid = [{ date: '2026-12-25', part: 'interest' as const, amount: periodAmount }];
    const onDueDay = loanState(t, paid, [], '2026-12-25');
    expect(onDueDay.interestAccrued).toBe(0);
    expect(onDueDay.lastInterestDate).toBe('2026-12-25');

    const nextDay = loanState(t, paid, [{ date: '2026-11-25', principalLeft: PRINCIPAL, interestDue: null }], '2026-12-26');
    expect(nextDay.interestOverdue).toBe(0);
    expect(nextDay.lastInterestDate).toBe('2026-12-25');
    expect(nextDay.interestAccrued).toBe(periodInterest(t, [], '2026-12-25', '2026-12-26'));
    expect(nextDay.nextInterestDate).toBe('2027-01-25');
    expect(nextDay.nextInterestEstimate).toBe(periodInterest(t, [], '2026-12-25', '2027-01-25'));
  });

  it('paid off', () => {
    const state = loanState(
      terms(),
      [
        { date: '2026-06-01', part: 'principal', amount: 1_300_000_000 },
        { date: '2026-12-01', part: 'principal', amount: 1_300_000_000 },
      ],
      [],
      '2026-12-10',
    );
    expect(state.principalLeft).toBe(0);
    expect(state.paidOff).toBe(true);
    expect(state.nextInterestEstimate).toBe(0);
  });

  it('skip_last day count accrues on [from, to) instead of (from, to]', () => {
    const t = terms({
      dayCount: 'skip_last',
      rates: [
        { fromDate: '2026-01-25', partAMicro: 70_000, partBMicro: 25_000 }, // 9.5%
        { fromDate: '2026-12-11', partAMicro: 70_000, partBMicro: 40_000 }, // 11.0%
      ],
    });
    // [2026-11-25, 2026-12-25): 16 days at 9.5% (Nov 25..Dec 10) + 14 days at 11.0% (Dec 11..Dec 24)
    const expected = Math.round(
      (PRINCIPAL * 95_000 * 16 + PRINCIPAL * 110_000 * 14) / 365e6,
    );
    expect(periodInterest(t, [], '2026-11-25', '2026-12-25')).toBe(expected);

    // Balance change on `to` (2026-12-25) does not affect [2026-11-25, 2026-12-25) under skip_last,
    // whereas under skip_first (2026-11-25, 2026-12-25] it affects Dec 25.
    const tFixed = terms({ dayCount: 'skip_last' });
    expect(
      periodInterest(tFixed, [{ date: '2026-12-25', principalLeft: 0 }], '2026-11-25', '2026-12-25'),
    ).toBe(Math.round((PRINCIPAL * 95_000 * 30) / 365e6));
  });

  it('bank figure interestDue overrides nextInterestEstimate for the current period', () => {
    const t = terms();
    const state = loanState(
      t,
      [],
      [{ date: '2026-12-10', principalLeft: PRINCIPAL, interestDue: 19_999_999 }],
      '2026-12-15',
    );
    expect(state.nextInterestDate).toBe('2026-12-25');
    expect(state.nextInterestEstimate).toBe(19_999_999);

    // A figure from an earlier period (on or before periodStart) does NOT override the next period.
    const oldFigState = loanState(
      t,
      [],
      [{ date: '2026-11-25', principalLeft: PRINCIPAL, interestDue: 19_999_999 }],
      '2026-12-15',
    );
    expect(oldFigState.nextInterestEstimate).toBe(
      periodInterest(t, [], '2026-11-25', '2026-12-25'),
    );
  });

  it('interest paid before its due date clears that period overdue', () => {
    const t = terms();
    const periodAmount = periodInterest(t, [], '2026-11-25', '2026-12-25');
    const paidEarly = loanState(
      t,
      [{ date: '2026-12-23', part: 'interest', amount: periodAmount }],
      [{ date: '2026-11-25', principalLeft: PRINCIPAL, interestDue: null }],
      '2026-12-26',
    );
    expect(paidEarly.interestOverdue).toBe(0);

    // Paying for Nov 25 does NOT clear Dec 25 overdue.
    const paidPrevOnly = loanState(
      t,
      [{ date: '2026-11-25', part: 'interest', amount: periodAmount }],
      [{ date: '2026-10-25', principalLeft: PRINCIPAL, interestDue: null }],
      '2026-12-26',
    );
    expect(paidPrevOnly.interestOverdue).toBe(periodAmount);
  });
});
