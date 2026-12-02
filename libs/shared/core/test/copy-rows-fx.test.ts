import { describe, it, expect } from 'vitest';
import {
  listFromCopy,
  type CopyLookups,
  type EntryFx,
  type SyncEntryRow,
  type WalletDetailView,
} from '../src/index';

const wallet: WalletDetailView = {
  id: 'w1',
  name: 'Ví chính',
  currency: 'VND',
  balance: 1_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 1_000_000,
  startDate: '2026-11-01',
  startCostVnd: null,
  vndValue: 1_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 2,
};

function makeEntryRow(overrides: Partial<SyncEntryRow> = {}): SyncEntryRow {
  return {
    id: 'e1',
    walletId: 'w1',
    type: 'expense',
    amount: 50_000,
    categoryId: 'c1',
    assetId: null,
    quantity: null,
    transferId: null,
    counterpartWalletId: null,
    date: '2026-11-10',
    time: '12:00',
    note: 'Lunch',
    tagIds: [],
    excludeFromReports: false,
    createdAt: '2026-11-10T12:00:00.000Z',
    syncVersion: 1,
    ...overrides,
  };
}

describe('listFromCopy fx preservation', () => {
  it('preserves fx on foreign rows and omits fx key on plain rows', () => {
    const fx: EntryFx = {
      currency: 'CNY',
      amount: 12_000,
      rate: 3600,
      rateMode: 'rate',
      rateSource: 'manual',
    };

    const lookups: CopyLookups = {
      wallets: [wallet],
      categories: [],
      tags: [],
    };

    const rows = listFromCopy(
      {
        entries: [
          makeEntryRow({ id: 'e-fx', amount: 432_000, note: 'Dim sum', fx }),
          makeEntryRow({ id: 'e-plain', amount: 50_000, note: 'Coffee' }),
        ],
        ledger: [],
      },
      { month: '2026-11' },
      lookups,
      '2026-11-15',
    );

    const fxRow = rows.find((r) => r.kind === 'entry' && r.entry.id === 'e-fx');
    const plainRow = rows.find((r) => r.kind === 'entry' && r.entry.id === 'e-plain');

    expect(fxRow).toBeDefined();
    expect(plainRow).toBeDefined();
    if (fxRow?.kind === 'entry') {
      expect(fxRow.entry.fx).toEqual(fx);
    }
    if (plainRow?.kind === 'entry') {
      expect('fx' in plainRow.entry).toBe(false);
    }
  });
});
