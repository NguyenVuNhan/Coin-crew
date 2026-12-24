import { describe, it, expect } from 'vitest';
import {
  linkedLegVisible,
  listFromCopy,
  type CategoryView,
  type CopyLookups,
  type SyncEntryRow,
  type WalletDetailView,
} from '../src/index';

function makeWallet(overrides: Partial<WalletDetailView> = {}): WalletDetailView {
  return {
    id: 'bank',
    name: 'Techcombank',
    currency: 'VND',
    balance: 42_500_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 42_500_000,
    startDate: '2026-12-01',
    startCostVnd: null,
    vndValue: 42_500_000,
    icon: null,
    sortOrder: 0,
    archived: false,
    entryCount: 0,
    ...overrides,
  };
}

function makeEntryRow(overrides: Partial<SyncEntryRow> = {}): SyncEntryRow {
  return {
    id: 'e-1',
    walletId: 'bank',
    type: 'expense',
    amount: 50_000,
    categoryId: 'cat-1',
    assetId: null,
    quantity: null,
    transferId: null,
    counterpartWalletId: null,
    date: '2026-12-10',
    time: '09:00',
    note: null,
    tagIds: [],
    excludeFromReports: false,
    createdAt: '2026-12-10T09:00:00.000Z',
    syncVersion: 1,
    ...overrides,
  };
}

const lookups: CopyLookups = {
  wallets: [
    makeWallet({ id: 'bank', name: 'Techcombank', kind: 'everyday', isDefault: true }),
    makeWallet({ id: 'gold', name: 'Vàng', kind: 'investment', isDefault: false, balance: 0, startAmount: 0 }),
    makeWallet({ id: 'tk', name: 'Tiết kiệm', kind: 'saving', isDefault: false, balance: 0, startAmount: 0 }),
  ],
  categories: [
    {
      id: 'cat-1',
      parentId: null,
      type: 'expense',
      name: 'Ăn uống',
      icon: 'utensils',
      hidden: false,
      sortOrder: 0,
    } satisfies CategoryView,
  ],
  tags: [],
};

const TODAY = '2026-12-20';

describe('linkedLegVisible', () => {
  it('shows legs only in their own wallet list and never in the parent wallet', () => {
    expect(linkedLegVisible({ walletId: 'bank', parentWalletId: 'gold' }, undefined)).toBe(false);
    expect(linkedLegVisible({ walletId: 'bank', parentWalletId: 'gold' }, 'bank')).toBe(true);
    expect(linkedLegVisible({ walletId: 'gold', parentWalletId: 'gold' }, 'gold')).toBe(false);
    expect(linkedLegVisible({ walletId: 'bank', parentWalletId: 'gold' }, 'tk')).toBe(false);
  });
});

describe('listFromCopy with linked movements', () => {
  const directBuyRows: SyncEntryRow[] = [
    makeEntryRow({
      id: 'buy-1',
      walletId: 'gold',
      type: 'buy',
      amount: 15_000_000,
      categoryId: null,
      assetId: 'asset-gold',
      quantity: 100,
      excludeFromReports: false,
      createdAt: '2026-12-10T10:00:00.000Z',
      syncVersion: 1,
    }),
    makeEntryRow({
      id: 'leg-out-1',
      walletId: 'bank',
      type: 'transfer_out',
      amount: 15_000_000,
      categoryId: null,
      transferId: 'tr-1',
      counterpartWalletId: 'gold',
      parentId: 'buy-1',
      excludeFromReports: true,
      createdAt: '2026-12-10T10:00:00.000Z',
      syncVersion: 1,
    }),
    makeEntryRow({
      id: 'leg-in-1',
      walletId: 'gold',
      type: 'transfer_in',
      amount: 15_000_000,
      categoryId: null,
      transferId: 'tr-1',
      counterpartWalletId: 'bank',
      parentId: 'buy-1',
      excludeFromReports: true,
      createdAt: '2026-12-10T10:00:00.000Z',
      syncVersion: 1,
    }),
  ];

  it('handles direct buy rows across all four list views', () => {
    const allRows = listFromCopy({ entries: directBuyRows, ledger: [] }, { month: '2026-12' }, lookups, TODAY);
    expect(allRows).toHaveLength(1);
    expect(allRows[0]).toMatchObject({
      kind: 'entry',
      entry: { id: 'buy-1', type: 'buy', walletId: 'gold', cashWalletId: 'bank' },
    });
    expect(allRows[0]!.kind).toBe('entry');
    if (allRows[0]!.kind === 'entry') {
      expect('linkedEntry' in allRows[0]!.entry).toBe(false);
    }

    const bankRows = listFromCopy(
      { entries: directBuyRows, ledger: [] },
      { month: '2026-12', walletId: 'bank' },
      lookups,
      TODAY,
    );
    expect(bankRows).toHaveLength(1);
    expect(bankRows[0]).toMatchObject({
      kind: 'entry',
      entry: {
        id: 'leg-out-1',
        type: 'transfer_out',
        walletId: 'bank',
        linkedEntry: { id: 'buy-1', walletId: 'gold', type: 'buy', assetId: 'asset-gold' },
      },
    });
    expect(bankRows[0]!.kind).toBe('entry');
    if (bankRows[0]!.kind === 'entry') {
      expect('cashWalletId' in bankRows[0]!.entry).toBe(false);
    }

    const goldRows = listFromCopy(
      { entries: directBuyRows, ledger: [] },
      { month: '2026-12', walletId: 'gold' },
      lookups,
      TODAY,
    );
    expect(goldRows).toHaveLength(1);
    expect(goldRows[0]).toMatchObject({
      kind: 'entry',
      entry: { id: 'buy-1', type: 'buy', walletId: 'gold', cashWalletId: 'bank' },
    });

    const transferRows = listFromCopy(
      { entries: directBuyRows, ledger: [] },
      { month: '2026-12', type: 'transfer' },
      lookups,
      TODAY,
    );
    expect(transferRows).toEqual([]);
  });

  it('handles direct sale rows', () => {
    const directSaleRows: SyncEntryRow[] = [
      makeEntryRow({
        id: 'sell-1',
        walletId: 'gold',
        type: 'sell',
        amount: 16_000_000,
        categoryId: null,
        assetId: 'asset-gold',
        quantity: 100,
        excludeFromReports: false,
        createdAt: '2026-12-11T10:00:00.000Z',
        syncVersion: 2,
      }),
      makeEntryRow({
        id: 'sale-out-1',
        walletId: 'gold',
        type: 'transfer_out',
        amount: 16_000_000,
        categoryId: null,
        transferId: 'tr-2',
        counterpartWalletId: 'bank',
        parentId: 'sell-1',
        excludeFromReports: true,
        createdAt: '2026-12-11T10:00:00.001Z',
        syncVersion: 2,
      }),
      makeEntryRow({
        id: 'sale-in-1',
        walletId: 'bank',
        type: 'transfer_in',
        amount: 16_000_000,
        categoryId: null,
        transferId: 'tr-2',
        counterpartWalletId: 'gold',
        parentId: 'sell-1',
        excludeFromReports: true,
        createdAt: '2026-12-11T10:00:00.001Z',
        syncVersion: 2,
      }),
    ];

    const allRows = listFromCopy({ entries: directSaleRows, ledger: [] }, { month: '2026-12' }, lookups, TODAY);
    expect(allRows).toHaveLength(1);
    expect(allRows[0]).toMatchObject({
      kind: 'entry',
      entry: { id: 'sell-1', type: 'sell', walletId: 'gold', cashWalletId: 'bank' },
    });

    const bankRows = listFromCopy(
      { entries: directSaleRows, ledger: [] },
      { month: '2026-12', walletId: 'bank' },
      lookups,
      TODAY,
    );
    expect(bankRows).toHaveLength(1);
    expect(bankRows[0]).toMatchObject({
      kind: 'entry',
      entry: {
        id: 'sale-in-1',
        type: 'transfer_in',
        walletId: 'bank',
        linkedEntry: { id: 'sell-1', walletId: 'gold', type: 'sell', assetId: 'asset-gold' },
      },
    });
  });

  it('handles deposit parents stored as type expense', () => {
    const depositRows: SyncEntryRow[] = [
      makeEntryRow({
        id: 'dep-1',
        walletId: 'tk',
        type: 'expense',
        amount: 20_000_000,
        categoryId: 'cat-1',
        assetId: null,
        quantity: null,
        excludeFromReports: true,
        createdAt: '2026-12-12T10:00:00.000Z',
        syncVersion: 3,
      }),
      makeEntryRow({
        id: 'dep-out-1',
        walletId: 'bank',
        type: 'transfer_out',
        amount: 20_000_000,
        categoryId: null,
        transferId: 'tr-3',
        counterpartWalletId: 'tk',
        parentId: 'dep-1',
        excludeFromReports: true,
        createdAt: '2026-12-12T10:00:00.000Z',
        syncVersion: 3,
      }),
      makeEntryRow({
        id: 'dep-in-1',
        walletId: 'tk',
        type: 'transfer_in',
        amount: 20_000_000,
        categoryId: null,
        transferId: 'tr-3',
        counterpartWalletId: 'bank',
        parentId: 'dep-1',
        excludeFromReports: true,
        createdAt: '2026-12-12T10:00:00.000Z',
        syncVersion: 3,
      }),
    ];

    const allRows = listFromCopy({ entries: depositRows, ledger: [] }, { month: '2026-12' }, lookups, TODAY);
    expect(allRows).toHaveLength(1);
    expect(allRows[0]).toMatchObject({
      kind: 'entry',
      entry: { id: 'dep-1', type: 'expense', walletId: 'tk', cashWalletId: 'bank' },
    });

    const bankRows = listFromCopy(
      { entries: depositRows, ledger: [] },
      { month: '2026-12', walletId: 'bank' },
      lookups,
      TODAY,
    );
    expect(bankRows).toHaveLength(1);
    expect(bankRows[0]).toMatchObject({
      kind: 'entry',
      entry: {
        id: 'dep-out-1',
        type: 'transfer_out',
        walletId: 'bank',
        linkedEntry: { id: 'dep-1', walletId: 'tk', type: 'deposit', assetId: null },
      },
    });
  });

  it('shows a leg whose parent is missing as an ordinary transfer', () => {
    const orphanLeg = makeEntryRow({
      id: 'orphan-1',
      walletId: 'bank',
      type: 'transfer_out',
      amount: 5_000_000,
      categoryId: null,
      transferId: 'tr-orphan',
      counterpartWalletId: 'gold',
      parentId: 'missing-parent',
      excludeFromReports: true,
    });

    const allRows = listFromCopy({ entries: [orphanLeg], ledger: [] }, { month: '2026-12' }, lookups, TODAY);
    expect(allRows).toHaveLength(1);
    expect(allRows[0]!.kind).toBe('entry');
    if (allRows[0]!.kind === 'entry') {
      expect(allRows[0]!.entry.id).toBe('orphan-1');
      expect('linkedEntry' in allRows[0]!.entry).toBe(false);
      expect('cashWalletId' in allRows[0]!.entry).toBe(false);
    }
  });

  it('leaves ordinary rows without a parent unchanged with neither new field', () => {
    const ordinary = makeEntryRow({ id: 'ord-1', walletId: 'bank', type: 'expense', amount: 80_000 });
    const rows = listFromCopy({ entries: [ordinary], ledger: [] }, { month: '2026-12' }, lookups, TODAY);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe('entry');
    if (rows[0]!.kind === 'entry') {
      expect('linkedEntry' in rows[0]!.entry).toBe(false);
      expect('cashWalletId' in rows[0]!.entry).toBe(false);
    }
  });
});
