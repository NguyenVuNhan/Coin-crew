import { describe, expect, it } from 'vitest';
import {
  depositLinks,
  divideSavings,
  loanMissing,
  MAX_SAVING_LOANS,
  planReadiness,
  planWithoutDraft,
  previewSaving,
  spendReturned,
  splitByShares,
  type LoanSavingsPlan,
  type PlanBill,
  type PlanLoan,
  type PlanReturned,
  type PlanSaving,
  type SavingDraft,
  type SavingLink,
} from '../src';
import type { LoanOverview } from '@cc/core';

const M = 1_000_000;
const TODAY = '2026-12-28';

function loan(
  id: string,
  outstandingPrincipal: number,
  bills: PlanBill[] = [],
  name = id,
): PlanLoan {
  return { id, name, outstandingPrincipal, bills };
}

function bill(id: string, date: string, amount: number): PlanBill {
  return { id, date, amount };
}

function autoLinks(...loanIds: string[]): SavingLink[] {
  return loanIds.map((loanId) => ({ loanId, typedAmount: null }));
}

function saving(
  id: string,
  amount: number,
  endDate: string,
  links: SavingLink[],
  opts: { walletId?: string; createdAt?: string } = {},
): PlanSaving {
  return {
    id,
    walletId: opts.walletId ?? 'w1',
    amount,
    endDate,
    createdAt: opts.createdAt ?? '2026-12-28T00:00:00Z',
    links,
  };
}

function d1Loans(): PlanLoan[] {
  return [
    loan('H', 500 * M, [bill('h1', '2027-07-15', 60 * M)], 'House'),
    loan('C', 300 * M, [bill('c1', '2027-09-01', 85 * M)], 'Car'),
  ];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function shuffle<T>(rng: () => number, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(rng, 0, i);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

function randomDate(rng: () => number, minYear: number, maxYear: number): string {
  const year = randInt(rng, minYear, maxYear);
  const month = String(randInt(rng, 1, 12)).padStart(2, '0');
  const day = String(randInt(rng, 1, 28)).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

describe('worked examples D1-D17', () => {
  it('D1: fills earliest bill first and is independent of ticked order', () => {
    const planHC: LoanSavingsPlan = {
      today: TODAY,
      loans: d1Loans(),
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [],
    };
    const resHC = divideSavings(planHC).get('s1');
    expect(resHC).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 60 * M, billDate: '2027-07-15' },
        { loanId: 'C', amount: 40 * M, billDate: '2027-09-01' },
      ],
    });
    expect(loanMissing(planHC, 'H')).toBe(0);
    expect(loanMissing(planHC, 'C')).toBe(45 * M);

    const planCH: LoanSavingsPlan = {
      ...planHC,
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('C', 'H'))],
    };
    const resCH = divideSavings(planCH).get('s1');
    expect(resCH).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'C', amount: 40 * M, billDate: '2027-09-01' },
        { loanId: 'H', amount: 60 * M, billDate: '2027-07-15' },
      ],
    });
  });

  it('D2: two years of bills', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [
        loan('H', 500 * M, [
          bill('h1', '2027-07-15', 60 * M),
          bill('h2', '2028-07-15', 60 * M),
        ]),
        loan('C', 300 * M, [
          bill('c1', '2027-09-01', 85 * M),
          bill('c2', '2028-09-01', 85 * M),
        ]),
      ],
      savings: [saving('s1', 220 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 120 * M, billDate: '2027-07-15' },
        { loanId: 'C', amount: 100 * M, billDate: '2027-09-01' },
      ],
    });
  });

  it('D3: ends between two bills; warns on late loan and keeps C bill 85M short', () => {
    const loans = [
      loan('H', 500 * M, [bill('h1', '2027-07-15', 60 * M)]),
      loan('C', 300 * M, [bill('c1', '2027-06-01', 85 * M)]),
    ];
    const basePlan: LoanSavingsPlan = { today: TODAY, loans, savings: [], returned: [] };
    const draft: SavingDraft = {
      amount: 100 * M,
      endDate: '2027-06-28',
      walletId: 'w1',
      links: autoLinks('H', 'C'),
      ownCashUsed: 0,
    };
    const preview = previewSaving(basePlan, draft);
    expect(preview).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 60 * M, billDate: '2027-07-15' },
        { loanId: 'C', amount: 40 * M, billDate: '2027-06-01' },
      ],
      late: [{ loanId: 'C', date: '2027-06-01' }],
    });

    const savedPlan: LoanSavingsPlan = {
      today: TODAY,
      loans,
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [],
    };
    expect(loanMissing(savedPlan, 'H')).toBe(0);
    expect(loanMissing(savedPlan, 'C')).toBe(85 * M);
  });

  it('D4: three savings with a single-loan saving first, then two shared savings', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: d1Loans(),
      savings: [
        saving('s1', 50 * M, '2027-06-01', autoLinks('H', 'C')),
        saving('s2', 30 * M, '2027-08-20', autoLinks('H', 'C')),
        saving('s3', 40 * M, '2027-05-01', autoLinks('H')),
      ],
      returned: [],
    };
    const res = divideSavings(plan);
    expect(res.get('s3')).toEqual({
      incomplete: false,
      shares: [{ loanId: 'H', amount: 40 * M, billDate: '2027-07-15' }],
    });
    expect(res.get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 20 * M, billDate: '2027-07-15' },
        { loanId: 'C', amount: 30 * M, billDate: '2027-09-01' },
      ],
    });
    expect(res.get('s2')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 0, billDate: null },
        { loanId: 'C', amount: 30 * M, billDate: '2027-09-01' },
      ],
    });
    expect(loanMissing(plan, 'H')).toBe(0);
    expect(loanMissing(plan, 'C')).toBe(25 * M);
  });

  it('D5: loan with 0 outstanding principal ignores remaining bills and gets 0', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [
        loan('H', 0, [bill('h1', '2027-07-15', 60 * M)]),
        loan('C', 300 * M, [bill('c1', '2027-09-01', 85 * M)]),
      ],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 0, billDate: null },
        { loanId: 'C', amount: 100 * M, billDate: '2027-09-01' },
      ],
    });
  });

  it('D6: when H is settled, C gets the full saving', () => {
    const planWithoutHLink: LoanSavingsPlan = {
      today: TODAY,
      loans: [loan('C', 300 * M, [bill('c1', '2027-09-01', 85 * M)])],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('C'))],
      returned: [],
    };
    expect(divideSavings(planWithoutHLink).get('s1')).toEqual({
      incomplete: false,
      shares: [{ loanId: 'C', amount: 100 * M, billDate: '2027-09-01' }],
    });

    const planWithSettledLink: LoanSavingsPlan = {
      ...planWithoutHLink,
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H', 'C'))],
    };
    expect(divideSavings(planWithSettledLink).get('s1')).toEqual({
      incomplete: false,
      shares: [{ loanId: 'C', amount: 100 * M, billDate: '2027-09-01' }],
    });
  });

  it('D7: typed amounts H 30, C 70', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: d1Loans(),
      savings: [
        saving('s1', 100 * M, '2027-06-28', [
          { loanId: 'H', typedAmount: 30 * M },
          { loanId: 'C', typedAmount: 70 * M },
        ]),
      ],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 30 * M, billDate: '2027-07-15' },
        { loanId: 'C', amount: 70 * M, billDate: '2027-09-01' },
      ],
    });
  });

  it('D8: typed saving lowered to 80 caps in ticked order and marks incomplete', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: d1Loans(),
      savings: [
        saving('s1', 80 * M, '2027-06-28', [
          { loanId: 'H', typedAmount: 30 * M },
          { loanId: 'C', typedAmount: 70 * M },
        ]),
      ],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: true,
      shares: [
        { loanId: 'H', amount: 30 * M, billDate: '2027-07-15' },
        { loanId: 'C', amount: 50 * M, billDate: '2027-09-01' },
      ],
    });
  });

  it('D9: typed H 50, X 30, C 20 after X is settled leaves 30 unclaimed and incomplete', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: d1Loans(),
      savings: [
        saving('s1', 100 * M, '2027-06-28', [
          { loanId: 'H', typedAmount: 50 * M },
          { loanId: 'C', typedAmount: 20 * M },
        ]),
      ],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: true,
      shares: [
        { loanId: 'H', amount: 50 * M, billDate: '2027-07-15' },
        { loanId: 'C', amount: 20 * M, billDate: '2027-09-01' },
      ],
    });
  });

  it('D10: typed H 50, X 50 after X is settled gives H all 100 and is complete', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [loan('H', 500 * M, [bill('h1', '2027-07-15', 60 * M)])],
      savings: [
        saving('s1', 100 * M, '2027-06-28', [{ loanId: 'H', typedAmount: 50 * M }]),
      ],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [{ loanId: 'H', amount: 100 * M, billDate: '2027-07-15' }],
    });
  });

  it('D11: remainder goes to loan with no schedule first', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [
        loan('C', 300 * M, [bill('c1', '2027-09-01', 85 * M)]),
        loan('N', 400 * M, []),
      ],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('C', 'N'))],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'C', amount: 85 * M, billDate: '2027-09-01' },
        { loanId: 'N', amount: 15 * M, billDate: null },
      ],
    });
  });

  it('D12: fills bills, then principal left, then overflow to first loan', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [
        loan('H', 70 * M, [bill('h1', '2027-07-15', 60 * M)]),
        loan('C', 90 * M, [bill('c1', '2027-09-01', 85 * M)]),
      ],
      savings: [saving('s1', 200 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 110 * M, billDate: '2027-07-15' },
        { loanId: 'C', amount: 90 * M, billDate: '2027-09-01' },
      ],
    });
  });

  it('D13: existing returned money reduces H need before dividing', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: d1Loans(),
      savings: [saving('s1', 50 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [
        { depositId: 'r0', loanId: 'H', walletId: 'w1', amount: 25 * M, returnedOn: '2026-12-20' },
      ],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 35 * M, billDate: '2027-07-15' },
        { loanId: 'C', amount: 15 * M, billDate: '2027-09-01' },
      ],
    });
  });

  it('D14: same bill date breaks ties by ticked order and ends-on-bill-date is on time', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [
        loan('H', 500 * M, [bill('h1', '2027-07-15', 60 * M)]),
        loan('C', 300 * M, [bill('c1', '2027-07-15', 85 * M)]),
      ],
      savings: [saving('s1', 100 * M, '2027-07-15', autoLinks('C', 'H'))],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'C', amount: 85 * M, billDate: '2027-07-15' },
        { loanId: 'H', amount: 15 * M, billDate: '2027-07-15' },
      ],
    });
  });

  it('D15: overdue bill is late for a future saving so on-time C goes first', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [
        loan('H', 500 * M, [bill('h1', '2026-12-01', 60 * M)]),
        loan('C', 300 * M, [bill('c1', '2027-09-01', 85 * M)]),
      ],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 15 * M, billDate: '2026-12-01' },
        { loanId: 'C', amount: 85 * M, billDate: '2027-09-01' },
      ],
    });
  });

  it('D16: after H 2027 bill is paid, C 2027 bill comes before H 2028 bill', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [
        loan('H', 500 * M, [bill('h2', '2028-07-15', 60 * M)]),
        loan('C', 300 * M, [bill('c1', '2027-09-01', 85 * M)]),
      ],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [],
    };
    expect(divideSavings(plan).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 15 * M, billDate: '2028-07-15' },
        { loanId: 'C', amount: 85 * M, billDate: '2027-09-01' },
      ],
    });
  });

  it('D17: one-loan saving always gets full amount regardless of bills or principal', () => {
    const withBills: LoanSavingsPlan = {
      today: TODAY,
      loans: [loan('H', 500 * M, [bill('h1', '2027-07-15', 60 * M)])],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H'))],
      returned: [],
    };
    expect(divideSavings(withBills).get('s1')).toEqual({
      incomplete: false,
      shares: [{ loanId: 'H', amount: 100 * M, billDate: '2027-07-15' }],
    });

    const noBills: LoanSavingsPlan = {
      today: TODAY,
      loans: [loan('H', 500 * M, [])],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H'))],
      returned: [],
    };
    expect(divideSavings(noBills).get('s1')).toEqual({
      incomplete: false,
      shares: [{ loanId: 'H', amount: 100 * M, billDate: null }],
    });

    const zeroPrincipal: LoanSavingsPlan = {
      today: TODAY,
      loans: [loan('H', 0, [bill('h1', '2027-07-15', 60 * M)])],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H'))],
      returned: [],
    };
    expect(divideSavings(zeroPrincipal).get('s1')).toEqual({
      incomplete: false,
      shares: [{ loanId: 'H', amount: 100 * M, billDate: null }],
    });
  });
});

describe('splitByShares', () => {
  it('matches the three worked splits', () => {
    expect(splitByShares(102_600_000, [60_000_000, 40_000_000], 100_000_000)).toEqual([
      61_560_000,
      41_040_000,
    ]);
    expect(splitByShares(100, [1, 1, 1], 3)).toEqual([33, 33, 34]);
    expect(splitByShares(10, [3, 3, 3], 9)).toEqual([3, 3, 4]);
  });

  it('uses BigInt for large safe integers and throws RangeError when result overflows', () => {
    const big = 1_000_000_000_000;
    expect(splitByShares(big, [3 * big, 7 * big], 10 * big)).toEqual([
      300_000_000_000,
      700_000_000_000,
    ]);
    expect(() => splitByShares(Number.MAX_SAFE_INTEGER, [2], 1)).toThrow(RangeError);
    expect(() => splitByShares(100, [1], 0)).toThrow(RangeError);
    expect(() => splitByShares(10.5, [1], 1)).toThrow(RangeError);
  });
});

describe('billDate, spendReturned, and loanMissing rules', () => {
  it('sets billDate for typed and one-loan savings in saving order after returned money', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [
        loan('H', 500 * M, [
          bill('h1', '2027-07-15', 60 * M),
          bill('h2', '2028-07-15', 60 * M),
        ]),
        loan('C', 300 * M, [bill('c1', '2027-09-01', 85 * M)]),
        loan('Z', 0, [bill('z1', '2027-05-01', 50 * M)]),
      ],
      savings: [
        saving('sLater', 100 * M, '2027-06-28', [
          { loanId: 'H', typedAmount: 60 * M },
          { loanId: 'C', typedAmount: 40 * M },
        ]),
        saving('sEarlier', 40 * M, '2027-05-01', autoLinks('H')),
        saving('sAfterBoth', 50 * M, '2027-07-01', [
          { loanId: 'H', typedAmount: 20 * M },
          { loanId: 'Z', typedAmount: 30 * M },
        ]),
        saving('sCappedZero', 20 * M, '2027-07-05', [
          { loanId: 'H', typedAmount: 20 * M },
          { loanId: 'C', typedAmount: 10 * M },
        ]),
      ],
      returned: [
        { depositId: 'r1', loanId: 'H', walletId: 'w1', amount: 20 * M, returnedOn: '2026-12-20' },
      ],
    };

    const res = divideSavings(plan);
    // sEarlier (05-01, 1 loan) sees 20M returned < 60M -> covers h1 (2027-07-15)
    expect(res.get('sEarlier')).toEqual({
      incomplete: false,
      shares: [{ loanId: 'H', amount: 40 * M, billDate: '2027-07-15' }],
    });
    // sLater (06-28, typed) sees 20M + 40M = 60M covering h1 -> H advances to h2 (2028-07-15)
    expect(res.get('sLater')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 60 * M, billDate: '2028-07-15' },
        { loanId: 'C', amount: 40 * M, billDate: '2027-09-01' },
      ],
    });
    // sAfterBoth (07-01, typed) sees both H bills covered (120M) and Z principal 0 -> both null
    expect(res.get('sAfterBoth')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 20 * M, billDate: null },
        { loanId: 'Z', amount: 30 * M, billDate: null },
      ],
    });
    // sCappedZero gives C a share of 0 -> billDate null
    expect(res.get('sCappedZero')).toEqual({
      incomplete: true,
      shares: [
        { loanId: 'H', amount: 20 * M, billDate: null },
        { loanId: 'C', amount: 0, billDate: null },
      ],
    });
  });

  it('spendReturned goes loan by loan in ticked order, oldest first within each loan, preserving equal-date input order', () => {
    const lots = [
      { id: 'cOld', loanId: 'C', amount: 20 * M, returnedOn: '2027-06-01' },
      { id: 'hNew', loanId: 'H', amount: 15 * M, returnedOn: '2027-06-10' },
      { id: 'hEq1', loanId: 'H', amount: 10 * M, returnedOn: '2027-06-05' },
      { id: 'hEq2', loanId: 'H', amount: 12 * M, returnedOn: '2027-06-05' },
      { id: 'other', loanId: 'X', amount: 50 * M, returnedOn: '2027-05-01' },
    ];
    const snapshot = structuredClone(lots);

    // Automatic (limits = null): H goes before C even though C has an older lot.
    // Within H: hEq1 (06-05) is consumed before hEq2 (06-05, input order), then hNew (06-10).
    const equalDateRes = spendReturned(lots, 15 * M, ['H'], null);
    expect(equalDateRes).toEqual({
      used: 15 * M,
      lots: [
        { id: 'cOld', loanId: 'C', amount: 20 * M, returnedOn: '2027-06-01' },
        { id: 'hNew', loanId: 'H', amount: 15 * M, returnedOn: '2027-06-10' },
        { id: 'hEq2', loanId: 'H', amount: 7 * M, returnedOn: '2027-06-05' },
        { id: 'other', loanId: 'X', amount: 50 * M, returnedOn: '2027-05-01' },
      ],
    });

    const autoRes = spendReturned(lots, 30 * M, ['H', 'C'], null);
    expect(autoRes).toEqual({
      used: 30 * M,
      lots: [
        { id: 'cOld', loanId: 'C', amount: 20 * M, returnedOn: '2027-06-01' },
        { id: 'hNew', loanId: 'H', amount: 7 * M, returnedOn: '2027-06-10' },
        { id: 'other', loanId: 'X', amount: 50 * M, returnedOn: '2027-05-01' },
      ],
    });
    expect(lots).toEqual(snapshot);

    // Fixed limits: pass 1 takes up to each loan's limit (H 10, C 20 -> C runs out at 20, rem 15),
    // pass 2 takes remaining 15 from H (hEq2 12, then hNew 3).
    const fixedRes = spendReturned(
      lots,
      45 * M,
      ['H', 'C'],
      new Map([
        ['H', 10 * M],
        ['C', 25 * M],
      ]),
    );
    expect(fixedRes).toEqual({
      used: 45 * M,
      lots: [
        { id: 'hNew', loanId: 'H', amount: 12 * M, returnedOn: '2027-06-10' },
        { id: 'other', loanId: 'X', amount: 50 * M, returnedOn: '2027-05-01' },
      ],
    });
    expect(lots).toEqual(snapshot);
  });

  it('loanMissing returns shortfall of earliest unpaid bill, 0 when covered even if a later bill is not, and null when no bill counts', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: [
        loan('H', 500 * M, [
          bill('h1', '2027-07-15', 60 * M),
          bill('h2', '2028-07-15', 60 * M),
        ]),
        loan('C', 300 * M, [bill('c1', '2027-09-01', 85 * M)]),
        loan('N', 400 * M, []),
        loan('Z', 0, [bill('z1', '2027-07-15', 60 * M)]),
      ],
      savings: [saving('s1', 60 * M, '2027-06-28', autoLinks('H'))],
      returned: [],
    };
    // H's first bill (2027-07-15) is covered on time even though 2028-07-15 is uncovered.
    expect(loanMissing(plan, 'H')).toBe(0);
    expect(loanMissing(plan, 'C')).toBe(85 * M);
    expect(loanMissing(plan, 'N')).toBeNull();
    expect(loanMissing(plan, 'Z')).toBeNull();
    expect(loanMissing(plan, 'missing')).toBeNull();
  });
});

describe('helpers, edge cases, and purity', () => {
  it('exports MAX_SAVING_LOANS = 10 and resolves depositLinks for new and legacy views', () => {
    expect(MAX_SAVING_LOANS).toBe(10);
    expect(depositLinks({ loanId: null })).toEqual([]);
    expect(depositLinks({ loanId: 'H' })).toEqual([
      { loanId: 'H', typedAmount: null, finalAmount: null },
    ]);
    const existing = [
      { loanId: 'H', typedAmount: 30 * M, finalAmount: null },
      { loanId: 'C', typedAmount: 70 * M, finalAmount: null },
    ];
    const links = depositLinks({ loanId: 'H', loanLinks: existing });
    expect(links).toEqual(existing);
    expect(links).not.toBe(existing);
  });

  it('previewSaving without endDate uses today and reports no late loans; editing keeps id and createdAt tie-break', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: d1Loans(),
      savings: [
        saving('s1', 40 * M, '2027-06-28', autoLinks('H', 'C'), {
          createdAt: '2026-12-20T00:00:00Z',
        }),
        saving('s2', 40 * M, '2027-06-28', autoLinks('H', 'C'), {
          createdAt: '2026-12-25T00:00:00Z',
        }),
      ],
      returned: [],
    };

    // Editing s1 keeps its earlier createdAt, so s1 fills H first (40M of 60M) before s2.
    const edited = previewSaving(plan, {
      amount: 40 * M,
      endDate: '2027-06-28',
      walletId: 'w1',
      links: autoLinks('H', 'C'),
      ownCashUsed: 0,
      replacesDepositId: 's1',
    });
    expect(edited.shares).toEqual([
      { loanId: 'H', amount: 40 * M, billDate: '2027-07-15' },
      { loanId: 'C', amount: 0, billDate: null },
    ]);

    // A brand-new saving counts as newest (after s1 and s2, which already gave H 60M and C 20M).
    const added = previewSaving(plan, {
      amount: 40 * M,
      endDate: '2027-06-28',
      walletId: 'w1',
      links: autoLinks('H', 'C'),
      ownCashUsed: 0,
    });
    expect(added.shares).toEqual([
      { loanId: 'H', amount: 0, billDate: null },
      { loanId: 'C', amount: 40 * M, billDate: '2027-09-01' },
    ]);

    // Without endDate, late is always empty even if bills are overdue.
    const overduePlan: LoanSavingsPlan = {
      today: TODAY,
      loans: [loan('H', 500 * M, [bill('h1', '2026-12-01', 60 * M)])],
      savings: [],
      returned: [],
    };
    const noEnd = previewSaving(overduePlan, {
      amount: 60 * M,
      endDate: null,
      walletId: 'w1',
      links: autoLinks('H'),
      ownCashUsed: 0,
    });
    expect(noEnd).toEqual({
      incomplete: false,
      shares: [{ loanId: 'H', amount: 60 * M, billDate: '2026-12-01' }],
      late: [],
    });
  });

  it('gives Step 4 overflow to first loan with positive principal, or first loan when all have 0 principal', () => {
    const oneZero: LoanSavingsPlan = {
      today: TODAY,
      loans: [loan('H', 0, [bill('h1', '2027-07-15', 60 * M)]), loan('C', 50 * M, [])],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [],
    };
    expect(divideSavings(oneZero).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 0, billDate: null },
        { loanId: 'C', amount: 100 * M, billDate: null },
      ],
    });

    const bothZero: LoanSavingsPlan = {
      today: TODAY,
      loans: [loan('H', 0, []), loan('C', 0, [])],
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [],
    };
    expect(divideSavings(bothZero).get('s1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 100 * M, billDate: null },
        { loanId: 'C', amount: 0, billDate: null },
      ],
    });
  });

  it('does not mutate inputs and rejects unsafe integer inputs with RangeError', () => {
    const plan: LoanSavingsPlan = {
      today: TODAY,
      loans: d1Loans(),
      savings: [saving('s1', 100 * M, '2027-06-28', autoLinks('H', 'C'))],
      returned: [
        { depositId: 'r1', loanId: 'H', walletId: 'w1', amount: 25 * M, returnedOn: '2026-12-20' },
      ],
    };
    const draft: SavingDraft = {
      amount: 50 * M,
      endDate: '2027-06-28',
      walletId: 'w1',
      links: autoLinks('H', 'C'),
      ownCashUsed: 10 * M,
      replacesDepositId: 's1',
    };
    const planBefore = structuredClone(plan);
    const draftBefore = structuredClone(draft);

    divideSavings(plan);
    loanMissing(plan, 'H');
    planWithoutDraft(plan, draft);
    previewSaving(plan, draft);

    expect(plan).toEqual(planBefore);
    expect(draft).toEqual(draftBefore);

    expect(() =>
      divideSavings({
        ...plan,
        savings: [saving('bad', Number.MAX_SAFE_INTEGER + 1, '2027-06-28', autoLinks('H'))],
      }),
    ).toThrow(RangeError);
    expect(() =>
      divideSavings({
        ...plan,
        savings: [saving('bad', 1.5, '2027-06-28', autoLinks('H'))],
      }),
    ).toThrow(RangeError);
  });
});

describe('seeded property tests (200 cases)', () => {
  it('preserves sums, non-negativity, input-order independence, and full one-loan shares', () => {
    const rng = mulberry32(0x5eed2026);

    for (let c = 0; c < 200; c++) {
      const loanCount = randInt(rng, 1, 5);
      const loans: PlanLoan[] = [];
      for (let i = 0; i < loanCount; i++) {
        const id = `L${i}`;
        const principal = rng() < 0.12 ? 0 : randInt(rng, 10, 500) * M;
        const billCount = randInt(rng, 0, 3);
        const bills: PlanBill[] = [];
        for (let b = 0; b < billCount; b++) {
          bills.push(bill(`${id}_b${b}`, randomDate(rng, 2026, 2029), randInt(rng, 5, 100) * M));
        }
        loans.push(loan(id, principal, bills));
      }

      const returnedCount = randInt(rng, 0, 4);
      const returned: PlanReturned[] = [];
      for (let r = 0; r < returnedCount; r++) {
        const loanId = `L${randInt(rng, 0, loanCount - 1)}`;
        returned.push({
          depositId: `ret${r}`,
          loanId,
          walletId: rng() < 0.5 ? 'w1' : 'w2',
          amount: randInt(rng, 1, 60) * M,
          returnedOn: `2026-12-${String(randInt(rng, 1, 28)).padStart(2, '0')}`,
        });
      }

      const savingCount = randInt(rng, 1, 6);
      const savings: PlanSaving[] = [];
      for (let s = 0; s < savingCount; s++) {
        const amount = randInt(rng, 1, 250) * M;
        const linkCount = Math.min(loanCount, randInt(rng, 1, Math.min(4, loanCount)));
        const picked = shuffle(
          rng,
          loans.map((l) => l.id),
        ).slice(0, linkCount);
        const modeRoll = rng();
        let links: SavingLink[];
        if (linkCount === 1 || modeRoll < 0.65) {
          links = picked.map((loanId) => ({ loanId, typedAmount: null }));
        } else if (modeRoll < 0.85) {
          // Complete typed split summing to amount
          let left = amount;
          links = picked.map((loanId, idx) => {
            if (idx === picked.length - 1) return { loanId, typedAmount: left };
            const maxHere = left - (picked.length - 1 - idx);
            const part = maxHere >= 1 ? randInt(rng, 1, maxHere) : 1;
            left -= part;
            return { loanId, typedAmount: part };
          });
        } else {
          // Potentially incomplete typed split
          links = picked.map((loanId) => ({
            loanId,
            typedAmount: randInt(rng, 1, 150) * M,
          }));
        }
        const createdDay = String(randInt(rng, 1, 28)).padStart(2, '0');
        savings.push(
          saving(`s${s}`, amount, randomDate(rng, 2026, 2029), links, {
            walletId: rng() < 0.5 ? 'w1' : 'w2',
            createdAt: `2026-12-${createdDay}T00:00:00Z`,
          }),
        );
      }

      const plan: LoanSavingsPlan = { today: TODAY, loans, savings, returned };
      const result = divideSavings(plan);

      for (const s of savings) {
        const div = result.get(s.id);
        expect(div).toBeDefined();
        if (!div) continue;

        let sum = 0;
        for (const share of div.shares) {
          expect(share.amount).toBeGreaterThanOrEqual(0);
          sum += share.amount;
        }
        if (!div.incomplete) {
          expect(sum).toBe(s.amount);
        } else {
          expect(sum).toBeLessThanOrEqual(s.amount);
        }
        if (s.links.length === 1) {
          expect(div.incomplete).toBe(false);
          expect(div.shares).toHaveLength(1);
          expect(div.shares[0]?.amount).toBe(s.amount);
        }
      }

      // Shuffling input lists (loans, each loan's bills, savings, returned) must not change results.
      const shuffledPlan: LoanSavingsPlan = {
        today: TODAY,
        loans: shuffle(
          rng,
          loans.map((l) => ({ ...l, bills: shuffle(rng, l.bills) })),
        ),
        savings: shuffle(rng, savings),
        returned: shuffle(rng, returned),
      };
      const shuffledResult = divideSavings(shuffledPlan);
      expect(shuffledResult.size).toBe(result.size);
      for (const [id, div] of result) {
        expect(shuffledResult.get(id)).toEqual(div);
      }
    }
  });
});

// The one-loan rule the forms used before savings could be shared, kept to compare against.
interface LoanDepositDeadlineInput {
  overview: Pick<LoanOverview, 'holdingsByWallet' | 'returnedSavings' | 'obligations'
    | 'outstandingPrincipal' | 'monthlyTarget' | 'freshContributions'>;
  today: string;
  startDate: string;
  walletId: string;
  /** Cash this saving takes from its own wallet; 0 when another wallet pays. */
  ownCashUsed: number;
  /** When editing, the saved version to leave out. */
  replacesDepositId?: string;
}
/** Date of the first yearly bill that needs this saving, or null when all are covered. */
function loanDepositDeadline(input: LoanDepositDeadlineInput): string | null {
  const { overview, today, startDate, walletId, replacesDepositId } = input;
  const holdings = overview.holdingsByWallet.flatMap(wallet =>
    wallet.holdings
      .filter(h => h.depositId !== replacesDepositId && (h.availableNow || h.availableOn))
      .map(({ amount, availableOn }) => ({ amount, availableOn })),
  );

  let debit = input.ownCashUsed;
  for (const saving of overview.returnedSavings ?? []) {
    const used = saving.walletId === walletId ? Math.min(debit, saving.amount) : 0;
    debit -= used;
    const amount = saving.amount - used;
    if (amount > 0) holdings.push({ amount, availableOn: saving.returnedOn });
  }

  return planReadiness({
    today, startDate, holdings,
    monthlyTarget: overview.monthlyTarget ?? 0,
    outstandingPrincipal: overview.outstandingPrincipal,
    freshContributions: overview.freshContributions,
    obligations: overview.obligations.map(due => ({
      id: due.id,
      date: due.date,
      kind: due.type,
      principalRemaining: Math.max(0, due.principal - due.paidPrincipal),
      interestRemaining: Math.max(0, due.interest - due.paidInterest),
    })),
  }).latestMaturity;
}

describe('seeded agreement with loanDepositDeadline (100 cases)', () => {
  it('late agrees with endDate > loanDepositDeadline for one loan in 100 seeded cases', () => {
    const rng = mulberry32(0x10a2dead);

    for (let c = 0; c < 100; c++) {
      const billCount = randInt(rng, 0, 4);
      const bills: PlanBill[] = [];
      for (let b = 0; b < billCount; b++) {
        bills.push(bill(`b${b}`, randomDate(rng, 2026, 2029), randInt(rng, 10, 120) * M));
      }

      const existingCount = randInt(rng, 0, 3);
      const savings: PlanSaving[] = [];
      for (let s = 0; s < existingCount; s++) {
        savings.push(
          saving(`d${s}`, randInt(rng, 10, 150) * M, randomDate(rng, 2026, 2029), autoLinks('L'), {
            walletId: rng() < 0.5 ? 'v' : 'w',
            createdAt: `2026-12-${String(randInt(rng, 1, 28)).padStart(2, '0')}T00:00:00Z`,
          }),
        );
      }

      const retCount = randInt(rng, 0, 3);
      const returned: PlanReturned[] = [];
      for (let r = 0; r < retCount; r++) {
        returned.push({
          depositId: `r${r}`,
          loanId: 'L',
          walletId: rng() < 0.5 ? 'v' : 'w',
          amount: randInt(rng, 5, 100) * M,
          returnedOn: `2026-12-${String(randInt(rng, 1, 28)).padStart(2, '0')}`,
        });
      }

      const walletId = rng() < 0.5 ? 'v' : 'w';
      const ownCashUsed = rng() < 0.3 ? 0 : randInt(rng, 1, 150) * M;
      const replacesDepositId =
        existingCount > 0 && rng() < 0.35 ? savings[randInt(rng, 0, existingCount - 1)]!.id : undefined;
      const endDate = randomDate(rng, 2026, 2029);
      const draftAmount = Math.max(ownCashUsed, randInt(rng, 10, 200) * M);

      const plan: LoanSavingsPlan = {
        today: TODAY,
        loans: [loan('L', 500 * M, bills)],
        savings,
        returned,
      };
      const draft: SavingDraft = {
        amount: draftAmount,
        endDate,
        walletId,
        links: autoLinks('L'),
        ownCashUsed,
        ...(replacesDepositId ? { replacesDepositId } : {}),
      };

      const holdingsByWallet = ['v', 'w'].map((wid) => ({
        walletId: wid,
        walletName: wid,
        holdings: savings
          .filter((s) => s.walletId === wid)
          .map((s) => ({
            kind: 'deposit' as const,
            depositId: s.id,
            amount: s.amount,
            maturityDate: s.endDate,
            availableNow: false,
            availableOn: s.endDate,
          })),
      }));

      const deadlineInput: LoanDepositDeadlineInput = {
        today: TODAY,
        startDate: TODAY,
        walletId,
        ownCashUsed,
        ...(replacesDepositId ? { replacesDepositId } : {}),
        overview: {
          outstandingPrincipal: 500 * M,
          monthlyTarget: null,
          freshContributions: 0,
          holdingsByWallet,
          returnedSavings: returned.map((r) => ({
            depositId: r.depositId,
            walletId: r.walletId,
            walletName: r.walletId,
            amount: r.amount,
            returnedOn: r.returnedOn,
          })),
          obligations: bills.map((b) => ({
            id: b.id,
            date: b.date,
            type: 'annual' as const,
            principal: b.amount,
            interest: 0,
            paidPrincipal: 0,
            paidInterest: 0,
          })),
        },
      };

      const deadline = loanDepositDeadline(deadlineInput);
      const preview = previewSaving(plan, draft);
      const expectedLate = deadline !== null && endDate > deadline;

      expect(preview.late.length > 0).toBe(expectedLate);
      if (expectedLate) {
        expect(preview.late).toEqual([{ loanId: 'L', date: deadline }]);
      }
    }
  });
});
