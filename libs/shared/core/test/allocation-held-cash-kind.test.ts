import { describe, it, expect } from 'vitest';
import {
  heldByKindAndWallet,
  soleCashKind,
  type HeldInput,
  type KindCategory,
} from '../src/allocationHeld';

// A wallet's free cash counts toward kind X when X is the only Đầu tư sub-category turned on
// in it and it holds no asset of another kind (spec §4, savings wallets).

const on = (walletId: string) => ({ walletId, visible: true });
const off = (walletId: string) => ({ walletId, visible: false });

function kinds(): KindCategory[] {
  return [
    { id: 'u:invest-saving', name: 'Tiết kiệm', walletOverrides: [on('wSav')] },
    { id: 'u:invest-etf', name: 'ETF', walletOverrides: [on('wSsi'), off('wSav')] },
    { id: 'u:invest-stock', name: 'Cổ phiếu', walletOverrides: [on('wSsi')] },
  ];
}

function input(overrides?: Partial<HeldInput>): HeldInput {
  return {
    wallets: [],
    holdings: [],
    entries: [],
    entryVnd: new Map(),
    earmarks: [],
    kindCategories: kinds(),
    ...overrides,
  };
}

describe('soleCashKind', () => {
  it('returns the only sub-category turned on in the wallet', () => {
    expect(soleCashKind('wSav', kinds(), [])).toBe('u:invest-saving');
  });

  it('returns null when several sub-categories are turned on', () => {
    expect(soleCashKind('wSsi', kinds(), [])).toBeNull();
  });

  it('returns null when none is turned on (default visibility and explicit off are ignored)', () => {
    expect(soleCashKind('wOther', kinds(), [])).toBeNull();
  });

  it('returns null when the wallet holds an asset of another kind', () => {
    expect(
      soleCashKind('wSav', kinds(), [{ walletId: 'wSav', kindId: 'u:invest-etf' }]),
    ).toBeNull();
    // Assets of the same kind, or with no matching kind, do not block it.
    expect(
      soleCashKind('wSav', kinds(), [
        { walletId: 'wSav', kindId: 'u:invest-saving' },
        { walletId: 'wSav', kindId: null },
        { walletId: 'wSsi', kindId: 'u:invest-etf' },
      ]),
    ).toBe('u:invest-saving');
  });
});

describe('heldByKindAndWallet free cash', () => {
  it("counts an everyday savings wallet's whole balance toward its only kind", () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'wSav', kind: 'everyday', cashVnd: 120_000_000, archived: false }],
      }),
    );
    expect(res.rows).toEqual([
      { kindId: 'u:invest-saving', walletId: 'wSav', vnd: 120_000_000, pending: 0 },
    ]);
  });

  it('keeps cash of a wallet with several kinds on as waiting to invest', () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'wSsi', kind: 'investment', cashVnd: 5_000_000, archived: false }],
      }),
    );
    expect(res.rows).toEqual([{ kindId: null, walletId: 'wSsi', vnd: 5_000_000, pending: 0 }]);
  });

  it('leaves an everyday wallet with no kind turned on out of the rows', () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'wOther', kind: 'everyday', cashVnd: 9_000_000, archived: false }],
      }),
    );
    expect(res.rows).toEqual([]);
  });

  it('keeps cash as waiting when the wallet holds an asset of another kind', () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'wSav', kind: 'investment', cashVnd: 3_000_000, archived: false }],
        holdings: [{ walletId: 'wSav', assetId: 'fund1', costVnd: 7_000_000 }],
        assetGroup: new Map([['fund1', 'ETF']]),
      }),
    );
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'u:invest-etf', walletId: 'wSav', vnd: 7_000_000, pending: 0 },
        { kindId: null, walletId: 'wSav', vnd: 3_000_000, pending: 0 },
      ]),
    );
    expect(res.rows).toHaveLength(2);
  });

  it('counts only the cash left after earmarks', () => {
    const res = heldByKindAndWallet(
      input({
        wallets: [{ id: 'wSav', kind: 'everyday', cashVnd: 10_000_000, archived: false }],
        entries: [
          {
            id: 't1',
            walletId: 'wSav',
            type: 'income',
            amount: 4_000_000,
            date: '2026-11-01',
            time: null,
            createdAt: '2026-11-01T00:00:00Z',
            transferId: null,
            excludeFromReports: false,
          },
        ],
        entryVnd: new Map([['t1', 4_000_000]]),
        earmarks: [{ transactionId: 't1', parts: [{ kindId: 'u:invest-etf', vnd: 4_000_000 }] }],
      }),
    );
    expect(res.rows).toEqual(
      expect.arrayContaining([
        { kindId: 'u:invest-etf', walletId: 'wSav', vnd: 4_000_000, pending: 4_000_000 },
        { kindId: 'u:invest-saving', walletId: 'wSav', vnd: 6_000_000, pending: 0 },
      ]),
    );
    expect(res.rows).toHaveLength(2);
  });
});
