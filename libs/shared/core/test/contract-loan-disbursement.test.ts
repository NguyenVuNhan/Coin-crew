import { describe, expect, it } from 'vitest';
import {
  loanState,
  type ContractLoanTerms,
  type LoanDisbursement,
} from '../src/contractLoan';
import { buildSchedule } from '../src/contractLoanSchedule';

const PRINCIPAL = 1_000_000_000;

function terms(over: Partial<ContractLoanTerms> = {}): ContractLoanTerms {
  return {
    principal: PRINCIPAL,
    startDate: '2026-01-25',
    endDate: '2027-01-25',
    interest: { kind: 'monthly', day: 25 },
    principalMode: 'free',
    graceEnd: null,
    shortenOnPrepay: false,
    dayCount: 'skip_first',
    rates: [{ fromDate: '2026-01-25', partAMicro: 100_000, partBMicro: 0 }],
    fees: [],
    feeFreePerYear: 0,
    minPrepay: 0,
    ...over,
  };
}

describe('contract loan disbursements', () => {
  it('with no disbursements, results equal calling without the parameter', () => {
    const t = terms({ principalMode: 'annuity' });
    const payments = [{ date: '2026-02-15', part: 'principal' as const, amount: 50_000_000 }];
    const today = '2026-03-10';

    const stateDefault = loanState(t, payments, [], today);
    const stateEmpty = loanState(t, payments, [], today, []);
    expect(stateEmpty).toEqual(stateDefault);

    const schedDefault = buildSchedule(t, stateDefault, today);
    const schedEmpty = buildSchedule(t, stateEmpty, today, undefined, []);
    expect(schedEmpty).toEqual(schedDefault);
  });

  it('raises principalLeft from its date and does not count before its date', () => {
    const t = terms();
    const disbs: LoanDisbursement[] = [{ date: '2026-03-10', amount: 500_000_000 }];

    // Dated after today: does not count yet.
    const beforeState = loanState(t, [], [], '2026-03-09', disbs);
    const baseBeforeState = loanState(t, [], [], '2026-03-09');
    expect(beforeState).toEqual(baseBeforeState);
    expect(beforeState.principalLeft).toBe(1_000_000_000);

    // On the disbursement date: principalLeft rises.
    const onDateState = loanState(t, [], [], '2026-03-10', disbs);
    expect(onDateState.principalLeft).toBe(1_500_000_000);
  });

  it('keeps interest before the disbursement date unchanged and raises it after', () => {
    const t = terms();
    const disbs: LoanDisbursement[] = [{ date: '2026-03-10', amount: 500_000_000 }];

    // Period 1 (2026-01-25..2026-02-25) is completely before the disbursement.
    const beforeBase = loanState(t, [], [], '2026-02-24');
    const beforeWithDisb = loanState(t, [], [], '2026-02-24', disbs);
    expect(beforeWithDisb.interestAccrued).toBe(beforeBase.interestAccrued);
    expect(beforeWithDisb.nextInterestEstimate).toBe(beforeBase.nextInterestEstimate);

    // Period 2 (2026-02-25..2026-03-25): 12 days at 1B (Feb 26..Mar 9) + 16 days at 1.5B (Mar 10..Mar 25).
    const afterBase = loanState(t, [], [], '2026-03-24');
    const afterWithDisb = loanState(t, [], [], '2026-03-24', disbs);
    const expectedNext = Math.round(
      (1_000_000_000 * 100_000 * 12 + 1_500_000_000 * 100_000 * 16) / 365e6,
    );
    expect(afterWithDisb.principalLeft).toBe(1_500_000_000);
    expect(afterWithDisb.nextInterestDate).toBe('2026-03-25');
    expect(afterWithDisb.nextInterestEstimate).toBe(expectedNext);
    expect(afterWithDisb.nextInterestEstimate).toBeGreaterThan(afterBase.nextInterestEstimate);
    expect(afterWithDisb.interestAccrued).toBeGreaterThan(afterBase.interestAccrued);
  });

  it('orders same-day events as disbursement, then payment, then bank figure', () => {
    const t = terms({ principal: 100_000_000 });
    const disbs: LoanDisbursement[] = [{ date: '2026-03-10', amount: 200_000_000 }];
    const payments = [{ date: '2026-03-10', part: 'principal' as const, amount: 150_000_000 }];

    // 100M + 200M - 150M = 150M (if payment ran first, clamped 0 + 200M would be 200M).
    const noFig = loanState(t, payments, [], '2026-03-10', disbs);
    expect(noFig.principalLeft).toBe(150_000_000);

    // Bank figure on the same day sees app balance 150M, then sets principalLeft to 140M.
    const withFig = loanState(
      t,
      payments,
      [{ date: '2026-03-10', principalLeft: 140_000_000, interestDue: null }],
      '2026-03-10',
      disbs,
    );
    expect(withFig.principalLeft).toBe(140_000_000);
    expect(withFig.figureDiff).toEqual({
      date: '2026-03-10',
      app: 150_000_000,
      bank: 140_000_000,
    });
  });

  it('threads disbursements into future equal and annuity schedules', () => {
    const today = '2026-02-25';
    const futureDisb: LoanDisbursement[] = [{ date: '2026-04-10', amount: 500_000_000 }];

    for (const principalMode of ['equal', 'annuity'] as const) {
      const t = terms({ principalMode, shortenOnPrepay: true });
      const state = loanState(t, [], [], today, futureDisb);
      expect(state.principalLeft).toBe(1_000_000_000);

      const baseSched = buildSchedule(t, state, today);
      const raisedSched = buildSchedule(t, state, today, undefined, futureDisb);

      // Row 0 (2026-03-25) is before 2026-04-10: unchanged.
      expect(raisedSched[0]).toEqual(baseSched[0]);
      // Row 1 (2026-04-25) includes the disbursement: higher interest and higher balance/payment.
      expect(raisedSched[1]!.interest).toBeGreaterThan(baseSched[1]!.interest);
      expect(raisedSched[1]!.payment).toBeGreaterThan(baseSched[1]!.payment);
      // Loan still amortizes to 0 on the final date.
      expect(raisedSched.at(-1)!.balanceAfter).toBe(0);
    }
  });
});
