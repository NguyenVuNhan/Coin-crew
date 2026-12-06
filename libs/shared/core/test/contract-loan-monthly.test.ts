import { describe, expect, it } from 'vitest';
import { loanState, type ContractLoanTerms, type LoanPaymentPart } from '../src/contractLoan';
import {
  loanLineAmount,
  paydaysBetween,
  planLoanMonthly,
  type AlreadySaved,
  type PlannerLoan,
} from '../src/contractLoanMonthly';

function makeTerms(over: Partial<ContractLoanTerms> = {}): ContractLoanTerms {
  return {
    principal: 2_800_000_000,
    startDate: '2024-03-15',
    endDate: '2046-03-15',
    interest: { kind: 'yearly', mmdd: '12-25' },
    principalMode: 'free',
    graceEnd: null,
    shortenOnPrepay: false,
    dayCount: 'skip_first',
    rates: [{ fromDate: '2024-03-15', partAMicro: 70_000, partBMicro: 25_000 }],
    fees: [],
    feeFreePerYear: 0,
    minPrepay: 0,
    ...over,
  };
}

function seedMainLoan(
  today = '2026-12-06',
  alreadySaved: AlreadySaved | null = null,
): PlannerLoan {
  const terms = makeTerms();
  const payments: LoanPaymentPart[] = [
    { date: '2025-12-25', part: 'interest', amount: 266_000_000 },
    { date: '2025-12-25', part: 'principal', amount: 150_000_000 },
    { date: '2026-11-10', part: 'principal', amount: 50_000_000 },
  ];
  const state = loanState(terms, payments, [], today);
  return { id: 'main', name: 'Vay mua nhà', terms, state, alreadySaved };
}

function makeLoan(
  id: string,
  over: Partial<ContractLoanTerms> = {},
  today = '2026-12-06',
  payments: LoanPaymentPart[] = [],
  alreadySaved: AlreadySaved | null = null,
): PlannerLoan {
  const terms = makeTerms(over);
  const state = loanState(terms, payments, [], today);
  return { id, name: id, terms, state, alreadySaved };
}

describe('paydaysBetween', () => {
  it('returns 12 paydays between 2026-12-06 and 2027-12-25 on day 26', () => {
    const dates = paydaysBetween('2026-12-06', '2027-12-25', 26);
    expect(dates).toHaveLength(12);
    expect(dates[0]).toBe('2026-12-26');
    expect(dates[dates.length - 1]).toBe('2027-11-26');
  });
});

describe('loanLineAmount', () => {
  it('returns fixed amount for fixed mode', () => {
    expect(
      loanLineAmount({ mode: 'fixed', amount: 35_000_000, bps: null }, 0),
    ).toBe(35_000_000);
  });

  it('computes rounded percent of income from bps', () => {
    expect(
      loanLineAmount({ mode: 'percent', amount: null, bps: 3000 }, 40_000_000),
    ).toBe(12_000_000);
  });

  it('returns 0 for percent mode with income 0', () => {
    expect(
      loanLineAmount({ mode: 'percent', amount: null, bps: 3000 }, 0),
    ).toBe(0);
  });

  it('returns 0 for null amount and never returns negative', () => {
    expect(
      loanLineAmount({ mode: 'fixed', amount: null, bps: null }, 50_000_000),
    ).toBe(0);
    expect(
      loanLineAmount({ mode: 'fixed', amount: -5_000_000, bps: null }, 50_000_000),
    ).toBe(0);
    expect(
      loanLineAmount({ mode: 'percent', amount: null, bps: 3000 }, -10_000_000),
    ).toBe(0);
  });
});

describe('planLoanMonthly', () => {
  it('seed main loan with fixed 35.000.000 splits interest saving and principal, finishes in 2036', () => {
    const loan = seedMainLoan('2026-12-06');
    const res = planLoanMonthly({
      loans: [loan],
      today: '2026-12-06',
      paydayDay: 26,
      setting: { mode: 'fixed', amount: 35_000_000, percent: 0 },
      income: 0,
    });

    expect(res.monthlyAmount).toBe(35_000_000);
    expect(res.interestShort).toBe(0);
    expect(res.requiredShort).toBe(0);
    expect(res.loans).toHaveLength(1);

    const row = res.loans[0]!;
    expect(row.loanId).toBe('main');
    expect(row.forDate).toBe('2027-12-25');
    expect(row.depositBefore).toBe('2027-12-20');
    expect(row.interestSaving % 1_000).toBe(0);
    expect(row.interestSaving * 12).toBeGreaterThanOrEqual(row.billEstimate);
    expect(row.interestSaving * 12).toBeLessThan(row.billEstimate + 12_000);
    expect(row.requiredPrincipal).toBe(0);
    expect(row.principal).toBe(35_000_000 - row.interestSaving);

    expect(res.endDate).not.toBeNull();
    expect(res.endDate! >= '2036-01-01' && res.endDate! <= '2036-12-31').toBe(true);
    expect(res.contractEndDate).toBe('2046-03-15');
    expect(res.totalInterest).toBeLessThan(res.contractTotalInterest);
    expect(res.bills).toHaveLength(2);
    expect(res.bills[0]!.date).toBe('2026-12-25');
    expect(res.bills[1]!.date).toBe('2027-12-25');
    expect(res.bills[1]!.estimate).toBe(row.billEstimate);
  });

  it('payday on the interest date targets the following interest date', () => {
    const loan = seedMainLoan('2026-12-25');
    const res = planLoanMonthly({
      loans: [loan],
      today: '2026-12-25',
      paydayDay: 25,
      setting: { mode: 'fixed', amount: 35_000_000, percent: 0 },
      income: 0,
    });

    expect(res.loans).toHaveLength(1);
    expect(res.loans[0]!.forDate).toBe('2027-12-25');
  });

  it('alreadySaved reduces saving to 0 when forDate matches and is ignored when forDate passed', () => {
    const matching = seedMainLoan('2026-12-06', {
      amount: 10_000_000_000,
      forDate: '2027-12-25',
    });
    const resMatch = planLoanMonthly({
      loans: [matching],
      today: '2026-12-06',
      paydayDay: 26,
      setting: { mode: 'fixed', amount: 35_000_000, percent: 0 },
      income: 0,
    });
    expect(resMatch.loans[0]!.interestSaving).toBe(0);
    expect(resMatch.loans[0]!.principal).toBe(35_000_000);

    const passed = seedMainLoan('2026-12-06', {
      amount: 10_000_000_000,
      forDate: '2026-12-25',
    });
    const resPassed = planLoanMonthly({
      loans: [passed],
      today: '2026-12-06',
      paydayDay: 26,
      setting: { mode: 'fixed', amount: 35_000_000, percent: 0 },
      income: 0,
    });
    expect(resPassed.loans[0]!.interestSaving).toBeGreaterThan(0);
  });

  it('fixed 5.000.000 is short on interest: interestShort > 0, principal = 0, endDate = null', () => {
    const loan = seedMainLoan('2026-12-06');
    const res = planLoanMonthly({
      loans: [loan],
      today: '2026-12-06',
      paydayDay: 26,
      setting: { mode: 'fixed', amount: 5_000_000, percent: 0 },
      income: 0,
    });

    expect(res.interestShort).toBeGreaterThan(0);
    expect(res.loans.every((l) => l.principal === 0)).toBe(true);
    expect(res.endDate).toBeNull();
  });

  it('percent 30 with income 0 produces monthlyAmount = 0', () => {
    const loan = seedMainLoan('2026-12-06');
    const res = planLoanMonthly({
      loans: [loan],
      today: '2026-12-06',
      paydayDay: 26,
      setting: { mode: 'percent', amount: 35_000_000, percent: 30 },
      income: 0,
    });

    expect(res.monthlyAmount).toBe(0);
    expect(res.interestShort).toBeGreaterThan(0);
    expect(res.endDate).toBeNull();
  });

  it('yearly every: 3 loan counts 36 paydays from a period start to the 3-year interest date', () => {
    const today = '2026-12-25';
    const loan = makeLoan(
      'three-year',
      {
        principal: 1_000_000_000,
        startDate: '2026-03-15',
        endDate: '2035-12-25',
        interest: { kind: 'yearly', mmdd: '12-25', every: 3 },
        principalMode: 'free',
        rates: [{ fromDate: '2026-03-15', partAMicro: 90_000, partBMicro: 0 }],
      },
      today,
    );

    const res = planLoanMonthly({
      loans: [loan],
      today,
      paydayDay: 25,
      setting: { mode: 'fixed', amount: 20_000_000, percent: 0 },
      income: 0,
    });

    const row = res.loans[0]!;
    expect(row.forDate).toBe('2029-12-25');
    expect(paydaysBetween('2026-12-25', '2029-12-25', 25)).toHaveLength(36);
    expect(row.interestSaving * 36).toBeGreaterThanOrEqual(row.billEstimate);
    expect(row.interestSaving * 36).toBeLessThan(row.billEstimate + 36_000);
  });

  it('two loans 9,5% and 6,5%: spare principal goes to the 9,5% loan only', () => {
    const today = '2026-01-25';
    const high = makeLoan(
      'high',
      {
        principal: 1_000_000_000,
        startDate: today,
        endDate: '2036-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'free',
        rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }], // 9.5%
      },
      today,
    );
    const low = makeLoan(
      'low',
      {
        principal: 1_000_000_000,
        startDate: today,
        endDate: '2036-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'free',
        rates: [{ fromDate: today, partAMicro: 65_000, partBMicro: 0 }], // 6.5%
      },
      today,
    );

    const res = planLoanMonthly({
      loans: [low, high],
      today,
      paydayDay: 25,
      setting: { mode: 'fixed', amount: 30_000_000, percent: 0 },
      income: 0,
    });

    const lowRow = res.loans.find((l) => l.loanId === 'low')!;
    const highRow = res.loans.find((l) => l.loanId === 'high')!;
    expect(highRow.principal).toBeGreaterThan(0);
    expect(lowRow.principal).toBe(0);
  });

  it('equal-principal loan sets requiredPrincipal > 0 and reports requiredShort when amount is below savings + required', () => {
    const today = '2026-01-25';
    const eq = makeLoan(
      'eq',
      {
        principal: 240_000_000,
        startDate: today,
        endDate: '2028-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'equal', // 10M principal/month
        rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }], // ~1.9M interest
      },
      today,
    );

    const res = planLoanMonthly({
      loans: [eq],
      today,
      paydayDay: 25,
      setting: { mode: 'fixed', amount: 8_000_000, percent: 0 },
      income: 0,
    });

    expect(res.interestShort).toBe(0);
    expect(res.loans[0]!.requiredPrincipal).toBeGreaterThan(0);
    expect(res.requiredShort).toBeGreaterThan(0);
    expect(res.loans[0]!.interestSaving + res.loans[0]!.principal).toBe(8_000_000);
  });

  it('minPrincipalPerYear 120M -> requiredPrincipal >= 10M/payday and smaller plan gives requiredShort > 0', () => {
    const today = '2026-01-25';
    const loan = makeLoan(
      'min-yr',
      {
        principal: 1_000_000_000,
        startDate: today,
        endDate: '2036-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'free',
        minPrincipalPerYear: 120_000_000,
        rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }], // ~8M interest/month
      },
      today,
    );

    // Budget 15M: interestSaving ~8M, principalPart ~7M < 10M required -> requiredShort > 0
    const shortRes = planLoanMonthly({
      loans: [loan],
      today,
      paydayDay: 25,
      setting: { mode: 'fixed', amount: 15_000_000, percent: 0 },
      income: 0,
    });
    expect(shortRes.interestShort).toBe(0);
    expect(shortRes.loans[0]!.requiredPrincipal).toBeGreaterThanOrEqual(10_000_000);
    expect(shortRes.loans[0]!.requiredPrincipal).toBe(10_000_000);
    expect(shortRes.requiredShort).toBeGreaterThan(0);
    expect(shortRes.requiredShort).toBe(10_000_000 - shortRes.loans[0]!.principal);

    // Budget 25M: covers interestSaving + 10M required -> requiredShort = 0
    const okRes = planLoanMonthly({
      loans: [loan],
      today,
      paydayDay: 25,
      setting: { mode: 'fixed', amount: 25_000_000, percent: 0 },
      income: 0,
    });
    expect(okRes.interestShort).toBe(0);
    expect(okRes.loans[0]!.requiredPrincipal).toBe(10_000_000);
    expect(okRes.requiredShort).toBe(0);

    // Non-divisible yearly minimum 100M -> ceil(100M / 12 / 1000) * 1000 = 8_334_000
    const oddLoan = makeLoan(
      'min-yr-odd',
      {
        principal: 1_000_000_000,
        startDate: today,
        endDate: '2036-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'free',
        minPrincipalPerYear: 100_000_000,
        rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }],
      },
      today,
    );
    const oddRes = planLoanMonthly({
      loans: [oddLoan],
      today,
      paydayDay: 25,
      setting: { mode: 'fixed', amount: 25_000_000, percent: 0 },
      income: 0,
    });
    expect(oddRes.loans[0]!.requiredPrincipal).toBe(8_334_000);
  });

  it('paid-off loan in the list produces no row and no NaN', () => {
    const today = '2026-02-01';
    const paid = makeLoan(
      'paid',
      {
        principal: 500_000_000,
        startDate: '2026-01-25',
        endDate: '2030-01-25',
        interest: { kind: 'monthly', day: 25 },
      },
      today,
      [{ date: '2026-02-01', part: 'principal', amount: 500_000_000 }],
    );

    const res = planLoanMonthly({
      loans: [paid],
      today,
      paydayDay: 25,
      setting: { mode: 'fixed', amount: 20_000_000, percent: 0 },
      income: 0,
    });

    expect(res.loans).toEqual([]);
    expect(res.bills).toEqual([]);
    expect(res.interestShort).toBe(0);
    expect(res.requiredShort).toBe(0);
    expect(Number.isNaN(res.totalInterest)).toBe(false);
    expect(Number.isNaN(res.contractTotalInterest)).toBe(false);
  });

  it('benchmark: two loans to 2039 (3 tỷ yearly free + 1 tỷ monthly annuity), median of 20 runs < 30 ms', () => {
    const today = '2026-12-06';
    const yearlyLoan = makeLoan(
      'yearly-3b',
      {
        principal: 3_000_000_000,
        startDate: '2025-12-25',
        endDate: '2039-12-25',
        interest: { kind: 'yearly', mmdd: '12-25' },
        principalMode: 'free',
        rates: [{ fromDate: '2025-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
      },
      today,
    );
    const annuityLoan = makeLoan(
      'annuity-1b',
      {
        principal: 1_000_000_000,
        startDate: '2025-12-25',
        endDate: '2039-12-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'annuity',
        rates: [{ fromDate: '2025-12-25', partAMicro: 75_000, partBMicro: 25_000 }],
      },
      today,
    );

    const run = () =>
      planLoanMonthly({
        loans: [yearlyLoan, annuityLoan],
        today,
        paydayDay: 26,
        setting: { mode: 'fixed', amount: 60_000_000, percent: 0 },
        income: 0,
      });

    // Warm up JIT
    run();
    const times: number[] = [];
    let lastRes = run();
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      lastRes = run();
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const medianMs = times[Math.floor(times.length / 2)]!;

    expect(lastRes.loans).toHaveLength(2);
    expect(lastRes.endDate).not.toBeNull();
    console.log(`planLoanMonthly benchmark median (20 runs): ${medianMs.toFixed(2)} ms`);
    expect(medianMs).toBeLessThan(30);
  });
});
