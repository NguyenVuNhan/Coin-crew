import { describe, expect, it } from 'vitest';
import { loanState, type ContractLoanTerms } from '../src/contractLoan';
import { buildSchedule } from '../src/contractLoanSchedule';
import {
  buildLoanPlans,
  coverTarget,
  spareEstimate,
  type LoanWithState,
  type SpareMonth,
} from '../src/contractLoanPlan';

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

/** Deterministic seeded PRNG (Mulberry32) for property tests. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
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

  it('paid-off loan gives zero cover and no plans', () => {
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
    expect(
      buildLoanPlans({
        loans: [paid],
        today: '2026-02-01',
        available: 16_000_000,
        comfortablePct: 50,
        custom: null,
        payExtra: 'interest_dates',
      }),
    ).toEqual([]);
  });
});

describe('spareEstimate', () => {
  it('spare: median of last 6, excluded months left out', () => {
    const months: SpareMonth[] = [
      { month: '2026-01', income: 35_100_000, spending: 20_000_000 }, // 15.1M
      { month: '2026-02', income: 37_000_000, spending: 20_000_000 }, // 17.0M
      { month: '2026-03', income: 36_400_000, spending: 20_000_000 }, // 16.4M
      { month: '2026-04', income: 22_000_000, spending: 20_000_000 }, // 2.0M (irregular)
      { month: '2026-05', income: 36_000_000, spending: 20_000_000 }, // 16.0M
      { month: '2026-06', income: 38_300_000, spending: 20_000_000 }, // 18.3M
    ];

    const res = spareEstimate(months, ['2026-04'], null);
    expect(res.amount).toBe(16_400_000);
    expect(res.basedOn).toEqual(['2026-01', '2026-02', '2026-03', '2026-05', '2026-06']);
    expect(res.weak).toBe(false);

    // Even count uses lower middle: [15.1, 16.0, 16.4, 17.0] -> 16.0M
    const evenRes = spareEstimate(months, ['2026-04', '2026-06'], null);
    expect(evenRes.amount).toBe(16_000_000);
    expect(evenRes.basedOn).toHaveLength(4);
    expect(evenRes.weak).toBe(false);
  });

  it('spare: weak under 3 months', () => {
    const twoMonths: SpareMonth[] = [
      { month: '2026-05', income: 30_000_000, spending: 15_000_000 },
      { month: '2026-06', income: 32_000_000, spending: 16_000_000 },
    ];

    const noOverride = spareEstimate(twoMonths, [], null);
    expect(noOverride).toEqual({
      amount: null,
      basedOn: ['2026-05', '2026-06'],
      weak: true,
    });

    const withOverride = spareEstimate(twoMonths, [], 10_000_000);
    expect(withOverride).toEqual({
      amount: 10_000_000,
      basedOn: ['2026-05', '2026-06'],
      weak: true,
    });
  });
});

describe('buildLoanPlans', () => {
  it('plans: contract/comfortable/fastest', () => {
    const loan = makeLoan(
      'main',
      {
        principal: 600_000_000,
        startDate: '2026-01-25',
        endDate: '2036-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'free',
        rates: [{ fromDate: '2026-01-25', partAMicro: 70_000, partBMicro: 25_000 }], // ~4.75M/mo interest
      },
      '2026-01-25',
    );

    const plans = buildLoanPlans({
      loans: [loan],
      today: '2026-01-25',
      available: 16_000_000,
      comfortablePct: 50,
      custom: null,
      payExtra: 'interest_dates',
    });

    expect(plans.map((p) => p.key)).toEqual(['contract', 'comfortable', 'fastest']);
    const [contract, comfortable, fastest] = plans;
    expect(contract!.monthlyExtra).toBe(0);
    expect(comfortable!.monthlyExtra).toBe(8_000_000);
    expect(fastest!.monthlyExtra).toBe(16_000_000);

    expect(contract!.interestSaved).toBe(0);
    expect(contract!.monthsSooner).toBe(0);
    expect(fastest!.endDate < comfortable!.endDate).toBe(true);
    expect(comfortable!.endDate < contract!.endDate).toBe(true);
    expect(fastest!.totalInterest).toBeLessThan(comfortable!.totalInterest);
    expect(comfortable!.totalInterest).toBeLessThan(contract!.totalInterest);
    expect(fastest!.interestSaved).toBe(contract!.totalInterest - fastest!.totalInterest);
    expect(fastest!.monthsSooner).toBeGreaterThan(0);
    expect(fastest!.months).toHaveLength(12);
  });

  it('extra goes to the highest-rate loan first', () => {
    const today = '2026-01-25';

    // Case 1: 9.5% loan is not paid off before endDate -> 6.0% loan receives ZERO extra
    // (its interest equals its base contract schedule exactly; all extra reduces only the 9.5% loan).
    const highLarge = makeLoan(
      'high-large',
      {
        principal: 300_000_000,
        startDate: today,
        endDate: '2027-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'free',
        rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }], // 9.5%
      },
      today,
    );
    const lowLarge = makeLoan(
      'low-large',
      {
        principal: 100_000_000,
        startDate: today,
        endDate: '2027-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'free',
        rates: [{ fromDate: today, partAMicro: 60_000, partBMicro: 0 }], // 6.0%
      },
      today,
    );

    const plansUnpaid = buildLoanPlans({
      loans: [lowLarge, highLarge], // low first to verify rate-based ordering
      today,
      available: 15_000_000,
      comfortablePct: 50,
      custom: null,
      payExtra: 'interest_dates',
    });
    const fastestUnpaid = plansUnpaid.find((p) => p.key === 'fastest')!;

    // Reconstruct the exact extras from fastestUnpaid.months, all applied ONLY to highLarge.
    const extrasToHighOnly = fastestUnpaid.months
      .filter((m) => m.extra > 0)
      .map((m) => ({ date: `${m.month}-25`, amount: m.extra }));
    const highWithExtraInterest = buildSchedule(highLarge.terms, highLarge.state, today, {
      extra: extrasToHighOnly,
    }).reduce((s, r) => s + r.interest, 0);
    const lowBaseInterest = buildSchedule(lowLarge.terms, lowLarge.state, today).reduce(
      (s, r) => s + r.interest,
      0,
    );
    const highBaseInterest = buildSchedule(highLarge.terms, highLarge.state, today).reduce(
      (s, r) => s + r.interest,
      0,
    );

    // 6.0% loan stays on its exact base contract schedule; 100% of interestSaved comes from the 9.5% loan.
    expect(fastestUnpaid.totalInterest).toBe(highWithExtraInterest + lowBaseInterest);
    expect(fastestUnpaid.interestSaved).toBe(highBaseInterest - highWithExtraInterest);

    // Case 2: 9.5% loan (40M) is paid off in month 3 -> 6.0% loan receives NO extra in months 1-2,
    // and receives only the spillover once 9.5% principal hits 0.
    const highSmall = makeLoan(
      'high-small',
      {
        principal: 40_000_000,
        startDate: today,
        endDate: '2028-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'free',
        rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }], // 9.5%
      },
      today,
    );
    const lowSmall = makeLoan(
      'low-small',
      {
        principal: 100_000_000,
        startDate: today,
        endDate: '2028-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'free',
        rates: [{ fromDate: today, partAMicro: 60_000, partBMicro: 0 }], // 6.0%
      },
      today,
    );

    const plansSpill = buildLoanPlans({
      loans: [lowSmall, highSmall],
      today,
      available: 20_000_000,
      comfortablePct: 50,
      custom: null,
      payExtra: 'interest_dates',
    });
    const fastestSpill = plansSpill.find((p) => p.key === 'fastest')!;

    // Split fastestSpill.months extras: allocate strictly to highSmall until 40M is paid, remainder to lowSmall.
    let highRem = 40_000_000;
    const highExtras: { date: string; amount: number }[] = [];
    const lowExtras: { date: string; amount: number }[] = [];
    for (const m of fastestSpill.months) {
      if (m.extra <= 0) continue;
      const date = `${m.month}-25`;
      const toHigh = Math.min(highRem, m.extra);
      if (toHigh > 0) {
        highExtras.push({ date, amount: toHigh });
        highRem -= toHigh;
      }
      const toLow = m.extra - toHigh;
      if (toLow > 0) {
        lowExtras.push({ date, amount: toLow });
      }
    }
    // Months 1 and 2 go exclusively to highSmall; lowSmall gets its first extra only in month 3 (2026-04-25).
    expect(highRem).toBe(0);
    expect(lowExtras[0]!.date).toBe('2026-04-25');

    const expectedTotalInterest =
      buildSchedule(highSmall.terms, highSmall.state, today, { extra: highExtras }).reduce(
        (s, r) => s + r.interest,
        0,
      ) +
      buildSchedule(lowSmall.terms, lowSmall.state, today, { extra: lowExtras }).reduce(
        (s, r) => s + r.interest,
        0,
      );
    expect(fastestSpill.totalInterest).toBe(expectedTotalInterest);
  });

  it('contract plan months[].required equals 12-month sums of buildSchedule rows (equal, annuity, graceEnd)', () => {
    const today = '2026-01-25';
    const cases: { name: string; loan: LoanWithState }[] = [
      {
        name: 'equal',
        loan: makeLoan(
          'eq',
          {
            principal: 240_000_000,
            startDate: today,
            endDate: '2028-01-25',
            interest: { kind: 'monthly', day: 25 },
            principalMode: 'equal',
            rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }],
          },
          today,
        ),
      },
      {
        name: 'annuity',
        loan: makeLoan(
          'ann',
          {
            principal: 240_000_000,
            startDate: today,
            endDate: '2028-01-25',
            interest: { kind: 'monthly', day: 25 },
            principalMode: 'annuity',
            rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }],
          },
          today,
        ),
      },
      {
        name: 'graceEnd',
        loan: makeLoan(
          'grace',
          {
            principal: 240_000_000,
            startDate: today,
            endDate: '2028-01-25',
            interest: { kind: 'monthly', day: 25 },
            principalMode: 'equal',
            graceEnd: '2026-07-25',
            rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }],
          },
          today,
        ),
      },
    ];

    for (const { loan } of cases) {
      const sched = buildSchedule(loan.terms, loan.state, today);
      const expectedByMonth = new Map<string, number>();
      for (const r of sched) {
        const ym = r.date.slice(0, 7);
        expectedByMonth.set(ym, (expectedByMonth.get(ym) ?? 0) + r.interest + r.principal);
      }

      const plans = buildLoanPlans({
        loans: [loan],
        today,
        available: 20_000_000,
        comfortablePct: 50,
        custom: null,
        payExtra: 'interest_dates',
      });
      const contract = plans.find((p) => p.key === 'contract')!;
      expect(contract.months).toHaveLength(12);
      for (const m of contract.months) {
        expect(m.required).toBe(expectedByMonth.get(m.month) ?? 0);
      }
    }
  });

  it("never short: no month's extra exceeds available", () => {
    const rng = mulberry32(20261202);
    const today = '2026-01-25';
    const modes: ContractLoanTerms['principalMode'][] = ['free', 'equal', 'annuity'];
    const payExtras: ('interest_dates' | 'monthly')[] = ['interest_dates', 'monthly'];

    for (let iter = 0; iter < 200; iter++) {
      const available = Math.floor(rng() * 50_000_001);
      const loanCount = 1 + Math.floor(rng() * 3);
      const loans: LoanWithState[] = [];

      for (let i = 0; i < loanCount; i++) {
        const principal = (1 + Math.floor(rng() * 20)) * 50_000_000;
        const years = 1 + Math.floor(rng() * 5);
        const rateMicro = 50_000 + Math.floor(rng() * 80_000);
        const mode = modes[Math.floor(rng() * modes.length)]!;
        const isYearly = rng() < 0.3;
        loans.push(
          makeLoan(
            `loan-${i}`,
            {
              principal,
              startDate: today,
              endDate: `${2026 + years}-01-25`,
              interest: isYearly ? { kind: 'yearly', mmdd: '01-25' } : { kind: 'monthly', day: 25 },
              principalMode: mode,
              rates: [{ fromDate: today, partAMicro: rateMicro, partBMicro: 0 }],
            },
            today,
          ),
        );
      }

      const payExtra = payExtras[iter % 2]!;
      const plans = buildLoanPlans({
        loans,
        today,
        available,
        comfortablePct: 50,
        custom: iter % 5 === 0 ? Math.floor(rng() * 60_000_000) : null,
        payExtra,
      });

      for (const plan of plans) {
        for (const m of plan.months) {
          expect(m.extra).toBeGreaterThanOrEqual(0);
          expect(m.extra).toBeLessThanOrEqual(available);
          if (m.required > available) {
            expect(m.extra).toBe(0);
            expect(m.short).toBe(m.required - available);
          } else {
            expect(m.short).toBe(0);
            expect(m.required + m.extra).toBeLessThanOrEqual(available);
          }
        }
      }
    }
  }, 15_000);

  it('required payment larger than available is shown as short', () => {
    const today = '2026-01-25';
    const loan = makeLoan(
      'eq',
      {
        principal: 360_000_000,
        startDate: today,
        endDate: '2027-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'equal', // 30M principal/month + interest
        rates: [{ fromDate: today, partAMicro: 70_000, partBMicro: 25_000 }],
      },
      today,
    );

    const available = 10_000_000;
    const plans = buildLoanPlans({
      loans: [loan],
      today,
      available,
      comfortablePct: 50,
      custom: null,
      payExtra: 'interest_dates',
    });

    expect(plans.map((p) => p.key)).toEqual(['contract', 'comfortable', 'fastest']);
    for (const plan of plans) {
      expect(plan.months).toHaveLength(12);
      for (const m of plan.months) {
        expect(m.required).toBeGreaterThan(30_000_000);
        expect(m.extra).toBe(0);
        expect(m.short).toBe(m.required - available);
      }
    }
  });

  it("payExtra: 'interest_dates' accumulates until interest date; 'monthly' applies each month; custom plan included", () => {
    const today = '2026-01-25';
    const yearly = makeLoan(
      'yearly',
      {
        principal: 1_000_000_000,
        startDate: today,
        endDate: '2029-01-25',
        interest: { kind: 'yearly', mmdd: '01-25' },
        principalMode: 'free',
        rates: [{ fromDate: today, partAMicro: 95_000, partBMicro: 0 }],
      },
      today,
    );

    const onInterestDates = buildLoanPlans({
      loans: [yearly],
      today,
      available: 20_000_000,
      comfortablePct: 50,
      custom: 5_000_000,
      payExtra: 'interest_dates',
    });
    const monthly = buildLoanPlans({
      loans: [yearly],
      today,
      available: 20_000_000,
      comfortablePct: 50,
      custom: 5_000_000,
      payExtra: 'monthly',
    });

    expect(onInterestDates.map((p) => p.key)).toEqual([
      'contract',
      'comfortable',
      'fastest',
      'custom',
    ]);
    const customPlan = onInterestDates.find((p) => p.key === 'custom')!;
    expect(customPlan.monthlyExtra).toBe(5_000_000);
    expect(customPlan.interestSaved).toBeGreaterThan(0);

    // Paying monthly lowers principal immediately each month, saving more interest than waiting for the yearly date.
    const fastestInterestDates = onInterestDates.find((p) => p.key === 'fastest')!;
    const fastestMonthly = monthly.find((p) => p.key === 'fastest')!;
    expect(fastestInterestDates.interestSaved).toBeGreaterThan(0);
    expect(fastestMonthly.totalInterest).toBeLessThan(fastestInterestDates.totalInterest);
  });

  it('finalLump reports end-date balloon for free-principal plans and null when paid off early or amortising', () => {
    const today = '2026-12-02';
    const freeLoan = makeLoan(
      'free-main',
      {
        principal: 2_600_000_000,
        startDate: '2025-12-25',
        endDate: '2045-12-25',
        interest: { kind: 'yearly', mmdd: '12-25' },
        principalMode: 'free',
        rates: [{ fromDate: '2025-12-25', partAMicro: 70_000, partBMicro: 25_000 }],
      },
      today,
    );

    const plans = buildLoanPlans({
      loans: [freeLoan],
      today,
      available: 16_000_000,
      comfortablePct: 50,
      custom: null,
      payExtra: 'interest_dates',
      fundAvailable: 310_000_000,
    });
    const contract = plans.find((p) => p.key === 'contract')!;
    const comfortable = plans.find((p) => p.key === 'comfortable')!;
    const fastest = plans.find((p) => p.key === 'fastest')!;

    expect(contract.finalLump).toEqual({ date: '2045-12-25', amount: 2_600_000_000 });
    expect(comfortable.finalLump).not.toBeNull();
    expect(comfortable.finalLump!.date).toBe('2045-12-25');
    expect(comfortable.finalLump!.amount).toBeGreaterThan(0);
    expect(comfortable.finalLump!.amount).toBeLessThan(2_600_000_000);
    // Fastest (16M/mo = 192M/yr) pays off 2.6B well before 2045-12-25 -> no end-date lump
    expect(fastest.endDate < '2045-12-25').toBe(true);
    expect(fastest.finalLump).toBeNull();

    // Equal-principal amortising loan has no end-date balloon
    const equalLoan = makeLoan(
      'eq-loan',
      {
        principal: 240_000_000,
        startDate: '2026-01-25',
        endDate: '2028-01-25',
        interest: { kind: 'monthly', day: 25 },
        principalMode: 'equal',
        rates: [{ fromDate: '2026-01-25', partAMicro: 70_000, partBMicro: 25_000 }],
      },
      '2026-01-25',
    );
    const equalPlans = buildLoanPlans({
      loans: [equalLoan],
      today: '2026-01-25',
      available: 20_000_000,
      comfortablePct: 50,
      custom: null,
      payExtra: 'interest_dates',
    });
    for (const p of equalPlans) {
      expect(p.finalLump).toBeNull();
    }
  });

  it('fundAvailable covers required payments before comparing against available', () => {
    const today = '2026-12-02';
    const loan = makeLoan(
      'yearly-247m',
      {
        principal: 2_600_000_000,
        startDate: '2025-12-25',
        endDate: '2045-12-25',
        interest: { kind: 'yearly', mmdd: '12-25' },
        principalMode: 'free',
        rates: [{ fromDate: '2025-12-25', partAMicro: 70_000, partBMicro: 25_000 }], // 9.5% -> 247M/yr
      },
      today,
    );

    const available = 16_000_000;

    // 310M fund covers the full 247M yearly interest -> short = 0, coveredByFund = 247M
    const fullCover = buildLoanPlans({
      loans: [loan],
      today,
      available,
      comfortablePct: 50,
      custom: null,
      payExtra: 'interest_dates',
      fundAvailable: 310_000_000,
    });
    for (const plan of fullCover) {
      const dec = plan.months.find((m) => m.month === '2026-12')!;
      expect(dec.required).toBe(247_000_000);
      expect(dec.coveredByFund).toBe(247_000_000);
      expect(dec.short).toBe(0);
    }

    // 100M fund covers 100M -> short = 247M - 100M - 16M = 131M
    const partialCover = buildLoanPlans({
      loans: [loan],
      today,
      available,
      comfortablePct: 50,
      custom: null,
      payExtra: 'interest_dates',
      fundAvailable: 100_000_000,
    });
    for (const plan of partialCover) {
      const dec = plan.months.find((m) => m.month === '2026-12')!;
      expect(dec.required).toBe(247_000_000);
      expect(dec.coveredByFund).toBe(100_000_000);
      expect(dec.short).toBe(247_000_000 - 100_000_000 - available);
      expect(dec.extra).toBe(0);
    }
  });

  it('micro-benchmark: 3 tỷ yearly + 1 tỷ monthly annuity to 2039 runs under 30 ms', () => {
    const today = '2026-12-02';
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
      buildLoanPlans({
        loans: [yearlyLoan, annuityLoan],
        today,
        available: 40_000_000,
        comfortablePct: 50,
        custom: 15_000_000,
        payExtra: 'interest_dates',
        fundAvailable: 350_000_000,
      });

    // Warm up JIT once, then measure.
    run();
    const t0 = performance.now();
    const plans = run();
    const elapsedMs = performance.now() - t0;

    expect(plans).toHaveLength(4);
    console.log(`buildLoanPlans benchmark: ${elapsedMs.toFixed(2)} ms`);
    expect(elapsedMs).toBeLessThan(30);
  });
});
