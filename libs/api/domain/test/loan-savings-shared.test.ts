import { describe, expect, it } from 'vitest';
import { addDaysUtc } from '@cc/core';
import type { PlanBill } from '@cc/core-loans';
import {
  groupSavings,
  loanSavings,
  RETURNED_DAYS,
  type GroupInput,
  type GroupSaving,
  type LinkedSaving,
  type LoanSavingsInput,
  type ReturnedSaving,
} from '../src';

const M = 1_000_000;

type GroupLoan = GroupInput['loans'][number];

function loan(
  id: string,
  outstandingPrincipal: number,
  bills: PlanBill[] = [],
  payments: readonly { walletId: string; date: string; amount: number }[] = [],
  name = id,
): GroupLoan {
  return { id, name, outstandingPrincipal, bills, payments };
}

function bill(id: string, date: string, amount: number): PlanBill {
  return { id, date, amount };
}

function d1Loans(
  hPayments: readonly { walletId: string; date: string; amount: number }[] = [],
  cPayments: readonly { walletId: string; date: string; amount: number }[] = [],
): GroupLoan[] {
  return [
    loan('H', 500 * M, [bill('h1', '2027-07-15', 60 * M)], hPayments, 'House'),
    loan('C', 300 * M, [bill('c1', '2027-09-01', 85 * M)], cPayments, 'Car'),
  ];
}

function d1ClosedSaving(
  overrides: Partial<GroupSaving> = {},
): GroupSaving {
  return {
    id: 'd1',
    walletId: 'w1',
    amount: 100 * M,
    startDate: '2026-12-28',
    endDate: '2027-06-28',
    createdAt: '2026-12-28T00:00:00Z',
    paidFromOther: false,
    links: [
      { loanId: 'H', typedAmount: null, finalAmount: 60 * M },
      { loanId: 'C', typedAmount: null, finalAmount: 40 * M },
    ],
    returned: { date: '2027-06-27', interest: 2_600_000 },
    ...overrides,
  };
}

function returnedTotalFor(result: ReturnType<typeof groupSavings>, loanId: string): number {
  let sum = 0;
  for (const r of result.plan.returned) {
    if (r.loanId === loanId) sum += r.amount;
  }
  return sum;
}

// Exact copy of the original single-loan loanSavings function for 300-case comparison.
type OldSavingsEvent = { date: string; id: string; walletId: string; amount: number } & (
  | { kind: 'return' | 'payment' }
  | { kind: 'opening'; paidFromOther: boolean }
);

const oldOrder = { return: 0, payment: 1, opening: 2 };

function oldLoanSavings(input: LoanSavingsInput): { newThisMonth: number; returned: ReturnedSaving[] } {
  const { today, savings, payments, balances } = input;
  const events: OldSavingsEvent[] = payments.map(payment => ({ ...payment, kind: 'payment', id: '' }));
  for (const { id, walletId, amount, startDate, paidFromOther, returned } of savings) {
    events.push({ kind: 'opening', id, walletId, amount, date: startDate, paidFromOther });
    if (returned) events.push({ kind: 'return', id, walletId, ...returned });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || oldOrder[a.kind] - oldOrder[b.kind]
    || a.id.localeCompare(b.id));

  const lots: ReturnedSaving[] = [];
  const byWallet = new Map<string, ReturnedSaving[]>();
  const fresh = new Map<string, number>();
  for (const event of events) {
    const { date, id, walletId, amount } = event;
    if (date > today) break;
    const queue = byWallet.get(walletId) ?? [];
    if (event.kind === 'return') {
      const lot = { depositId: id, walletId, amount, returnedOn: date };
      lots.push(lot);
      queue.push(lot);
      byWallet.set(walletId, queue);
      continue;
    }

    let remaining = amount;
    if (event.kind === 'payment' || (event.kind === 'opening' && !event.paidFromOther)) {
      const cutoff = addDaysUtc(date, -RETURNED_DAYS);
      for (const lot of [...queue]) {
        if (remaining <= 0) break;
        // Closed on the day it opened: its own money cannot have paid for it.
        if (lot.depositId === id) continue;
        if (lot.returnedOn >= cutoff) {
          const used = Math.min(remaining, lot.amount);
          remaining -= used;
          lot.amount -= used;
          if (lot.amount > 0) break;
        }
        queue.splice(queue.indexOf(lot), 1);
      }
    }
    if (event.kind === 'opening' && date.startsWith(today.slice(0, 7))) fresh.set(id, remaining);
  }

  // Unused returns cancel only their own new contribution, before balance caps.
  let newThisMonth = 0;
  for (const amount of fresh.values()) newThisMonth += amount;
  const returned: ReturnedSaving[] = [];
  const available = new Map(balances);
  const cutoff = addDaysUtc(today, -RETURNED_DAYS);
  for (const lot of lots.sort((a, b) => b.returnedOn.localeCompare(a.returnedOn))) {
    newThisMonth -= Math.min(lot.amount, fresh.get(lot.depositId) ?? 0);
    if (lot.returnedOn < cutoff) continue;
    const balance = available.get(lot.walletId) ?? 0;
    const amount = Math.min(balance, lot.amount);
    if (amount <= 0) continue;
    returned.push({ ...lot, amount });
    available.set(lot.walletId, balance - amount);
  }
  return { newThisMonth: Math.max(0, newThisMonth), returned };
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

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[randInt(rng, 0, items.length - 1)]!;
}

describe('worked examples R1-R6 and O4', () => {
  it('R1: splits returned principal and interest by final shares', () => {
    const res = groupSavings({
      loans: d1Loans(),
      savings: [d1ClosedSaving()],
      balances: new Map([['w1', 102_600_000]]),
      today: '2027-06-28',
    });

    expect(res.plan.returned).toEqual([
      { depositId: 'd1', loanId: 'H', walletId: 'w1', amount: 61_560_000, returnedOn: '2027-06-27' },
      { depositId: 'd1', loanId: 'C', walletId: 'w1', amount: 41_040_000, returnedOn: '2027-06-27' },
    ]);
    expect(res.newThisMonth).toEqual(new Map([['H', 0], ['C', 0]]));
  });

  it('R2: paying H bill of 60M uses only H returned money and leaves C untouched', () => {
    const res = groupSavings({
      loans: d1Loans([{ walletId: 'w1', date: '2027-07-15', amount: 60 * M }]),
      savings: [d1ClosedSaving()],
      balances: new Map([['w1', 42_600_000]]),
      today: '2027-07-15',
    });

    expect(res.plan.returned).toEqual([
      { depositId: 'd1', loanId: 'H', walletId: 'w1', amount: 1_560_000, returnedOn: '2027-06-27' },
      { depositId: 'd1', loanId: 'C', walletId: 'w1', amount: 41_040_000, returnedOn: '2027-06-27' },
    ]);
  });

  it('R3: spending 50M on something else caps wallet balance with earliest unpaid bill first', () => {
    const res = groupSavings({
      loans: d1Loans(),
      savings: [d1ClosedSaving()],
      balances: new Map([['w1', 52_600_000]]),
      today: '2027-06-28',
    });

    expect(res.plan.returned).toEqual([
      { depositId: 'd1', loanId: 'H', walletId: 'w1', amount: 52_600_000, returnedOn: '2027-06-27' },
    ]);
    expect(returnedTotalFor(res, 'H')).toBe(52_600_000);
    expect(returnedTotalFor(res, 'C')).toBe(0);
  });

  it('R4: saving again with 7.4M top-up splits shares and newThisMonth exactly and clears returned money', () => {
    const s2: GroupSaving = {
      id: 's2',
      walletId: 'w1',
      amount: 110 * M,
      startDate: '2027-07-01',
      endDate: '2027-07-14',
      createdAt: '2027-07-01T00:00:00Z',
      paidFromOther: false,
      links: [
        { loanId: 'H', typedAmount: null, finalAmount: null },
        { loanId: 'C', typedAmount: null, finalAmount: null },
      ],
      returned: null,
    };

    const res = groupSavings({
      loans: d1Loans(),
      savings: [d1ClosedSaving(), s2],
      balances: new Map([['w1', 0]]),
      today: '2027-07-01',
    });

    expect(res.plan.returned).toEqual([]);
    expect(res.divided.get('s2')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 60_000_000, billDate: '2027-07-15' },
        { loanId: 'C', amount: 50_000_000, billDate: '2027-09-01' },
      ],
    });
    expect(res.newThisMonth).toEqual(
      new Map([
        ['H', 4_036_363],
        ['C', 3_363_637],
      ]),
    );
  });

  it('R5: settling C after money returned leaves H part unchanged at 61,560,000', () => {
    const res = groupSavings({
      loans: [loan('H', 500 * M, [bill('h1', '2027-07-15', 60 * M)], [], 'House')],
      savings: [d1ClosedSaving()],
      balances: new Map([['w1', 102_600_000]]),
      today: '2027-06-28',
    });

    expect(res.plan.returned).toEqual([
      { depositId: 'd1', loanId: 'H', walletId: 'w1', amount: 61_560_000, returnedOn: '2027-06-27' },
    ]);
    expect(res.newThisMonth).toEqual(new Map([['H', 0]]));
  });

  it('R6: a new D1 saving opened this month with new money splits newThisMonth 60M / 40M', () => {
    const d1Active: GroupSaving = {
      id: 'd1',
      walletId: 'w1',
      amount: 100 * M,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      createdAt: '2026-12-28T00:00:00Z',
      paidFromOther: false,
      links: [
        { loanId: 'H', typedAmount: null, finalAmount: null },
        { loanId: 'C', typedAmount: null, finalAmount: null },
      ],
      returned: null,
    };

    const res = groupSavings({
      loans: d1Loans(),
      savings: [d1Active],
      balances: new Map([['w1', 0]]),
      today: '2026-12-28',
    });

    expect(res.divided.get('d1')).toEqual({
      incomplete: false,
      shares: [
        { loanId: 'H', amount: 60_000_000, billDate: '2027-07-15' },
        { loanId: 'C', amount: 40_000_000, billDate: '2027-09-01' },
      ],
    });
    expect(res.newThisMonth).toEqual(
      new Map([
        ['H', 60_000_000],
        ['C', 40_000_000],
      ]),
    );
  });

  it('O4: an ended shared saving without finalAmount counts in full for the first loan and 0 for others', () => {
    const legacyEnded = d1ClosedSaving({
      links: [
        { loanId: 'H', typedAmount: null, finalAmount: null },
        { loanId: 'C', typedAmount: null, finalAmount: null },
      ],
    });

    const res = groupSavings({
      loans: d1Loans(),
      savings: [legacyEnded],
      balances: new Map([['w1', 102_600_000]]),
      today: '2027-06-28',
    });

    expect(res.plan.returned).toEqual([
      { depositId: 'd1', loanId: 'H', walletId: 'w1', amount: 102_600_000, returnedOn: '2027-06-27' },
    ]);
    expect(returnedTotalFor(res, 'H')).toBe(102_600_000);
    expect(returnedTotalFor(res, 'C')).toBe(0);
  });
});

describe('shared savings group rules and edge cases', () => {
  it('a payment of H never lowers C returned money even when H pays more than its own share', () => {
    const res = groupSavings({
      loans: d1Loans([{ walletId: 'w1', date: '2027-07-10', amount: 80 * M }]),
      savings: [d1ClosedSaving()],
      balances: new Map([['w1', 50 * M]]),
      today: '2027-07-15',
    });

    expect(res.plan.returned).toEqual([
      { depositId: 'd1', loanId: 'C', walletId: 'w1', amount: 41_040_000, returnedOn: '2027-06-27' },
    ]);
    expect(returnedTotalFor(res, 'H')).toBe(0);
    expect(returnedTotalFor(res, 'C')).toBe(41_040_000);
  });

  it('an unclaimed typed part is ready for nobody and counts in newThisMonth for nobody', () => {
    const endedIncomplete: GroupSaving = {
      id: 'd9',
      walletId: 'w1',
      amount: 100 * M,
      startDate: '2027-06-05',
      endDate: '2027-06-28',
      createdAt: '2027-06-05T00:00:00Z',
      paidFromOther: false,
      links: [
        { loanId: 'H', typedAmount: 50 * M, finalAmount: 50 * M },
        { loanId: 'C', typedAmount: 20 * M, finalAmount: 20 * M },
      ],
      returned: { date: '2027-06-27', interest: 10 * M },
    };

    const resEnded = groupSavings({
      loans: d1Loans(),
      savings: [endedIncomplete],
      balances: new Map([['w1', 110 * M]]),
      today: '2027-06-28',
    });

    expect(resEnded.plan.returned).toEqual([
      { depositId: 'd9', loanId: 'H', walletId: 'w1', amount: 55 * M, returnedOn: '2027-06-27' },
      { depositId: 'd9', loanId: 'C', walletId: 'w1', amount: 22 * M, returnedOn: '2027-06-27' },
    ]);
    expect(returnedTotalFor(resEnded, 'H') + returnedTotalFor(resEnded, 'C')).toBe(77 * M);
    expect(resEnded.newThisMonth).toEqual(new Map([['H', 0], ['C', 0]]));

    // Same incomplete typed saving while active and opened this month: 30M unclaimed counts for nobody.
    const activeIncomplete: GroupSaving = {
      ...endedIncomplete,
      id: 'd9-active',
      links: [
        { loanId: 'H', typedAmount: 50 * M, finalAmount: null },
        { loanId: 'C', typedAmount: 20 * M, finalAmount: null },
      ],
      returned: null,
    };

    const resActive = groupSavings({
      loans: d1Loans(),
      savings: [activeIncomplete],
      balances: new Map([['w1', 0]]),
      today: '2027-06-28',
    });
    expect(resActive.newThisMonth).toEqual(new Map([['H', 50 * M], ['C', 20 * M]]));
  });

  it('handles a saving opened and closed on the same day, with and without saving again', () => {
    const sameDayClosed: GroupSaving = {
      id: 'z-closed',
      walletId: 'w1',
      amount: 100 * M,
      startDate: '2026-12-15',
      endDate: '2027-06-28',
      createdAt: '2026-12-15T00:00:00Z',
      paidFromOther: false,
      links: [
        { loanId: 'H', typedAmount: null, finalAmount: 60 * M },
        { loanId: 'C', typedAmount: null, finalAmount: 40 * M },
      ],
      returned: { date: '2026-12-15', interest: 0 },
    };

    const onlyClosed = groupSavings({
      loans: d1Loans(),
      savings: [sameDayClosed],
      balances: new Map([['w1', 100 * M]]),
      today: '2026-12-20',
    });
    expect(onlyClosed.plan.returned).toEqual([
      { depositId: 'z-closed', loanId: 'H', walletId: 'w1', amount: 60 * M, returnedOn: '2026-12-15' },
      { depositId: 'z-closed', loanId: 'C', walletId: 'w1', amount: 40 * M, returnedOn: '2026-12-15' },
    ]);
    expect(onlyClosed.newThisMonth).toEqual(new Map([['H', 0], ['C', 0]]));

    // Closed and saved again on the same day: counts once regardless of id ordering.
    for (const [closedId, reopenId] of [
      ['a-closed', 'b-reopen'],
      ['z-closed', 'a-reopen'],
    ] as const) {
      const reopened: GroupSaving = {
        id: reopenId,
        walletId: 'w1',
        amount: 100 * M,
        startDate: '2026-12-15',
        endDate: '2027-06-28',
        createdAt: '2026-12-15T01:00:00Z',
        paidFromOther: false,
        links: [
          { loanId: 'H', typedAmount: null, finalAmount: null },
          { loanId: 'C', typedAmount: null, finalAmount: null },
        ],
        returned: null,
      };
      const res = groupSavings({
        loans: d1Loans(),
        savings: [{ ...sameDayClosed, id: closedId }, reopened],
        balances: new Map([['w1', 0]]),
        today: '2026-12-20',
      });
      expect(res.plan.returned).toEqual([]);
      expect(res.newThisMonth).toEqual(new Map([['H', 60 * M], ['C', 40 * M]]));
    }
  });

  it('caps two savings returned on one day to one wallet using one shared balance and earliest bill first', () => {
    const s1: GroupSaving = {
      id: 's1',
      walletId: 'w1',
      amount: 50 * M,
      startDate: '2026-12-01',
      endDate: '2027-06-27',
      createdAt: '2026-12-01T00:00:00Z',
      paidFromOther: false,
      links: [
        { loanId: 'C', typedAmount: null, finalAmount: 30 * M },
        { loanId: 'H', typedAmount: null, finalAmount: 20 * M },
      ],
      returned: { date: '2027-06-27', interest: 0 },
    };
    const s2: GroupSaving = {
      id: 's2',
      walletId: 'w1',
      amount: 60 * M,
      startDate: '2026-12-05',
      endDate: '2027-06-27',
      createdAt: '2026-12-05T00:00:00Z',
      paidFromOther: false,
      links: [
        { loanId: 'C', typedAmount: null, finalAmount: 25 * M },
        { loanId: 'H', typedAmount: null, finalAmount: 35 * M },
      ],
      returned: { date: '2027-06-27', interest: 0 },
    };

    // H's bill (07-15) is earlier than C's (09-01), so both H lots (20M + 35M = 55M) come before C's lots.
    // Remaining 15M goes to s1's C lot (depositId 's1' < 's2').
    const res = groupSavings({
      loans: d1Loans(),
      savings: [s2, s1],
      balances: new Map([['w1', 70 * M]]),
      today: '2027-06-28',
    });

    expect(res.plan.returned).toEqual([
      { depositId: 's1', loanId: 'H', walletId: 'w1', amount: 20 * M, returnedOn: '2027-06-27' },
      { depositId: 's2', loanId: 'H', walletId: 'w1', amount: 35 * M, returnedOn: '2027-06-27' },
      { depositId: 's1', loanId: 'C', walletId: 'w1', amount: 15 * M, returnedOn: '2027-06-27' },
    ]);
    expect(returnedTotalFor(res, 'H') + returnedTotalFor(res, 'C')).toBe(70 * M);
  });

  it('ignores loans outside the group across active savings, ended savings, and wallet balance', () => {
    // 100 split 1/1/1 of 3 -> [33, 33, 34]. Even when X and Y are outside the group, H keeps its exact 34.
    const endedSharedWithOutside: GroupSaving = {
      id: 's-ended',
      walletId: 'w1',
      amount: 3,
      startDate: '2026-12-01',
      endDate: '2027-06-27',
      createdAt: '2026-12-01T00:00:00Z',
      paidFromOther: false,
      links: [
        { loanId: 'OUT1', typedAmount: null, finalAmount: 1 },
        { loanId: 'OUT2', typedAmount: null, finalAmount: 1 },
        { loanId: 'H', typedAmount: null, finalAmount: 1 },
      ],
      returned: { date: '2027-06-27', interest: 97 },
    };
    const onlyOutsideEnded: GroupSaving = {
      id: 's-out-ended',
      walletId: 'w1',
      amount: 50 * M,
      startDate: '2026-12-01',
      endDate: '2027-06-27',
      createdAt: '2026-12-01T00:00:00Z',
      paidFromOther: false,
      links: [{ loanId: 'OUT1', typedAmount: null, finalAmount: null }],
      returned: { date: '2027-06-27', interest: 0 },
    };
    const onlyOutsideActive: GroupSaving = {
      id: 's-out-active',
      walletId: 'w1',
      amount: 34,
      startDate: '2027-06-28',
      endDate: '2027-08-01',
      createdAt: '2027-06-28T00:00:00Z',
      paidFromOther: false,
      links: [{ loanId: 'OUT1', typedAmount: null, finalAmount: null }],
      returned: null,
    };
    const activeSharedWithOutside: GroupSaving = {
      id: 's-active',
      walletId: 'w2',
      amount: 100 * M,
      startDate: '2027-06-28',
      endDate: '2027-07-01',
      createdAt: '2027-06-28T00:00:00Z',
      paidFromOther: true,
      links: [
        { loanId: 'H', typedAmount: 50 * M, finalAmount: null },
        { loanId: 'OUT1', typedAmount: 50 * M, finalAmount: null },
      ],
      returned: null,
    };

    const res = groupSavings({
      loans: [loan('H', 500 * M, [bill('h1', '2027-07-15', 60 * M)], [], 'House')],
      savings: [endedSharedWithOutside, onlyOutsideEnded, onlyOutsideActive, activeSharedWithOutside],
      balances: new Map([['w1', 34], ['w2', 0]]),
      today: '2027-06-28',
    });

    // onlyOutsideEnded does not consume wallet balance; onlyOutsideActive does not spend H's returned money.
    expect(res.plan.returned).toEqual([
      { depositId: 's-ended', loanId: 'H', walletId: 'w1', amount: 34, returnedOn: '2027-06-27' },
    ]);
    // onlyOutsideActive is omitted from plan.savings and divided; activeSharedWithOutside gives H full 100M.
    expect(res.plan.savings.map((s) => s.id)).toEqual(['s-active']);
    expect(res.divided.get('s-out-active')).toBeUndefined();
    expect(res.divided.get('s-active')).toEqual({
      incomplete: false,
      shares: [{ loanId: 'H', amount: 100 * M, billDate: '2027-07-15' }],
    });
    expect(res.newThisMonth).toEqual(new Map([['H', 100 * M]]));
  });

  it('uses each loan own returned money first when opening a typed saving, then ticked order', () => {
    const ret: GroupSaving = d1ClosedSaving({
      returned: { date: '2027-06-27', interest: 0 }, // H 60M, C 40M
    });
    const typedReopen: GroupSaving = {
      id: 's-typed',
      walletId: 'w1',
      amount: 70 * M,
      startDate: '2027-07-01',
      endDate: '2027-07-14',
      createdAt: '2027-07-01T00:00:00Z',
      paidFromOther: false,
      links: [
        { loanId: 'H', typedAmount: 20 * M, finalAmount: null },
        { loanId: 'C', typedAmount: 50 * M, finalAmount: null },
      ],
      returned: null,
    };

    // Pass 1 takes 20M from H (40M left) and 40M from C (0 left); pass 2 takes remaining 10M from H (30M left).
    const res = groupSavings({
      loans: d1Loans(),
      savings: [ret, typedReopen],
      balances: new Map([['w1', 100 * M]]),
      today: '2027-07-01',
    });

    expect(res.plan.returned).toEqual([
      { depositId: 'd1', loanId: 'H', walletId: 'w1', amount: 30 * M, returnedOn: '2027-06-27' },
    ]);
    expect(res.newThisMonth).toEqual(new Map([['H', 0], ['C', 0]]));
  });

  it('is pure (never mutates input) and rejects unsafe or fractional integers', () => {
    const input: GroupInput = {
      loans: d1Loans([{ walletId: 'w1', date: '2027-07-15', amount: 60 * M }]),
      savings: [d1ClosedSaving()],
      balances: new Map([['w1', 42_600_000]]),
      today: '2027-07-15',
    };
    const snapshotLoans = structuredClone(input.loans);
    const snapshotSavings = structuredClone(input.savings);
    const snapshotBalances = new Map(input.balances);

    const res = groupSavings(input);
    expect(input.loans).toEqual(snapshotLoans);
    expect(input.savings).toEqual(snapshotSavings);
    expect(input.balances).toEqual(snapshotBalances);
    expect(res.plan.loans[0]).not.toHaveProperty('payments');

    expect(() =>
      groupSavings({
        ...input,
        savings: [d1ClosedSaving({ amount: 10.5 })],
      }),
    ).toThrow(RangeError);

    expect(() =>
      groupSavings({
        ...input,
        savings: [
          d1ClosedSaving({
            amount: Number.MAX_SAFE_INTEGER,
            returned: { date: '2027-06-27', interest: 1 },
          }),
        ],
      }),
    ).toThrow(RangeError);
  });
});

describe('seeded comparison test: loanSavings vs oldLoanSavings (300 cases)', () => {
  it('matches the original single-loan function across 300 seeded random cases', () => {
    const rng = mulberry32(20261228);
    const baseDate = '2026-12-20';
    const wallets = ['w1', 'w2', 'w3'];

    for (let trial = 0; trial < 300; trial++) {
      const today = addDaysUtc(baseDate, randInt(rng, -15, 25));
      const walletCount = randInt(rng, 1, 3);
      const activeWallets = wallets.slice(0, walletCount);

      const balances = new Map<string, number>();
      for (const w of activeWallets) {
        if (rng() < 0.85) {
          balances.set(w, randInt(rng, 0, 250) * M);
        }
      }

      const savingCount = randInt(rng, 0, 8);
      const savings: LinkedSaving[] = [];
      for (let i = 0; i < savingCount; i++) {
        const startOffset = randInt(rng, -70, 5);
        const startDate = addDaysUtc(today, startOffset);
        const amount = randInt(rng, 0, 120) * M;
        const paidFromOther = rng() < 0.3;
        const isReturned = rng() < 0.6;
        let returned: { amount: number; date: string } | null = null;
        if (isReturned) {
          // Include same-day open/close, 31-day boundary, older than 31 days, and future returns.
          const mode = randInt(rng, 0, 4);
          let returnDate: string;
          if (mode === 0) returnDate = startDate;
          else if (mode === 1) returnDate = addDaysUtc(today, -RETURNED_DAYS);
          else if (mode === 2) returnDate = addDaysUtc(today, -RETURNED_DAYS - 1);
          else returnDate = addDaysUtc(startDate, randInt(rng, 0, 60));
          const interest = randInt(rng, 0, 10) * M;
          returned = { date: returnDate, amount: amount + interest };
        }
        savings.push({
          id: `s${randInt(rng, 0, 9)}_${trial}_${i}`,
          walletId: pick(rng, activeWallets),
          amount,
          startDate,
          paidFromOther,
          returned,
        });
      }

      const paymentCount = randInt(rng, 0, 6);
      const payments: { walletId: string; date: string; amount: number }[] = [];
      for (let i = 0; i < paymentCount; i++) {
        payments.push({
          walletId: pick(rng, activeWallets),
          date: addDaysUtc(today, randInt(rng, -50, 5)),
          amount: randInt(rng, 0, 100) * M,
        });
      }

      const input: LoanSavingsInput = { savings, payments, balances, today };
      const actual = loanSavings(input);
      const expected = oldLoanSavings(input);
      expect(actual).toEqual(expected);
    }
  });
});

describe('seeded property test: group ready money bounds (200 cases, 2-4 loans)', () => {
  it('never lets ready money across all loans exceed what came back or what each wallet holds', () => {
    const rng = mulberry32(20270628);
    const wallets = ['w1', 'w2', 'w3'];
    const baseToday = '2027-06-28';

    for (let trial = 0; trial < 200; trial++) {
      const today = addDaysUtc(baseToday, randInt(rng, -20, 20));
      const loanCount = randInt(rng, 2, 4);
      const loanIds = Array.from({ length: loanCount }, (_, i) => `L${i}`);
      const walletCount = randInt(rng, 1, 3);
      const activeWallets = wallets.slice(0, walletCount);

      const balances = new Map<string, number>();
      for (const w of activeWallets) {
        if (rng() < 0.9) balances.set(w, randInt(rng, 0, 200) * M);
      }

      const loans: GroupLoan[] = loanIds.map((id) => {
        const principal = rng() < 0.15 ? 0 : randInt(rng, 50, 500) * M;
        const billCount = randInt(rng, 0, 3);
        const bills: PlanBill[] = Array.from({ length: billCount }, (_, b) => ({
          id: `${id}_b${b}`,
          date: addDaysUtc(today, randInt(rng, -30, 400)),
          amount: randInt(rng, 10, 90) * M,
        }));
        const paymentCount = randInt(rng, 0, 4);
        const payments = Array.from({ length: paymentCount }, () => ({
          walletId: pick(rng, activeWallets),
          date: addDaysUtc(today, randInt(rng, -45, 5)),
          amount: randInt(rng, 1, 80) * M,
        }));
        return { id, name: id, outstandingPrincipal: principal, bills, payments };
      });

      const savingCount = randInt(rng, 1, 8);
      const savings: GroupSaving[] = [];
      for (let i = 0; i < savingCount; i++) {
        const amount = randInt(rng, 1, 120) * M;
        const startDate = addDaysUtc(today, randInt(rng, -60, 5));
        const endDate = addDaysUtc(startDate, randInt(rng, 1, 180));
        const isReturned = rng() < 0.6;
        const returnedDate = isReturned
          ? rng() < 0.15
            ? startDate
            : addDaysUtc(today, randInt(rng, -45, 5))
          : null;
        const interest = isReturned ? randInt(rng, 0, 12) * M : 0;

        // Pick 1..loanCount distinct loans, occasionally adding an outside-group loan.
        const pool = rng() < 0.2 ? [...loanIds, 'OUTSIDE'] : [...loanIds];
        const k = randInt(rng, 1, pool.length);
        const chosen: string[] = [];
        const usedPool = [...pool];
        for (let j = 0; j < k; j++) {
          const idx = randInt(rng, 0, usedPool.length - 1);
          chosen.push(usedPool.splice(idx, 1)[0]!);
        }

        const style = randInt(rng, 0, 3);
        let links: GroupSaving['links'];
        if (isReturned) {
          if (style === 0) {
            // O4 or single-loan without finalAmount
            links = chosen.map((loanId) => ({ loanId, typedAmount: null, finalAmount: null }));
          } else {
            // Split amount across chosen loans (sometimes leaving an unclaimed part)
            let rem = style === 1 ? Math.floor((amount * randInt(rng, 50, 95)) / 100) : amount;
            links = chosen.map((loanId, idx) => {
              const part =
                idx === chosen.length - 1 && style !== 1
                  ? rem
                  : randInt(rng, 0, rem);
              rem -= part;
              return { loanId, typedAmount: null, finalAmount: part };
            });
          }
        } else if (chosen.length >= 2 && style === 1) {
          // Typed active saving (complete or incomplete)
          let rem = amount;
          links = chosen.map((loanId) => {
            const part = randInt(rng, 0, rem);
            rem -= part;
            return { loanId, typedAmount: part, finalAmount: null };
          });
        } else {
          links = chosen.map((loanId) => ({ loanId, typedAmount: null, finalAmount: null }));
        }

        savings.push({
          id: `g${trial}_${i}`,
          walletId: pick(rng, activeWallets),
          amount,
          startDate,
          endDate,
          createdAt: `${startDate}T00:00:00Z`,
          paidFromOther: rng() < 0.25,
          links,
          returned: returnedDate ? { date: returnedDate, interest } : null,
        });
      }

      const result = groupSavings({ loans, savings, balances, today });
      const groupSet = new Set(loanIds);
      const cutoff = addDaysUtc(today, -RETURNED_DAYS);

      let totalReady = 0n;
      const readyByWallet = new Map<string, bigint>();
      const readyByDeposit = new Map<string, bigint>();
      for (const r of result.plan.returned) {
        expect(groupSet.has(r.loanId)).toBe(true);
        expect(Number.isSafeInteger(r.amount) && r.amount > 0).toBe(true);
        expect(r.returnedOn >= cutoff && r.returnedOn <= today).toBe(true);
        const amt = BigInt(r.amount);
        totalReady += amt;
        readyByWallet.set(r.walletId, (readyByWallet.get(r.walletId) ?? 0n) + amt);
        readyByDeposit.set(r.depositId, (readyByDeposit.get(r.depositId) ?? 0n) + amt);
      }

      // 1. Ready money never exceeds what came back (per saving and overall).
      let totalCameBack = 0n;
      for (const s of savings) {
        const cameBack =
          s.returned !== null && s.returned.date <= today
            ? BigInt(s.amount) + BigInt(s.returned.interest)
            : 0n;
        totalCameBack += cameBack;
        expect(readyByDeposit.get(s.id) ?? 0n).toBeLessThanOrEqual(cameBack);
      }
      expect(totalReady).toBeLessThanOrEqual(totalCameBack);

      // 2. Ready money never exceeds what each wallet holds (and total wallet holdings).
      let totalHeld = 0n;
      for (const w of activeWallets) {
        const held = BigInt(Math.max(0, balances.get(w) ?? 0));
        totalHeld += held;
        expect(readyByWallet.get(w) ?? 0n).toBeLessThanOrEqual(held);
      }
      expect(totalReady).toBeLessThanOrEqual(totalHeld);

      // 3. newThisMonth contains only group loans with non-negative safe integers.
      expect(result.newThisMonth.size).toBe(loanIds.length);
      for (const id of loanIds) {
        const val = result.newThisMonth.get(id);
        expect(val !== undefined && Number.isSafeInteger(val) && val >= 0).toBe(true);
      }
    }
  });
});
