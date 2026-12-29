import { describe, expect, it } from 'vitest';
import type { LoanObligationView } from '@cc/core';
import { minimumMonthlyTarget, planLoanDues, type LoanDuePlanInput } from '../src/loanPlan';
import { planReadiness, type ReadinessInput } from '../src/loanReadiness';

const M = 1_000_000;
const plan: LoanDuePlanInput = {
  startDate: '2026-01-15', endDate: '2029-01-15', rateMicro: 73_000, dueDay: 25, minPrincipalPerYear: 100 * M,
  principal: 1_000 * M, today: '2026-01-15', saved: [],
};
const saved = (row: Partial<LoanObligationView>): LoanObligationView => ({
  id: 'x', type: 'monthly', date: '2026-02-25', principal: 0, interest: 0, paidPrincipal: 0, paidInterest: 0, ...row,
});

describe('planLoanDues', () => {
  it('charges daily interest each month, the yearly minimum every 12th due, and the rest on the end date', () => {
    const rows = planLoanDues(plan);
    // 7.3% a year on 1B is 200,000 a day.
    expect(rows.slice(0, 2)).toEqual([
      { type: 'monthly', date: '2026-01-25', principal: 0, interest: 2 * M },
      { type: 'monthly', date: '2026-02-25', principal: 0, interest: 6_200_000 },
    ]);
    expect(rows.filter((row) => row.type === 'annual')).toEqual([
      { type: 'annual', date: '2026-12-25', principal: 100 * M, interest: 0 },
      { type: 'annual', date: '2027-12-25', principal: 100 * M, interest: 0 },
      { type: 'annual', date: '2028-12-25', principal: 100 * M, interest: 0 },
      { type: 'annual', date: '2029-01-15', principal: 700 * M, interest: 0 },
    ]);
    expect(rows.find((row) => row.type === 'monthly' && row.date === '2027-01-25')?.interest).toBe(31 * 180_000);
    expect(rows.at(-1)?.date).toBe('2029-01-15');
  });

  it('collects interest every few months, counted from the start month', () => {
    const quarterly = planLoanDues({ ...plan, interestEveryMonths: 3 });
    const interest = quarterly.filter((row) => row.type === 'monthly');
    expect(interest.slice(0, 2)).toEqual([
      // 100 days from 15/01 to 25/04, then 91 to 25/07, at 200,000 a day.
      { type: 'monthly', date: '2026-04-25', principal: 0, interest: 20 * M },
      { type: 'monthly', date: '2026-07-25', principal: 0, interest: 18_200_000 },
    ]);
    expect(interest.at(-1)?.date).toBe('2029-01-15');
    // The yearly principal is paid together with interest.
    expect(quarterly.filter((row) => row.type === 'annual').map((row) => row.date)).toEqual(['2027-01-25', '2028-01-25', '2029-01-15']);
    // How often it is paid does not change how much interest there is.
    const total = (every: number) => planLoanDues({ ...plan, minPrincipalPerYear: 0, interestEveryMonths: every })
      .reduce((sum, row) => sum + row.interest, 0);
    expect(total(12)).toBe(total(1));
  });

  it('charges the whole running period when it started before today', () => {
    const rows = planLoanDues({ ...plan, interestEveryMonths: 6, today: '2026-06-01' });
    expect(rows[0]).toMatchObject({ date: '2026-07-25', interest: 191 * 200_000 });
  });

  it('does not charge again for interest already on a kept due when payments become quarterly', () => {
    const rows = planLoanDues({
      ...plan, interestEveryMonths: 3, today: '2026-03-01', saved: [saved({ date: '2026-02-25', interest: 6_200_000, paidInterest: 6_200_000 })],
    });
    expect(rows[1]).toMatchObject({ date: '2026-04-25', interest: 59 * 200_000 });
  });

  it('clamps the due day to short months', () => {
    const dates = planLoanDues({ ...plan, dueDay: 31, minPrincipalPerYear: 0 }).map((row) => row.date);
    expect(dates.slice(0, 4)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('keeps past and paid dues and replaces the other future ones', () => {
    const past = saved({ date: '2026-02-25', interest: 9 });
    const paid = saved({ date: '2026-04-25', interest: 11, paidInterest: 5 });
    const rows = planLoanDues({ ...plan, today: '2026-03-10', saved: [past, paid, saved({ date: '2026-05-07', interest: 13 })] });
    expect(rows.slice(0, 4)).toEqual([
      { type: 'monthly', date: '2026-02-25', principal: 0, interest: 9 },
      { type: 'monthly', date: '2026-03-25', principal: 0, interest: 28 * 200_000 },
      { type: 'monthly', date: '2026-04-25', principal: 0, interest: 11 },
      { type: 'monthly', date: '2026-05-25', principal: 0, interest: 30 * 200_000 },
    ]);
  });

  it('counts unpaid principal on kept dues so the schedule never asks for more than is owed', () => {
    const rows = planLoanDues({
      ...plan, today: '2027-01-02', principal: 960 * M, saved: [
        saved({ type: 'annual', date: '2026-12-25', principal: 100 * M, paidPrincipal: 40 * M }),
        saved({ type: 'annual', date: '2027-12-10', principal: 100 * M, paidPrincipal: 40 * M }),
      ],
    });
    const annual = rows.filter((row) => row.type === 'annual');
    expect(annual.map((row) => row.date)).toEqual(['2026-12-25', '2027-12-10', '2028-12-25', '2029-01-15']);
    // 960M less 60M still due on each kept row leaves 840M to schedule.
    expect(annual.slice(2).reduce((sum, row) => sum + row.principal, 0)).toBe(840 * M);
  });

  it('returns only principal dues at a zero rate and refuses an end date that has passed', () => {
    expect(planLoanDues({ ...plan, rateMicro: 0 }).every((row) => row.type === 'annual')).toBe(true);
    expect(() => planLoanDues({ ...plan, today: '2029-01-15' })).toThrow(RangeError);
    expect(() => planLoanDues({ ...plan, dueDay: 32 })).toThrow(RangeError);
    expect(() => planLoanDues({ ...plan, interestEveryMonths: 13 })).toThrow(RangeError);
    expect(() => planLoanDues({ ...plan, startDate: '' })).toThrow(RangeError);
    expect(() => planLoanDues({ ...plan, endDate: '2076-01-16' })).toThrow(RangeError);
    expect(planLoanDues({ ...plan, endDate: '2076-01-15', minPrincipalPerYear: 0 }).at(-1)?.date).toBe('2076-01-15');
  });

  describe('anchored and end-only interest schedules', () => {
    const baseAnchored: Omit<LoanDuePlanInput, 'dueDay' | 'interestEveryMonths'> = {
      startDate: '2026-07-15',
      endDate: '2031-07-15',
      rateMicro: 73_000,
      minPrincipalPerYear: 0,
      principal: 1_000 * M,
      today: '2027-02-20',
      saved: [],
    };

    it('matches the design example table with zero yearly minimum principal', () => {
      const yearly = planLoanDues({
        ...baseAnchored,
        interest: { kind: 'monthly', every: 12, anchorDate: '2027-03-05' },
      });
      const yearlyInterest = yearly.filter((row) => row.type === 'monthly');
      // 233 days from 15/07/2026 to 05/03/2027 at 200,000/day.
      expect(yearlyInterest.slice(0, 3).map((row) => row.date)).toEqual(['2027-03-05', '2028-03-05', '2029-03-05']);
      expect(yearlyInterest[0]?.interest).toBe(233 * 200_000);
      // 2028 is a leap year (366 days from 05/03/2027 to 05/03/2028).
      expect(yearlyInterest[1]?.interest).toBe(366 * 200_000);
      // Remaining interest charged once at maturity in a separate monthly row.
      expect(yearlyInterest.at(-1)).toEqual({ type: 'monthly', date: '2031-07-15', principal: 0, interest: 132 * 200_000 });
      // Zero yearly minimum principal: no yearly principal rows, full principal on end date.
      expect(yearly.filter((row) => row.type === 'annual')).toEqual([
        { type: 'annual', date: '2031-07-15', principal: 1_000 * M, interest: 0 },
      ]);

      const monthly = planLoanDues({
        ...baseAnchored,
        interest: { kind: 'monthly', every: 1, anchorDate: '2027-03-05' },
      });
      const monthlyInterest = monthly.filter((row) => row.type === 'monthly');
      expect(monthlyInterest.slice(0, 3).map((row) => row.date)).toEqual(['2027-03-05', '2027-04-05', '2027-05-05']);
      // 28 days from 05/02/2027 to 05/03/2027.
      expect(monthlyInterest[0]?.interest).toBe(28 * 200_000);

      const quarterly = planLoanDues({
        ...baseAnchored,
        interest: { kind: 'monthly', every: 3, anchorDate: '2027-03-05' },
      });
      const quarterlyInterest = quarterly.filter((row) => row.type === 'monthly');
      expect(quarterlyInterest.slice(0, 3).map((row) => row.date)).toEqual(['2027-03-05', '2027-06-05', '2027-09-05']);
      // 90 days from 05/12/2026 to 05/03/2027.
      expect(quarterlyInterest[0]?.interest).toBe(90 * 200_000);
    });

    it('handles leap days and short month ends while preserving the original day after reopening', () => {
      const leapYearly = planLoanDues({
        ...baseAnchored,
        startDate: '2027-03-01',
        today: '2027-04-01',
        endDate: '2032-03-01',
        interest: { kind: 'monthly', every: 12, anchorDate: '2028-02-29' },
      }).filter((row) => row.type === 'monthly');
      expect(leapYearly.map((row) => row.date)).toEqual([
        '2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29', '2032-03-01',
      ]);

      // Reopened on a clamped February date with original day 31 preserved.
      const reopened = planLoanDues({
        ...baseAnchored,
        startDate: '2027-01-01',
        today: '2027-02-01',
        endDate: '2027-06-15',
        interest: { kind: 'monthly', day: 31, every: 1, anchorDate: '2027-02-28' },
      }).filter((row) => row.type === 'monthly');
      expect(reopened.map((row) => row.date)).toEqual([
        '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-15',
      ]);
    });

    it('charges remaining interest once at maturity even after another bill in the same month', () => {
      const rows = planLoanDues({
        ...baseAnchored,
        endDate: '2027-03-20',
        interest: { kind: 'monthly', every: 1, anchorDate: '2027-03-05' },
      }).filter((row) => row.type === 'monthly');
      expect(rows).toEqual([
        { type: 'monthly', date: '2027-03-05', principal: 0, interest: 28 * 200_000 },
        { type: 'monthly', date: '2027-03-20', principal: 0, interest: 15 * 200_000 },
      ]);
    });

    it('supports end-only interest accruing from loan start into a separate monthly row', () => {
      const rows = planLoanDues({
        ...baseAnchored,
        endDate: '2027-07-15',
        interest: { kind: 'atEnd' },
      });
      // 365 days from 2026-07-15 to 2027-07-15.
      expect(rows).toEqual([
        { type: 'annual', date: '2027-07-15', principal: 1_000 * M, interest: 0 },
        { type: 'monthly', date: '2027-07-15', principal: 0, interest: 365 * 200_000 },
      ]);
    });

    it('skips zero interest rows at zero rate', () => {
      const rows = planLoanDues({
        ...baseAnchored,
        rateMicro: 0,
        interest: { kind: 'monthly', every: 12, anchorDate: '2027-03-05' },
      });
      expect(rows).toEqual([{ type: 'annual', date: '2031-07-15', principal: 1_000 * M, interest: 0 }]);
    });

    it('uses start anniversaries for new loans with minimum principal and splits accrual at principal changes', () => {
      const rows = planLoanDues({
        ...baseAnchored,
        endDate: '2029-07-15',
        minPrincipalPerYear: 100 * M,
        interest: { kind: 'monthly', every: 12, anchorDate: '2027-03-05' },
      });
      expect(rows.filter((row) => row.type === 'annual')).toEqual([
        { type: 'annual', date: '2027-07-15', principal: 100 * M, interest: 0 },
        { type: 'annual', date: '2028-07-15', principal: 100 * M, interest: 0 },
        { type: 'annual', date: '2029-07-15', principal: 800 * M, interest: 0 },
      ]);
      // Second yearly bill (05/03/2027 -> 05/03/2028): 132 days @ 1B + 234 days @ 900M.
      expect(rows.find((row) => row.type === 'monthly' && row.date === '2028-03-05')?.interest)
        .toBe(132 * 200_000 + 234 * 180_000);
    });

    it('keeps existing annual principal dates on interest edits', () => {
      const existingAnnual = [
        saved({ id: 'a1', type: 'annual', date: '2027-12-25', principal: 100 * M }),
        saved({ id: 'a2', type: 'annual', date: '2028-12-25', principal: 100 * M }),
        saved({ id: 'a3', type: 'annual', date: '2029-07-15', principal: 800 * M }),
      ];
      const rows = planLoanDues({
        ...baseAnchored,
        endDate: '2029-07-15',
        minPrincipalPerYear: 100 * M,
        saved: existingAnnual,
        interest: { kind: 'monthly', every: 12, anchorDate: '2027-03-05' },
      });
      expect(rows.filter((row) => row.type === 'annual')).toEqual([
        { type: 'annual', date: '2027-12-25', principal: 100 * M, interest: 0 },
        { type: 'annual', date: '2028-12-25', principal: 100 * M, interest: 0 },
        { type: 'annual', date: '2029-07-15', principal: 800 * M, interest: 0 },
      ]);
    });

    it('protects past, paid, and intervening interest bills and rejects anchors on or before them', () => {
      const past = saved({ id: 'm1', date: '2027-02-05', interest: 5_000_000 });
      const intervening = saved({ id: 'm2', date: '2027-03-05', interest: 5_600_000 });
      const futurePaid = saved({ id: 'm3', date: '2027-04-05', interest: 6_200_000, paidInterest: 1_000_000 });
      const futureUnpaid = saved({ id: 'm4', date: '2027-05-05', interest: 6_000_000 });
      const existing = [past, intervening, futurePaid, futureUnpaid];

      expect(() => planLoanDues({
        ...baseAnchored,
        saved: existing,
        interest: { kind: 'monthly', every: 1, anchorDate: '2027-04-05' },
      })).toThrow(RangeError);
      expect(() => planLoanDues({
        ...baseAnchored,
        saved: existing,
        interest: { kind: 'monthly', every: 1, anchorDate: '2027-03-15' },
      })).toThrow(RangeError);

      const rows = planLoanDues({
        ...baseAnchored,
        endDate: '2027-06-15',
        saved: existing,
        interest: { kind: 'monthly', every: 1, anchorDate: '2027-05-10' },
      }).filter((row) => row.type === 'monthly');
      // Keeps past, intervening unpaid (m2), and future paid (m3); replaces m4 and resumes accrual from 2027-04-05 (35 days).
      expect(rows).toEqual([
        { type: 'monthly', date: '2027-02-05', principal: 0, interest: 5_000_000 },
        { type: 'monthly', date: '2027-03-05', principal: 0, interest: 5_600_000 },
        { type: 'monthly', date: '2027-04-05', principal: 0, interest: 6_200_000 },
        { type: 'monthly', date: '2027-05-10', principal: 0, interest: 35 * 200_000 },
        { type: 'monthly', date: '2027-06-10', principal: 0, interest: 31 * 200_000 },
        { type: 'monthly', date: '2027-06-15', principal: 0, interest: 5 * 200_000 },
      ]);
    });

    it('rejects non-existent, out-of-range, or inconsistent anchor dates', () => {
      for (const interest of [
        { kind: 'monthly' as const, every: 1, anchorDate: '2027-02-29' }, // non-existent leap day
        { kind: 'monthly' as const, every: 1, anchorDate: '2027-02-20' }, // on today
        { kind: 'monthly' as const, every: 1, anchorDate: '2026-07-15' }, // on start
        { kind: 'monthly' as const, every: 1, anchorDate: '2031-07-16' }, // after maturity
        { kind: 'monthly' as const, every: 0, anchorDate: '2027-03-05' },
        { kind: 'monthly' as const, every: 13, anchorDate: '2027-03-05' },
        { kind: 'monthly' as const, day: 31, every: 1, anchorDate: '2027-02-15' }, // day doesn't match anchor
      ]) {
        expect(() => planLoanDues({ ...baseAnchored, interest }), JSON.stringify(interest)).toThrow(RangeError);
      }
    });
  });
});

describe('minimumMonthlyTarget', () => {
  const base: Omit<ReadinessInput, 'monthlyTarget'> = {
    today: '2026-01-15', outstandingPrincipal: 1_000 * M, freshContributions: 0, holdings: [],
    obligations: planLoanDues(plan).map((row, index) => ({
      id: String(index), kind: row.type, date: row.date, principalRemaining: row.principal, interestRemaining: row.interest,
    })),
  };

  it.each([
    ['no savings', {}],
    ['savings and a later deposit', { holdings: [{ amount: 90 * M, availableOn: null }, { amount: 300 * M, availableOn: '2028-06-01' }] }],
    ['money already saved this month', { freshContributions: 35 * M }],
    ['more saved this month than the target', { freshContributions: 200 * M, holdings: [{ amount: 200 * M, availableOn: null }] }],
  ] satisfies [string, Partial<ReadinessInput>][])('is the lowest 1,000₫ step that clears the loan on time: %s', (_, extra) => {
    const input = { ...base, ...extra };
    const { amount, gap } = minimumMonthlyTarget(input);
    expect(gap).toBeNull();
    expect(amount % 1000).toBe(0);
    const ready = planReadiness({ ...input, monthlyTarget: amount });
    expect(ready.readyOn).not.toBeNull();
    expect(ready.readyOn! <= plan.endDate).toBe(true);
    const below = planReadiness({ ...input, monthlyTarget: amount - 1000 });
    expect(below.readyOn === null || below.readyOn > plan.endDate).toBe(true);
  });

  it('is zero when savings already cover everything', () => {
    expect(minimumMonthlyTarget({ ...base, holdings: [{ amount: 1_000 * M, availableOn: null }] })).toEqual({ amount: 0, gap: null });
  });

  it('reports a bill due before the next month-end saving can reach it', () => {
    const result = minimumMonthlyTarget({ ...base, obligations: [
      { id: 'soon', kind: 'annual', date: '2026-01-20', principalRemaining: 10 * M, interestRemaining: 0 },
      { id: 'later', kind: 'annual', date: '2026-03-31', principalRemaining: 20 * M, interestRemaining: 0 },
    ] });
    expect(result).toEqual({ amount: 10 * M, gap: { date: '2026-01-20', shortfall: 10 * M } });
  });
});
