import { describe, it, expect } from 'vitest';
import {
  heldByKindAndWallet,
  kindIdForGroup,
  walletsHoldingKind,
  type HeldEntry,
  type HeldInput,
  type KindCategory,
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
  return {
    id: `ahc${nextId++}`,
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

const etf: KindCategory = { id: 'u:invest-etf', name: 'ETF' };
const saving: KindCategory = { id: 'u:invest-saving', name: 'Tiết kiệm' };
const stock: KindCategory = { id: 'u:invest-stock', name: 'Cổ phiếu' };
const kindCategories = [etf, saving, stock];

function input(overrides?: Partial<HeldInput>): HeldInput {
  return {
    wallets: [],
    holdings: [],
    entries: [],
    entryVnd: new Map(),
    earmarks: [],
    kindCategories,
    ...overrides,
  };
}

describe('kindIdForGroup', () => {
  it('matches case- and diacritic-insensitively', () => {
    expect(kindIdForGroup('etf', kindCategories)).toBe(etf.id);
    expect(kindIdForGroup('  co phieu ', kindCategories)).toBe(stock.id);
    expect(kindIdForGroup('TIET KIEM', kindCategories)).toBe(saving.id);
    expect(kindIdForGroup('Vàng', kindCategories)).toBeNull();
    expect(kindIdForGroup(null, kindCategories)).toBeNull();
  });
});

describe('heldByKindAndWallet with Đầu tư sub-categories', () => {
  it('asset Nhóm "etf" counts to child "ETF"', () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'ssi', kind: 'investment', cashVnd: 0, archived: false }],
        holdings: [
          { walletId: 'ssi', assetId: 'e1', costVnd: 5_000_000 },
          { walletId: 'ssi', assetId: 'fpt', costVnd: 3_000_000 },
        ],
        assetGroup: new Map([
          ['e1', 'etf'],
          ['fpt', 'Co phieu'],
        ]),
      }),
    );
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: etf.id, walletId: 'ssi', vnd: 5_000_000, pending: 0 },
        { kindId: stock.id, walletId: 'ssi', vnd: 3_000_000, pending: 0 },
      ]),
    );
    expect(res.rows).toHaveLength(2);
  });

  it('asset whose Nhóm matches no child counts as no kind', () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'ssi', kind: 'investment', cashVnd: 0, archived: false }],
        holdings: [{ walletId: 'ssi', assetId: 'x', costVnd: 1_000_000 }],
        assetGroup: new Map([['x', 'Bất động sản']]),
      }),
    );
    expect(res.rows).toEqual([{ kindId: null, walletId: 'ssi', vnd: 1_000_000, pending: 0 }]);
  });

  it('expense in Tiết kiệm from wallet A counts for Tiết kiệm/A', () => {
    const e1 = entry('a', 'expense', 2_000_000, '2026-11-10', { categoryId: saving.id });
    const e2 = entry('a', 'expense', 1_000_000, '2026-11-12', { categoryId: saving.id });
    const other = entry('a', 'expense', 500_000, '2026-11-12', { categoryId: 'u:food' });
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'a', kind: 'everyday', cashVnd: 7_000_000, archived: false }],
        entries: [e1, e2, other],
        entryVnd: new Map([
          [e1.id, 2_000_000],
          [e2.id, 1_000_000],
          [other.id, 500_000],
        ]),
      }),
    );
    expect(res.rows).toEqual([{ kindId: saving.id, walletId: 'a', vnd: 3_000_000, pending: 0 }]);
  });

  it('income in Tiết kiệm subtracts, never below 0', () => {
    const put = entry('a', 'expense', 3_000_000, '2026-11-10', { categoryId: saving.id });
    const out = entry('a', 'income', 1_200_000, '2026-11-20', { categoryId: saving.id });
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'a', kind: 'everyday', cashVnd: 7_000_000, archived: false }],
        entries: [put, out],
        entryVnd: new Map([
          [put.id, 3_000_000],
          [out.id, 1_200_000],
        ]),
      }),
    );
    expect(res.rows).toEqual([{ kindId: saving.id, walletId: 'a', vnd: 1_800_000, pending: 0 }]);

    const bigOut = entry('a', 'income', 9_000_000, '2026-11-21', { categoryId: saving.id });
    const res2 = heldByKindAndWallet(
      input({
        wallets: [{ id: 'a', kind: 'everyday', cashVnd: 7_000_000, archived: false }],
        entries: [put, bigOut],
        entryVnd: new Map([
          [put.id, 3_000_000],
          [bigOut.id, 9_000_000],
        ]),
      }),
    );
    expect(res2.rows).toEqual([]);
  });

  it('money in an unrated wallet (no VND value) is skipped', () => {
    const e1 = entry('usd', 'expense', 100, '2026-11-10', { categoryId: saving.id });
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'usd', kind: 'everyday', cashVnd: null, archived: false }],
        entries: [e1],
        entryVnd: new Map([[e1.id, null]]),
      }),
    );
    expect(res.rows).toEqual([]);
    expect(res.unratedWalletIds).toEqual(['usd']);
  });

  it('wallets holding a kind = explicit visible overrides plus wallets holding a matching asset', () => {
    const res = heldByKindAndWallet(
      input({
        kindCategories: [
          { ...etf, walletOverrides: [{ walletId: 'a', visible: true }, { walletId: 'b', visible: false }] },
          { ...saving, walletOverrides: [{ walletId: 'old', visible: true }] },
          stock,
        ],
        wallets: [
          { id: 'a', kind: 'everyday', cashVnd: 0, archived: false },
          { id: 'b', kind: 'investment', cashVnd: 0, archived: false },
          { id: 'c', kind: 'investment', cashVnd: 0, archived: false },
          { id: 'old', kind: 'everyday', cashVnd: 0, archived: true },
        ],
        holdings: [{ walletId: 'c', assetId: 'fpt', costVnd: 1_000_000 }],
        assetGroup: new Map([['fpt', 'cổ phiếu']]),
      }),
    );
    // Default visibility is ignored: no override and no holding → no wallet.
    expect(res.kindWallets).toEqual([
      { kindId: etf.id, walletIds: ['a'] },
      { kindId: saving.id, walletIds: [] },
      { kindId: stock.id, walletIds: ['c'] },
    ]);
  });
});

describe('walletsHoldingKind', () => {
  it('turned-on wallets first, then holding wallets, no duplicates; hidden overrides never list', () => {
    expect(
      walletsHoldingKind(
        'k1',
        [
          { walletId: 'b', visible: false },
          { walletId: 'a', visible: true },
        ],
        [
          { walletId: 'c', kindId: 'k1' },
          { walletId: 'a', kindId: 'k1' },
          { walletId: 'd', kindId: 'k2' },
          { walletId: 'e', kindId: null },
        ],
      ),
    ).toEqual(['a', 'c']);
    expect(walletsHoldingKind('k1', undefined, [])).toEqual([]);
  });
});
