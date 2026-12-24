import { describe, it, expect } from 'vitest';
import { allocTargetKey } from '@cc/core-allocation';
import { parseAllocTargetKey, type PersonalEntryType } from '@cc/core';
import { heldByKindAndWallet, type HeldEntry, type HeldInput } from '../src/allocationHeld';

let nextId = 1;

function entry(
  walletId: string,
  type: PersonalEntryType,
  amount: number,
  date: string,
  overrides?: Partial<HeldEntry>,
): HeldEntry {
  return {
    id: `aht${nextId++}`,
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

function input(overrides?: Partial<HeldInput>): HeldInput {
  return {
    wallets: [],
    holdings: [],
    targets: [],
    entries: [],
    entryVnd: new Map(),
    earmarks: [],
    ...overrides,
  };
}

const SAVING = 'category:sav';
const E1 = 'asset:e1';

describe('alloc target keys (spec §11c, B1/B5)', () => {
  it('round-trips category / asset / wallet', () => {
    expect(allocTargetKey({ type: 'category', id: 'sav' })).toBe(SAVING);
    expect(parseAllocTargetKey('asset:e1')).toEqual({ type: 'asset', id: 'e1' });
    expect(parseAllocTargetKey('wallet:u:w1')).toEqual({ type: 'wallet', id: 'u:w1' });
    expect(parseAllocTargetKey('kind:x')).toBeNull();
    expect(parseAllocTargetKey('category:')).toBeNull();
  });
});

describe('heldByKindAndWallet with category / asset / wallet lines (B2, B3)', () => {
  it('category: expenses in it add, income subtracts, per wallet', () => {
    const a = entry('a', 'expense', 3_000_000, '2026-11-01', { categoryId: 'sav' });
    const b = entry('a', 'income', 1_000_000, '2026-11-02', { categoryId: 'sav' });
    const c = entry('b', 'expense', 2_000_000, '2026-11-03', { categoryId: 'sav' });
    const other = entry('a', 'expense', 9_000_000, '2026-11-03', { categoryId: 'food' });
    const res = heldByKindAndWallet(
      input({
        wallets: [
          { id: 'a', kind: 'everyday', cashVnd: 10_000_000, archived: false },
          { id: 'b', kind: 'everyday', cashVnd: 10_000_000, archived: false },
        ],
        targets: [{ type: 'category', id: 'sav', walletIds: ['a', 'b'] }],
        entries: [a, b, c, other],
        entryVnd: new Map([
          [a.id, 3_000_000],
          [b.id, 1_000_000],
          [c.id, 2_000_000],
          [other.id, 9_000_000],
        ]),
      }),
    );
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: SAVING, walletId: 'a', vnd: 2_000_000, pending: 0 },
        { kindId: SAVING, walletId: 'b', vnd: 2_000_000, pending: 0 },
      ]),
    );
    expect(res.rows).toHaveLength(2);
    expect(res.kindWallets).toEqual([{ kindId: SAVING, walletIds: ['a', 'b'] }]);
  });

  it('asset: holding cost per wallet; split = wallets holding it', () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [
          { id: 'ssi', kind: 'investment', cashVnd: 1_000_000, archived: false },
          { id: 'vcbf', kind: 'investment', cashVnd: 0, archived: false },
        ],
        holdings: [
          { walletId: 'ssi', assetId: 'e1', costVnd: 5_000_000 },
          { walletId: 'vcbf', assetId: 'e1', costVnd: 2_000_000 },
          { walletId: 'ssi', assetId: 'fpt', costVnd: 3_000_000 },
        ],
        targets: [{ type: 'asset', id: 'e1' }],
      }),
    );
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: E1, walletId: 'ssi', vnd: 5_000_000, pending: 0 },
        { kindId: E1, walletId: 'vcbf', vnd: 2_000_000, pending: 0 },
        { kindId: null, walletId: 'ssi', vnd: 1_000_000, pending: 0 },
      ]),
    );
    expect(res.rows).toHaveLength(3);
    expect(res.kindWallets).toEqual([{ kindId: E1, walletIds: ['ssi', 'vcbf'] }]);
  });

  it('wallet: its whole VND value (cash + holdings at cost)', () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'ssi', kind: 'investment', cashVnd: 1_000_000, archived: false }],
        holdings: [{ walletId: 'ssi', assetId: 'fpt', costVnd: 3_000_000 }],
        targets: [{ type: 'wallet', id: 'ssi' }],
      }),
    );
    expect(res.rows).toEqual([{ kindId: 'wallet:ssi', walletId: 'ssi', vnd: 4_000_000, pending: 0 }]);
    expect(res.kindWallets).toEqual([{ kindId: 'wallet:ssi', walletIds: ['ssi'] }]);
  });

  it('archived and unrated wallets are left out of rows and splits', () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [
          { id: 'old', kind: 'everyday', cashVnd: 5_000_000, archived: true },
          { id: 'bn', kind: 'investment', cashVnd: null, archived: false },
        ],
        holdings: [{ walletId: 'bn', assetId: 'btc', costVnd: null }],
        targets: [
          { type: 'wallet', id: 'old' },
          { type: 'asset', id: 'btc' },
          { type: 'category', id: 'sav', walletIds: ['old', 'bn'] },
        ],
      }),
    );
    expect(res.rows).toEqual([]);
    expect(res.unratedWalletIds).toEqual(['bn']);
    expect(res.kindWallets).toEqual([
      { kindId: 'wallet:old', walletIds: [] },
      { kindId: 'asset:btc', walletIds: ['bn'] },
      { kindId: SAVING, walletIds: ['bn'] },
    ]);
  });

  it('earmark for an asset line is pending cash; a buy of that asset uses it up', () => {
    const tin = entry('ssi', 'transfer_in', 4_000_000, '2026-11-01', { transferId: 't1' });
    const buy = entry('ssi', 'buy', 1_000_000, '2026-11-02', { assetId: 'e1' });
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'ssi', kind: 'investment', cashVnd: 3_000_000, archived: false }],
        holdings: [{ walletId: 'ssi', assetId: 'e1', costVnd: 1_000_000 }],
        targets: [{ type: 'asset', id: 'e1' }],
        entries: [tin, buy],
        entryVnd: new Map([
          [tin.id, 4_000_000],
          [buy.id, 1_000_000],
        ]),
        earmarks: [{ transactionId: tin.id, parts: [{ kindId: E1, vnd: 4_000_000 }] }],
      }),
    );
    expect(res.rows).toEqual([{ kindId: E1, walletId: 'ssi', vnd: 4_000_000, pending: 3_000_000 }]);
  });

  it('earmark for a wallet line is pending inside its whole value, not added on top', () => {
    const tin = entry('sav', 'transfer_in', 2_000_000, '2026-11-01', { transferId: 't2' });
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'sav', kind: 'everyday', cashVnd: 5_000_000, archived: false }],
        targets: [{ type: 'wallet', id: 'sav' }],
        entries: [tin],
        entryVnd: new Map([[tin.id, 2_000_000]]),
        earmarks: [{ transactionId: tin.id, parts: [{ kindId: 'wallet:sav', vnd: 2_000_000 }] }],
      }),
    );
    expect(res.rows).toEqual([{ kindId: 'wallet:sav', walletId: 'sav', vnd: 5_000_000, pending: 2_000_000 }]);
  });
});
