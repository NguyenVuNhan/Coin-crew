import { describe, expect, it } from 'vitest';
import { planReadiness, type ReadinessInput } from '../src/loanReadiness';

const M = 1_000_000;
const input: ReadinessInput = {
  today: '2026-12-20',
  outstandingPrincipal: 580 * M,
  monthlyTarget: 40 * M,
  freshContributions: 30 * M,
  holdings: [
    { amount: 60 * M, availableOn: '2027-06-20' },
    { amount: 40 * M, availableOn: null },
  ],
  obligations: [
    { id: 'june', kind: 'annual', date: '2027-06-20', principalRemaining: 110 * M, interestRemaining: 10 * M },
  ],
};

describe('loan readiness', () => {
  it('covers June once and caps the next term', () => {
    const result = planReadiness({
      ...input,
      holdings: [
        ...input.holdings,
        { amount: 20 * M, availableOn: '2028-06-21' },
      ],
      obligations: [
        { id: 'next', kind: 'annual', date: '2028-06-20', principalRemaining: 50 * M, interestRemaining: 0 },
        ...input.obligations,
      ],
    });
    const [june, next] = result.annualGaps;
    expect([result.monthlyRemaining, june?.shortfall, result.maxMonths, next?.covered])
      .toEqual([10 * M, 20 * M, 6, 0]);
    expect(result.latestMaturity).toBe('2027-06-20');
  });

  it('carries only unused reserves forward across annual bills', () => {
    const result = planReadiness({
      ...input,
      monthlyTarget: 0,
      freshContributions: 0,
      holdings: [{ amount: 100 * M, availableOn: null }],
      obligations: [
        { id: 'first', kind: 'annual', date: '2027-06-20', principalRemaining: 70 * M, interestRemaining: 0 },
        { id: 'second', kind: 'annual', date: '2028-06-20', principalRemaining: 70 * M, interestRemaining: 0 },
      ],
    });
    expect(result.annualGaps.map(({ covered, shortfall }) => [covered, shortfall]))
      .toEqual([[70 * M, 0], [30 * M, 40 * M]]);
    expect(result).toMatchObject({
      readyOn: null, reason: 'unfunded-annual-bill',
      projectionGap: { id: 'second', date: '2028-06-20', shortfall: 40 * M },
    });
  });

  it('projects the payoff at month end after deducting annual interest once', () => {
    const result = planReadiness({
      ...input,
      obligations: [
        ...input.obligations,
        { id: 'salary', kind: 'monthly', date: '2027-06-20', principalRemaining: 0, interestRemaining: 200 * M },
      ],
    });
    expect(result.readyOn).toBe('2027-12-31');
    expect(result.reason).toBeNull();
    expect(result.scheduleIncomplete).toBe(true);
  });

  it('credits maturity and the contribution before paying a bill on the same day', () => {
    const result = planReadiness({
      ...input,
      outstandingPrincipal: 80 * M,
      holdings: [{ amount: 70 * M, availableOn: '2026-12-31' }],
      obligations: [
        { id: 'year-end', kind: 'annual', date: '2026-12-31', principalRemaining: 75 * M, interestRemaining: 5 * M },
      ],
    });
    expect(result.readyOn).toBe('2027-01-31');
    expect(result.projectionGap).toBeNull();
  });

  it('shows days when less than a whole month fits from the selected start', () => {
    const result = planReadiness({ ...input, startDate: '2027-05-31' });
    expect([result.maxMonths, result.maxDays]).toEqual([0, 20]);
  });

  it('uses a selected November start for a future June cutoff', () => {
    const result = planReadiness({ ...input, startDate: '2026-11-20' });
    expect(result).toMatchObject({ latestMaturity: '2027-06-20', maxMonths: 7, maxDays: null });
  });

  it('counts a clamped month-end as one whole month', () => {
    const result = planReadiness({
      ...input,
      startDate: '2027-01-31',
      obligations: [{ ...input.obligations[0]!, date: '2027-02-28' }],
    });
    expect([result.maxMonths, result.maxDays]).toEqual([1, null]);
  });

  it('reports an overdue shortage now and stops before future cash arrives', () => {
    const result = planReadiness({
      ...input,
      startDate: '2026-11-20',
      obligations: [{ ...input.obligations[0]!, date: '2026-12-19' }],
    });
    expect(result).toMatchObject({
      latestMaturity: '2026-12-19', maxMonths: 0, maxDays: 0,
      readyOn: null, reason: 'unfunded-annual-bill',
      projectionGap: { date: '2026-12-19', shortfall: 80 * M },
    });
    expect(result.annualGaps[0]).toMatchObject({
      covered: 0, shortfall: 120 * M, cashNeededNow: 80 * M,
    });
  });

  it('uses a late maturity for the overdue bill before the next deadline', () => {
    const result = planReadiness({
      ...input,
      monthlyTarget: 0,
      freshContributions: 0,
      holdings: [
        { amount: 20 * M, availableOn: '2026-12-18' },
        { amount: 50 * M, availableOn: '2026-12-19' },
      ],
      obligations: [
        { id: 'next', kind: 'annual', date: '2026-12-21', principalRemaining: 30 * M, interestRemaining: 0 },
        { id: 'overdue', kind: 'annual', date: '2026-12-18', principalRemaining: 50 * M, interestRemaining: 0 },
      ],
    });
    expect(result.annualGaps.map(({ id, covered, shortfall, cashNeededNow }) =>
      [id, covered, shortfall, cashNeededNow])).toEqual([
      ['overdue', 20 * M, 30 * M, 0],
      ['next', 20 * M, 10 * M, 0],
    ]);
    expect(result).toMatchObject({
      latestMaturity: '2026-12-21', maxMonths: 0, maxDays: 1,
      projectionGap: { id: 'next', date: '2026-12-21', shortfall: 10 * M },
    });
  });

  it('applies late cash to the earliest bill when two historical deadlines compete', () => {
    const result = planReadiness({
      ...input,
      holdings: [{ amount: 60 * M, availableOn: '2026-12-19' }],
      obligations: [
        { id: 'first', kind: 'annual', date: '2026-12-18', principalRemaining: 50 * M, interestRemaining: 0 },
        { id: 'second', kind: 'annual', date: '2026-12-19', principalRemaining: 20 * M, interestRemaining: 0 },
      ],
    });
    expect(result.annualGaps.map(({ covered, shortfall, cashNeededNow }) =>
      [covered, shortfall, cashNeededNow])).toEqual([
      [0, 50 * M, 0],
      [10 * M, 10 * M, 10 * M],
    ]);
    expect(result).toMatchObject({
      latestMaturity: '2026-12-19', maxDays: 0,
      projectionGap: { id: 'second', date: '2026-12-19', shortfall: 10 * M },
    });
  });

  it('leaves the maturity cutoff empty when every entered deadline is covered', () => {
    const result = planReadiness({ ...input, holdings: [{ amount: 120 * M, availableOn: null }] });
    expect(result).toMatchObject({ latestMaturity: null, maxMonths: null, maxDays: null });
    expect(result.annualGaps[0]?.shortfall).toBe(0);
  });

  it('uses a future maturity for arrears before covering a later bill', () => {
    const result = planReadiness({
      ...input,
      monthlyTarget: 0,
      freshContributions: 0,
      holdings: [{ amount: 50, availableOn: '2026-12-21' }],
      obligations: [
        { id: 'overdue', kind: 'annual', date: '2026-12-19', principalRemaining: 50, interestRemaining: 0 },
        { id: 'later', kind: 'annual', date: '2026-12-22', principalRemaining: 50, interestRemaining: 0 },
      ],
    });
    expect(result.annualGaps).toMatchObject([
      { id: 'overdue', covered: 0, shortfall: 50, cashNeededNow: 50 },
      { id: 'later', covered: 0, shortfall: 50, cashNeededNow: 0 },
    ]);
    expect(result.projectionGap).toEqual({ id: 'overdue', date: '2026-12-19', shortfall: 50 });
  });

  it('consumes exactly MAX_SAFE_INTEGER plus two across coverage and projection', () => {
    const max = Number.MAX_SAFE_INTEGER;
    const result = planReadiness({
      ...input,
      outstandingPrincipal: max,
      monthlyTarget: 0,
      freshContributions: 0,
      holdings: [{ amount: max, availableOn: null }, { amount: 2, availableOn: null }],
      obligations: [
        { id: 'first', kind: 'annual', date: input.today, principalRemaining: max - 1, interestRemaining: 1 },
        { id: 'second', kind: 'annual', date: input.today, principalRemaining: 0, interestRemaining: 2 },
      ],
    });
    expect(result.annualGaps.map(({ covered, shortfall }) => [covered, shortfall]))
      .toEqual([[max, 0], [2, 0]]);
    expect(result).toMatchObject({ readyOn: null, reason: 'insufficient-funds', payoffShortfall: 1 });
  });

  it('rejects an annual amount that cannot be represented as a safe VND output', () => {
    expect(() => planReadiness({
      ...input,
      obligations: [{
        ...input.obligations[0]!, principalRemaining: Number.MAX_SAFE_INTEGER, interestRemaining: 2,
      }],
    })).toThrow(RangeError);
  });

  it('reports an incomplete plan when the principal has no annual schedule', () => {
    const result = planReadiness({ ...input, obligations: [] });
    expect(result).toMatchObject({
      annualGaps: [], latestMaturity: null, readyOn: null, reason: 'missing-schedule',
    });
  });

  it('reports a payoff shortfall when there is no future funding', () => {
    const result = planReadiness({
      ...input,
      monthlyTarget: 0,
      holdings: [{ amount: 120 * M, availableOn: null }],
    });
    expect(result).toMatchObject({
      readyOn: null, reason: 'insufficient-funds', payoffShortfall: 470 * M,
    });
  });

  it('jumps across months with no maturities or bills', () => {
    const result = planReadiness({
      ...input,
      outstandingPrincipal: 10_000,
      monthlyTarget: 1,
      freshContributions: 1,
      holdings: [],
      obligations: [{ ...input.obligations[0]!, principalRemaining: 0, interestRemaining: 0 }],
    });
    expect(result.readyOn).toBe('2860-04-30');
  });

  it('reports a projection that would exceed the supported calendar range', () => {
    const result = planReadiness({
      ...input,
      monthlyTarget: 1,
      holdings: [],
      obligations: [{ ...input.obligations[0]!, principalRemaining: 0, interestRemaining: 0 }],
    });
    expect(result).toMatchObject({ readyOn: null, reason: 'projection-out-of-range' });
  });

  it('flags a required principal payment above the outstanding balance', () => {
    const result = planReadiness({
      ...input,
      outstandingPrincipal: 100 * M,
      monthlyTarget: 0,
    });
    expect(result).toMatchObject({ readyOn: null, reason: 'inconsistent-schedule' });
  });
});
