import { describe, expect, it } from 'vitest';
import { loanState, type ContractLoanTerms } from '../src/contractLoan';
import { buildSchedule, compareSchedules, prepayFee } from '../src/contractLoanSchedule';

function terms(over: Partial<ContractLoanTerms> = {}): ContractLoanTerms {
  return {
    principal: 1_200_000_000,
    startDate: '2026-01-25',
    endDate: '2027-01-25',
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

describe('buildSchedule', () => {
  it('free principal pays all at end date', () => {
    const t = terms({ principalMode: 'free' });
    const state = loanState(t, [], [], '2026-01-25');
    const rows = buildSchedule(t, state, '2026-01-25');

    expect(rows).toHaveLength(12);
    for (const row of rows.slice(0, -1)) {
      expect(row.principal).toBe(0);
      expect(row.balanceAfter).toBe(state.principalLeft);
      expect(row.payment).toBe(row.interest);
    }
    const last = rows.at(-1)!;
    expect(last.date).toBe(t.endDate);
    expect(last.principal).toBe(state.principalLeft);
    expect(last.balanceAfter).toBe(0);
    expect(last.payment).toBe(last.principal + last.interest);
  });

  it('equal principal: 1_200_000_000 over 12 monthly dates', () => {
    const t = terms({
      principalMode: 'equal',
      startDate: '2026-03-25',
      endDate: '2027-03-25',
      rates: [{ fromDate: '2026-03-25', partAMicro: 70_000, partBMicro: 25_000 }],
    });
    const state = loanState(t, [], [], '2026-03-25');
    const rows = buildSchedule(t, state, '2026-03-25');

    expect(rows).toHaveLength(12);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      expect(row.principal).toBe(100_000_000);
      expect(row.balanceAfter).toBe(1_200_000_000 - (i + 1) * 100_000_000);
      expect(row.payment).toBe(row.principal + row.interest);
      if (i > 0) {
        expect(row.interest).toBeLessThan(rows[i - 1]!.interest);
      }
    }
    expect(rows.at(-1)!.balanceAfter).toBe(0);
  });

  it('annuity payment is constant until a rate change and higher after rateBumpMicro', () => {
    const tWithChange = terms({
      principalMode: 'annuity',
      rates: [
        { fromDate: '2026-01-25', partAMicro: 70_000, partBMicro: 25_000 },
        { fromDate: '2026-07-26', partAMicro: 70_000, partBMicro: 45_000 },
      ],
    });
    const state = loanState(tWithChange, [], [], '2026-01-25');
    const rows = buildSchedule(tWithChange, state, '2026-01-25');

    expect(rows).toHaveLength(12);
    // Rows 0..5 are before the 2026-07-26 rate change
    const beforeChange = rows.slice(0, 6);
    for (const row of beforeChange) {
      expect(row.payment).toBe(beforeChange[0]!.payment);
    }
    // Rows 6..10 are after the rate change (higher payment, constant among themselves)
    const afterChange = rows.slice(6, 11);
    expect(afterChange[0]!.payment).toBeGreaterThan(beforeChange[0]!.payment);
    for (const row of afterChange) {
      expect(row.payment).toBe(afterChange[0]!.payment);
    }
    expect(rows.at(-1)!.balanceAfter).toBe(0);

    // Fixed-rate annuity with rateBumpMicro 10_000 has higher payment
    const tFixed = terms({ principalMode: 'annuity' });
    const baseState = loanState(tFixed, [], [], '2026-01-25');
    const base = buildSchedule(tFixed, baseState, '2026-01-25');
    const bumped = buildSchedule(tFixed, baseState, '2026-01-25', { rateBumpMicro: 10_000 });

    for (const row of base.slice(0, -1)) {
      expect(row.payment).toBe(base[0]!.payment);
    }
    expect(Math.abs(base.at(-1)!.payment - base[0]!.payment)).toBeLessThanOrEqual(6);
    expect(bumped[0]!.payment).toBeGreaterThan(base[0]!.payment);
    expect(bumped.at(-1)!.balanceAfter).toBe(0);
  });

  it('grace end: no principal before graceEnd', () => {
    const t = terms({
      principalMode: 'equal',
      graceEnd: '2026-07-25',
    });
    const state = loanState(t, [], [], '2026-01-25');
    const rows = buildSchedule(t, state, '2026-01-25');

    expect(rows).toHaveLength(12);
    for (const row of rows) {
      if (row.date < '2026-07-25') {
        expect(row.principal).toBe(0);
        expect(row.balanceAfter).toBe(state.principalLeft);
      } else {
        expect(row.principal).toBeGreaterThan(0);
      }
    }
    expect(rows.at(-1)!.balanceAfter).toBe(0);
  });

  it('extra principal shortens a free loan', () => {
    const t = terms({ principalMode: 'free' });
    const state = loanState(t, [], [], '2026-01-25');
    const base = buildSchedule(t, state, '2026-01-25');
    const withExtra = buildSchedule(t, state, '2026-01-25', {
      extra: [
        { date: '2026-04-25', amount: 600_000_000 },
        { date: '2026-07-25', amount: 600_000_000 },
      ],
    });

    expect(withExtra.length).toBeLessThan(base.length);
    expect(withExtra.at(-1)!.date).toBe('2026-07-25');
    expect(withExtra.at(-1)!.balanceAfter).toBe(0);
    const totalInterestBase = base.reduce((s, r) => s + r.interest, 0);
    const totalInterestExtra = withExtra.reduce((s, r) => s + r.interest, 0);
    expect(totalInterestExtra).toBeLessThan(totalInterestBase);
  });

  it('equal + shortenOnPrepay=false keeps end date, lowers principal per row', () => {
    const t = terms({ principalMode: 'equal', shortenOnPrepay: false });
    const state = loanState(t, [], [], '2026-01-25');
    const base = buildSchedule(t, state, '2026-01-25');
    const withExtra = buildSchedule(t, state, '2026-01-25', {
      extra: [{ date: '2026-02-25', amount: 240_000_000 }],
    });

    expect(withExtra).toHaveLength(base.length);
    expect(withExtra.at(-1)!.date).toBe(t.endDate);
    expect(withExtra.at(-1)!.balanceAfter).toBe(0);
    // Remaining 960M spread across 12 rows -> 80M per row instead of 100M
    for (const row of withExtra.slice(1)) {
      expect(row.principal).toBe(80_000_000);
      expect(row.principal).toBeLessThan(base[1]!.principal);
    }
  });

  it('equal + shortenOnPrepay=true keeps principal per row and finishes early', () => {
    const t = terms({ principalMode: 'equal', shortenOnPrepay: true });
    const state = loanState(t, [], [], '2026-01-25');
    const withExtra = buildSchedule(t, state, '2026-01-25', {
      extra: [{ date: '2026-02-25', amount: 300_000_000 }],
    });

    expect(withExtra).toHaveLength(9);
    expect(withExtra.at(-1)!.balanceAfter).toBe(0);
    for (const row of withExtra.slice(1)) {
      expect(row.principal).toBe(100_000_000);
    }
  });

  it('annuity + shortenOnPrepay=false keeps end date and lowers payment after extra principal', () => {
    const t = terms({ principalMode: 'annuity', shortenOnPrepay: false });
    const state = loanState(t, [], [], '2026-01-25');
    const base = buildSchedule(t, state, '2026-01-25');
    const withExtra = buildSchedule(t, state, '2026-01-25', {
      extra: [{ date: '2026-04-25', amount: 300_000_000 }],
    });

    expect(withExtra).toHaveLength(base.length);
    expect(withExtra.at(-1)!.date).toBe(t.endDate);
    expect(withExtra.at(-1)!.balanceAfter).toBe(0);
    // After the extra principal on row 2 (2026-04-25), later rows have a lower constant payment
    expect(withExtra[3]!.payment).toBeLessThan(base[3]!.payment);
    for (const row of withExtra.slice(3, -1)) {
      expect(row.payment).toBe(withExtra[3]!.payment);
    }
  });

  it('returns empty schedule when paid off', () => {
    const t = terms();
    const state = loanState(
      t,
      [{ date: '2026-01-25', part: 'principal', amount: 1_200_000_000 }],
      [],
      '2026-01-25',
    );
    expect(buildSchedule(t, state, '2026-01-25')).toEqual([]);
  });

  it('first schedule row interest matches state.nextInterestEstimate after a mid-period principal payment or bank figure', () => {
    const t = terms({
      principal: 2_650_000_000,
      startDate: '2024-12-25',
      endDate: '2044-12-25',
      interest: { kind: 'yearly', mmdd: '12-25' },
      principalMode: 'free',
      rates: [{ fromDate: '2024-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
    });
    const today = '2026-12-02';
    const stateAfterPay = loanState(
      t,
      [{ date: '2026-11-10', part: 'principal', amount: 50_000_000 }],
      [],
      today,
    );
    const schedAfterPay = buildSchedule(t, stateAfterPay, today);
    expect(stateAfterPay.principalLeft).toBe(2_600_000_000);
    expect(stateAfterPay.nextInterestDate).toBe('2026-12-25');
    expect(stateAfterPay.nextInterestEstimate).toBe(251_151_370);
    expect(schedAfterPay[0]!.date).toBe('2026-12-25');
    expect(schedAfterPay[0]!.interest).toBe(stateAfterPay.nextInterestEstimate);
    // Subsequent full year at 2.6B @ 9.5% is 247M
    expect(schedAfterPay[1]!.interest).toBe(247_000_000);

    // Bank figure with explicit interestDue also matches schedule[0].interest
    const stateWithFig = loanState(
      t,
      [],
      [{ date: '2026-11-15', principalLeft: 2_600_000_000, interestDue: 250_000_000 }],
      today,
    );
    const schedWithFig = buildSchedule(t, stateWithFig, today);
    expect(schedWithFig[0]!.interest).toBe(250_000_000);
    expect(schedWithFig[0]!.interest).toBe(stateWithFig.nextInterestEstimate);
  });
});

describe('prepayFee', () => {
  it('prepay fee tiers + allowance + minimum', () => {
    const t = terms({
      startDate: '2026-01-25',
      endDate: '2046-01-25',
      fees: [
        { fromMonth: 1, feeBps: 300 },
        { fromMonth: 37, feeBps: 100 },
        { fromMonth: 61, feeBps: 0 },
      ],
      feeFreePerYear: 200_000_000,
      minPrepay: 50_000_000,
    });

    // Month 10 (2026-10-25): 3% of the 100M above 200M allowance = 3_000_000
    expect(prepayFee(t, 300_000_000, '2026-10-25', 0)).toEqual({
      fee: 3_000_000,
      belowMin: false,
    });

    // Month 40 (2029-04-25): 1% of the 100M above 200M allowance = 1_000_000
    expect(prepayFee(t, 300_000_000, '2029-04-25', 0)).toEqual({
      fee: 1_000_000,
      belowMin: false,
    });

    // Month 70 (2031-10-25): 0% fee
    expect(prepayFee(t, 300_000_000, '2031-10-25', 0)).toEqual({
      fee: 0,
      belowMin: false,
    });

    // Below minimum
    expect(prepayFee(t, 10_000_000, '2026-10-25', 0)).toEqual({
      fee: 0,
      belowMin: true,
    });

    // Allowance partially used earlier in the same loan year
    expect(prepayFee(t, 100_000_000, '2026-10-25', 150_000_000)).toEqual({
      fee: 1_500_000,
      belowMin: false,
    });
  });
});

describe('compareSchedules', () => {
  it('computes interestSaved, monthsSooner, and endDate', () => {
    const t = terms({ principalMode: 'free' });
    const state = loanState(t, [], [], '2026-01-25');
    const base = buildSchedule(t, state, '2026-01-25');
    const other = buildSchedule(t, state, '2026-01-25', {
      extra: [{ date: '2026-07-25', amount: 1_200_000_000 }],
    });

    const expectedSaved =
      base.reduce((s, r) => s + r.interest, 0) - other.reduce((s, r) => s + r.interest, 0);
    expect(compareSchedules(base, other)).toEqual({
      interestSaved: expectedSaved,
      monthsSooner: 6,
      endDate: '2026-07-25',
    });
  });
});
