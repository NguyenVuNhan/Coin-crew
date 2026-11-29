import { describe, it, expect } from 'vitest';
import {
  heldByKindAndWallet,
  yearlyFundNeed,
  nextDueDate,
  type HeldInput,
} from '../src/allocationHeld';
import type { CalcEntry, PersonalEntryType } from '../src/wallets';

let nextId = 1;

function entry(
  walletId: string,
  type: PersonalEntryType,
  amount: number,
  date: string,
  overrides?: Partial<CalcEntry>,
): CalcEntry {
  const id = `ah${nextId++}`;
  return {
    id,
    walletId,
    type,
    amount,
    date,
    time: null,
    createdAt: `${date}T00:00:00Z`,
    transferId: null,
    excludeFromReports: false,
    ...overrides,
  };
}

function emptyInput(overrides?: Partial<HeldInput>): HeldInput {
  return {
    wallets: [],
    holdings: [],
    assetKind: new Map(),
    entries: [],
    entryVnd: new Map(),
    earmarks: [],
    ...overrides,
  };
}

describe('heldByKindAndWallet', () => {
  it("holdings go to their asset's kind", () => {
    const res = heldByKindAndWallet(
      emptyInput({
        wallets: [
          { id: 'ssi', kind: 'investment', kindId: null, cashVnd: 1_000_000, archived: false },
        ],
        holdings: [
          { walletId: 'ssi', assetId: 'fpt', costVnd: 15_000_000 },
          { walletId: 'ssi', assetId: 'e1vfvn30', costVnd: 5_000_000 },
        ],
        assetKind: new Map([
          ['fpt', 'stock'],
          ['e1vfvn30', 'etf'],
        ]),
      }),
    );

    expect(res.unratedWalletIds).toEqual([]);
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'stock', walletId: 'ssi', vnd: 15_000_000, pending: 0 },
        { kindId: 'etf', walletId: 'ssi', vnd: 5_000_000, pending: 0 },
        { kindId: null, walletId: 'ssi', vnd: 1_000_000, pending: 0 },
      ]),
    );
    expect(res.rows).toHaveLength(3);
  });

  it('everyday wallet without kind is absent', () => {
    const res = heldByKindAndWallet(
      emptyInput({
        wallets: [
          { id: 'salary', kind: 'everyday', kindId: null, cashVnd: 20_000_000, archived: false },
          { id: 'sav', kind: 'everyday', kindId: 'saving', cashVnd: 30_000_000, archived: false },
        ],
      }),
    );

    expect(res.unratedWalletIds).toEqual([]);
    expect(res.rows).toEqual([
      { kindId: 'saving', walletId: 'sav', vnd: 30_000_000, pending: 0 },
    ]);
  });

  it('negative cash counts 0', () => {
    const res = heldByKindAndWallet(
      emptyInput({
        wallets: [
          { id: 'sav', kind: 'everyday', kindId: 'saving', cashVnd: -500_000, archived: false },
          { id: 'ssi', kind: 'investment', kindId: null, cashVnd: -200_000, archived: false },
        ],
        holdings: [{ walletId: 'ssi', assetId: 'fpt', costVnd: 10_000_000 }],
        assetKind: new Map([['fpt', 'stock']]),
      }),
    );

    expect(res.rows).toEqual([
      { kindId: 'stock', walletId: 'ssi', vnd: 10_000_000, pending: 0 },
    ]);
  });

  it('earmark counted as pending in its kind', () => {
    const tIn = entry('ssi', 'transfer_in', 5_000_000, '2026-11-20', { transferId: 'tr1' });
    const res = heldByKindAndWallet(
      emptyInput({
        wallets: [
          { id: 'ssi', kind: 'investment', kindId: null, cashVnd: 6_000_000, archived: false },
        ],
        entries: [tIn],
        entryVnd: new Map([[tIn.id, 5_000_000]]),
        earmarks: [
          {
            transactionId: tIn.id,
            parts: [
              { kindId: 'stock', vnd: 3_000_000 },
              { kindId: 'etf', vnd: 2_000_000 },
            ],
          },
        ],
      }),
    );

    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'stock', walletId: 'ssi', vnd: 3_000_000, pending: 3_000_000 },
        { kindId: 'etf', walletId: 'ssi', vnd: 2_000_000, pending: 2_000_000 },
        { kindId: null, walletId: 'ssi', vnd: 1_000_000, pending: 0 },
      ]),
    );
    expect(res.rows).toHaveLength(3);
  });

  it('buy of kind X uses X earmark first', () => {
    const tIn = entry('ssi', 'transfer_in', 5_000_000, '2026-11-20', { transferId: 'tr1' });
    const buyStock = entry('ssi', 'buy', 2_000_000, '2026-11-22', {
      assetId: 'fpt',
      quantity: 20,
    });
    const res = heldByKindAndWallet(
      emptyInput({
        wallets: [
          { id: 'ssi', kind: 'investment', kindId: null, cashVnd: 3_000_000, archived: false },
        ],
        holdings: [{ walletId: 'ssi', assetId: 'fpt', costVnd: 2_000_000 }],
        assetKind: new Map([['fpt', 'stock']]),
        entries: [tIn, buyStock],
        entryVnd: new Map([
          [tIn.id, 5_000_000],
          [buyStock.id, 2_000_000],
        ]),
        earmarks: [
          {
            transactionId: tIn.id,
            parts: [
              { kindId: 'stock', vnd: 3_000_000 },
              { kindId: 'etf', vnd: 2_000_000 },
            ],
          },
        ],
      }),
    );

    // Stock: 2M holding + 1M remaining pending = 3M total, 1M pending
    // ETF: 2M pending untouched = 2M total, 2M pending
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'stock', walletId: 'ssi', vnd: 3_000_000, pending: 1_000_000 },
        { kindId: 'etf', walletId: 'ssi', vnd: 2_000_000, pending: 2_000_000 },
      ]),
    );
    expect(res.rows).toHaveLength(2);
  });

  it('transfer out carries earmarks proportionally (VND→USDT)', () => {
    const tInVnd = entry('vnd-hold', 'transfer_in', 5_000_000, '2026-11-20', {
      transferId: 'tr1',
    });
    const tOutVnd = entry('vnd-hold', 'transfer_out', 3_000_000, '2026-11-22', {
      transferId: 'tr2',
    });
    const tInUsdt = entry('binance', 'transfer_in', 11_500, '2026-11-22', {
      transferId: 'tr2',
    });

    const res = heldByKindAndWallet(
      emptyInput({
        wallets: [
          { id: 'vnd-hold', kind: 'everyday', kindId: null, cashVnd: 2_000_000, archived: false },
          { id: 'binance', kind: 'investment', kindId: null, cashVnd: 3_000_000, archived: false },
        ],
        entries: [tInVnd, tOutVnd, tInUsdt],
        entryVnd: new Map([
          [tInVnd.id, 5_000_000],
          [tOutVnd.id, 3_000_000],
          [tInUsdt.id, 3_000_000],
        ]),
        earmarks: [
          {
            transactionId: tInVnd.id,
            parts: [
              { kindId: 'crypto', vnd: 3_000_000 },
              { kindId: 'gold', vnd: 2_000_000 },
            ],
          },
        ],
      }),
    );

    // 3M / 5M = 60% carried to binance: crypto 1.8M, gold 1.2M
    // 40% stays in vnd-hold: crypto 1.2M, gold 0.8M
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'crypto', walletId: 'binance', vnd: 1_800_000, pending: 1_800_000 },
        { kindId: 'gold', walletId: 'binance', vnd: 1_200_000, pending: 1_200_000 },
        { kindId: 'crypto', walletId: 'vnd-hold', vnd: 1_200_000, pending: 1_200_000 },
        { kindId: 'gold', walletId: 'vnd-hold', vnd: 800_000, pending: 800_000 },
      ]),
    );
    expect(res.rows).toHaveLength(4);
  });

  it('earmarks capped by wallet cash, largest first', () => {
    const tIn = entry('ssi', 'transfer_in', 9_000_000, '2026-11-20', { transferId: 'tr1' });
    // An expense drained the wallet down to 5_000_000 (4M excess removed from largest earmark first)
    const res = heldByKindAndWallet(
      emptyInput({
        wallets: [
          { id: 'ssi', kind: 'investment', kindId: null, cashVnd: 5_000_000, archived: false },
        ],
        entries: [tIn],
        entryVnd: new Map([[tIn.id, 9_000_000]]),
        earmarks: [
          {
            transactionId: tIn.id,
            parts: [
              { kindId: 'stock', vnd: 6_000_000 },
              { kindId: 'etf', vnd: 3_000_000 },
            ],
          },
        ],
      }),
    );

    // Largest (stock 6M) shrinks by 4M → 2M; etf stays 3M; total 5M === cash
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'stock', walletId: 'ssi', vnd: 2_000_000, pending: 2_000_000 },
        { kindId: 'etf', walletId: 'ssi', vnd: 3_000_000, pending: 3_000_000 },
      ]),
    );
    expect(res.rows).toHaveLength(2);
  });

  it('unrated wallet listed in unratedWalletIds and excluded', () => {
    const res = heldByKindAndWallet(
      emptyInput({
        wallets: [
          { id: 'binance', kind: 'investment', kindId: null, cashVnd: null, archived: false },
          { id: 'sav', kind: 'everyday', kindId: 'saving', cashVnd: 10_000_000, archived: false },
          { id: 'old', kind: 'investment', kindId: null, cashVnd: null, archived: true },
        ],
        holdings: [{ walletId: 'binance', assetId: 'btc', costVnd: null }],
        assetKind: new Map([['btc', 'crypto']]),
      }),
    );

    expect(res.unratedWalletIds).toEqual(['binance']);
    expect(res.rows).toEqual([
      { kindId: 'saving', walletId: 'sav', vnd: 10_000_000, pending: 0 },
    ]);
  });
});

describe('yearlyFundNeed & nextDueDate', () => {
  it('target 480M saved 440M one payday left → 40M', () => {
    expect(
      yearlyFundNeed({
        target: 480_000_000,
        saved: 440_000_000,
        dueMmdd: '12-31',
        today: '2026-12-01',
        paydaysLeft: 1,
        step: 10_000,
      }),
    ).toBe(40_000_000);
  });

  it('already full → 0', () => {
    expect(
      yearlyFundNeed({
        target: 480_000_000,
        saved: 480_000_000,
        dueMmdd: '12-31',
        today: '2026-11-29',
        paydaysLeft: 2,
        step: 10_000,
      }),
    ).toBe(0);
    expect(
      yearlyFundNeed({
        target: 480_000_000,
        saved: 500_000_000,
        dueMmdd: '12-31',
        today: '2026-11-29',
        paydaysLeft: 2,
        step: 10_000,
      }),
    ).toBe(0);
  });

  it("day after due → next year's cycle, saved carries", () => {
    expect(nextDueDate('12-15', '2026-12-15')).toBe('2026-12-15');
    expect(nextDueDate('12-15', '2026-12-16')).toBe('2027-12-15');

    // Day after due date: 40M still in wallet carries forward into next year's 12 paydays
    expect(
      yearlyFundNeed({
        target: 480_000_000,
        saved: 40_000_000,
        dueMmdd: '12-15',
        today: '2026-12-16',
        paydaysLeft: 12,
        step: 10_000,
      }),
    ).toBe(36_670_000);
  });

  it('rounds up to step', () => {
    expect(
      yearlyFundNeed({
        target: 10_000_000,
        saved: 0,
        dueMmdd: '12-31',
        today: '2026-10-01',
        paydaysLeft: 3,
        step: 10_000,
      }),
    ).toBe(3_340_000);
  });
});
