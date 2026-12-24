import { describe, expect, it } from 'vitest';
import {
  heldByKindAndWallet,
  type HeldEntry,
  type HeldInput,
} from '../src/allocationHeld';
import type { PersonalEntryType } from '../src/wallets';

let nextId = 1;

function entry(
  walletId: string,
  type: PersonalEntryType,
  amount: number,
  date: string,
  overrides?: Partial<HeldEntry>,
): HeldEntry {
  const id = `ahl${nextId++}`;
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

function baseInput(overrides?: Partial<HeldInput>): HeldInput {
  return {
    wallets: [
      { id: 'bank', kind: 'everyday', cashVnd: 10_000_000, archived: false },
      { id: 'inv', kind: 'investment', cashVnd: 0, archived: false },
    ],
    holdings: [],
    targets: [
      { type: 'asset', id: 'gold' },
      { type: 'asset', id: 'fund' },
    ],
    entries: [],
    entryVnd: new Map(),
    earmarks: [],
    ...overrides,
  };
}

describe('heldByKindAndWallet with linked movements', () => {
  it('direct gold buy uses only the gold earmark and leaves fund earmark untouched', () => {
    const tIn = entry('bank', 'transfer_in', 20_000_000, '2026-11-20', { transferId: 'tr-pay' });
    const legOut = entry('bank', 'transfer_out', 10_000_000, '2026-11-22', {
      transferId: 'tr-buy',
      linkedAssetId: 'gold',
    });
    const legIn = entry('inv', 'transfer_in', 10_000_000, '2026-11-22', {
      transferId: 'tr-buy',
      linkedAssetId: 'gold',
    });
    const buyGold = entry('inv', 'buy', 10_000_000, '2026-11-22', {
      assetId: 'gold',
      quantity: 100,
    });

    const res = heldByKindAndWallet(
      baseInput({
        wallets: [
          { id: 'bank', kind: 'everyday', cashVnd: 10_000_000, archived: false },
          { id: 'inv', kind: 'investment', cashVnd: 0, archived: false },
        ],
        holdings: [{ walletId: 'inv', assetId: 'gold', costVnd: 10_000_000 }],
        entries: [tIn, legOut, legIn, buyGold],
        entryVnd: new Map([
          [tIn.id, 20_000_000],
          [legOut.id, 10_000_000],
          [legIn.id, 10_000_000],
          [buyGold.id, 10_000_000],
        ]),
        earmarks: [
          {
            transactionId: tIn.id,
            parts: [
              { kindId: 'asset:gold', vnd: 10_000_000 },
              { kindId: 'asset:fund', vnd: 10_000_000 },
            ],
          },
        ],
      }),
    );

    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'asset:fund', walletId: 'bank', vnd: 10_000_000, pending: 10_000_000 },
        { kindId: 'asset:gold', walletId: 'inv', vnd: 10_000_000, pending: 0 },
      ]),
    );
    expect(res.rows).toHaveLength(2);
  });

  it('direct gold buy larger than gold earmark still leaves fund earmark untouched when bank has cash', () => {
    const tIn = entry('bank', 'transfer_in', 20_000_000, '2026-11-20', { transferId: 'tr-pay' });
    const legOut = entry('bank', 'transfer_out', 12_000_000, '2026-11-22', {
      transferId: 'tr-buy',
      linkedAssetId: 'gold',
    });
    const legIn = entry('inv', 'transfer_in', 12_000_000, '2026-11-22', {
      transferId: 'tr-buy',
      linkedAssetId: 'gold',
    });
    const buyGold = entry('inv', 'buy', 12_000_000, '2026-11-22', {
      assetId: 'gold',
      quantity: 120,
    });

    const res = heldByKindAndWallet(
      baseInput({
        wallets: [
          { id: 'bank', kind: 'everyday', cashVnd: 13_000_000, archived: false },
          { id: 'inv', kind: 'investment', cashVnd: 0, archived: false },
        ],
        holdings: [{ walletId: 'inv', assetId: 'gold', costVnd: 12_000_000 }],
        entries: [tIn, legOut, legIn, buyGold],
        entryVnd: new Map([
          [tIn.id, 20_000_000],
          [legOut.id, 12_000_000],
          [legIn.id, 12_000_000],
          [buyGold.id, 12_000_000],
        ]),
        earmarks: [
          {
            transactionId: tIn.id,
            parts: [
              { kindId: 'asset:gold', vnd: 10_000_000 },
              { kindId: 'asset:fund', vnd: 10_000_000 },
            ],
          },
        ],
      }),
    );

    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'asset:fund', walletId: 'bank', vnd: 10_000_000, pending: 10_000_000 },
        { kindId: 'asset:gold', walletId: 'inv', vnd: 12_000_000, pending: 0 },
      ]),
    );
    expect(res.rows).toHaveLength(2);
  });

  it('leg of a deposit or sale (linkedAssetId: null) carries no earmarks', () => {
    const tIn = entry('bank', 'transfer_in', 20_000_000, '2026-11-20', { transferId: 'tr-pay' });
    const depOut = entry('bank', 'transfer_out', 10_000_000, '2026-11-22', {
      transferId: 'tr-dep',
      linkedAssetId: null,
    });
    const depIn = entry('sav', 'transfer_in', 10_000_000, '2026-11-22', {
      transferId: 'tr-dep',
      linkedAssetId: null,
    });

    const res = heldByKindAndWallet(
      baseInput({
        wallets: [
          { id: 'bank', kind: 'everyday', cashVnd: 20_000_000, archived: false },
          { id: 'sav', kind: 'saving', cashVnd: 0, archived: false },
        ],
        entries: [tIn, depOut, depIn],
        entryVnd: new Map([
          [tIn.id, 20_000_000],
          [depOut.id, 10_000_000],
          [depIn.id, 10_000_000],
        ]),
        earmarks: [
          {
            transactionId: tIn.id,
            parts: [
              { kindId: 'asset:gold', vnd: 10_000_000 },
              { kindId: 'asset:fund', vnd: 10_000_000 },
            ],
          },
        ],
      }),
    );

    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'asset:gold', walletId: 'bank', vnd: 10_000_000, pending: 10_000_000 },
        { kindId: 'asset:fund', walletId: 'bank', vnd: 10_000_000, pending: 10_000_000 },
      ]),
    );
    expect(res.rows).toHaveLength(2);
  });

  it('ordinary transfer still splits earmarks proportionally', () => {
    const tIn = entry('bank', 'transfer_in', 20_000_000, '2026-11-20', { transferId: 'tr-pay' });
    const tOut = entry('bank', 'transfer_out', 10_000_000, '2026-11-22', { transferId: 'tr-ord' });
    const tDest = entry('inv', 'transfer_in', 10_000_000, '2026-11-22', { transferId: 'tr-ord' });

    const res = heldByKindAndWallet(
      baseInput({
        wallets: [
          { id: 'bank', kind: 'everyday', cashVnd: 10_000_000, archived: false },
          { id: 'inv', kind: 'investment', cashVnd: 10_000_000, archived: false },
        ],
        entries: [tIn, tOut, tDest],
        entryVnd: new Map([
          [tIn.id, 20_000_000],
          [tOut.id, 10_000_000],
          [tDest.id, 10_000_000],
        ]),
        earmarks: [
          {
            transactionId: tIn.id,
            parts: [
              { kindId: 'asset:gold', vnd: 10_000_000 },
              { kindId: 'asset:fund', vnd: 10_000_000 },
            ],
          },
        ],
      }),
    );

    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'asset:gold', walletId: 'bank', vnd: 5_000_000, pending: 5_000_000 },
        { kindId: 'asset:fund', walletId: 'bank', vnd: 5_000_000, pending: 5_000_000 },
        { kindId: 'asset:gold', walletId: 'inv', vnd: 5_000_000, pending: 5_000_000 },
        { kindId: 'asset:fund', walletId: 'inv', vnd: 5_000_000, pending: 5_000_000 },
      ]),
    );
    expect(res.rows).toHaveLength(4);
  });
});
