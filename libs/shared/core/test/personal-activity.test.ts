import { describe, expect, it } from 'vitest';
import { formatMoneyCode } from '../src/currency';
import { entryChanges, type EntrySnapshot } from '../src/personalActivity';

const base: EntrySnapshot = {
  type: 'expense',
  amount: 55000,
  currency: 'VND',
  note: 'Cà phê',
  date: '2026-12-23',
  time: '08:30',
  walletName: 'Tiền mặt',
  counterpartWalletName: null,
  categoryName: 'Ăn uống',
  tags: ['a', 'b'],
  assetName: null,
  quantity: null,
};

describe('entryChanges', () => {
  it('lists each changed field in a fixed order', () => {
    const after: EntrySnapshot = {
      ...base,
      amount: 50000,
      walletName: 'Techcombank',
    };
    expect(entryChanges(base, after)).toEqual([
      {
        field: 'amount',
        from: formatMoneyCode(55000, 'VND'),
        to: formatMoneyCode(50000, 'VND'),
      },
      {
        field: 'wallet',
        from: 'Tiền mặt',
        to: 'Techcombank',
      },
    ]);
  });

  it('ignores unchanged and hidden fields', () => {
    expect(entryChanges(base, { ...base })).toEqual([]);
  });

  it('shows tags as a comma list and treats order as unchanged', () => {
    expect(entryChanges({ ...base, tags: ['a', 'b'] }, { ...base, tags: ['b', 'a'] })).toEqual([]);
    expect(entryChanges({ ...base, tags: ['a'] }, { ...base, tags: ['a', 'c'] })).toEqual([
      { field: 'tags', from: 'a', to: 'a, c' },
    ]);
  });

  it('reports a type change and a cleared note', () => {
    expect(
      entryChanges(
        { ...base, type: 'expense', note: 'x' },
        { ...base, type: 'income', note: null },
      ),
    ).toEqual([
      { field: 'note', from: 'x', to: null },
      { field: 'type', from: 'expense', to: 'income' },
    ]);
  });
});
