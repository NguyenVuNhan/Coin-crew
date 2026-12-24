import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import type { BookRow, CategoryView, EntryView, WalletDetailView } from '@cc/core';
import { renderAt } from '../../test/render';
import { TransactionRow } from '../TransactionRow';

const vndWallet: WalletDetailView = {
  id: 'w-vnd',
  name: 'Ví chính',
  kind: 'everyday',
  currency: 'VND',
  icon: 'wallet',
  startAmount: 1_000_000,
  balance: 568_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 568_000,
  archived: false,
  isDefault: true,
  sortOrder: 0,
  entryCount: 1,
};

const foodCategory: CategoryView = {
  id: 'cat-food',
  name: 'Ăn uống',
  type: 'expense',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

function makeEntry(overrides: Partial<EntryView> = {}): EntryView {
  return {
    id: 'entry-a11y-1',
    walletId: 'w-vnd',
    type: 'expense',
    amount: 432_000,
    currency: 'VND',
    categoryId: 'cat-food',
    transferId: null,
    counterpartWalletId: null,
    date: '2026-10-12',
    time: null,
    note: 'Dim sum',
    tags: [],
    excludeFromReports: false,
    source: 'manual',
    beforeStart: false,
    createdAt: '2026-10-12T12:00:00Z',
    ...overrides,
  };
}

function asRow(entry: EntryView): BookRow {
  return { kind: 'entry', entry };
}

describe('TransactionRow aria-label with fx (WCAG 2.5.3)', () => {
  it('speaks signed foreign amount followed by approximate wallet amount when rateMode is rate', () => {
    const entry = makeEntry({
      fx: {
        currency: 'CNY',
        amount: 12_000,
        rate: 3600,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    renderAt(
      <TransactionRow
        row={asRow(entry)}
        categories={[foodCategory]}
        wallets={[vndWallet]}
      />,
    );

    const row = screen.getByTestId('tx-row-entry-a11y-1');
    const label = row.getAttribute('aria-label') ?? '';
    expect(label).toContain('−120,00 CNY, ≈ 432.000₫');
    expect(label).toBe('Ăn uống. −120,00 CNY, ≈ 432.000₫. Dim sum');
  });

  it('uses "=" instead of "≈" when rateMode is total', () => {
    const entry = makeEntry({
      id: 'entry-a11y-total',
      fx: {
        currency: 'CNY',
        amount: 12_000,
        rate: 3600,
        rateMode: 'total',
        rateSource: 'manual',
      },
    });
    renderAt(
      <TransactionRow
        row={asRow(entry)}
        categories={[foodCategory]}
        wallets={[vndWallet]}
      />,
    );

    const row = screen.getByTestId('tx-row-entry-a11y-total');
    const label = row.getAttribute('aria-label') ?? '';
    expect(label).toContain('−120,00 CNY, = 432.000₫');
  });

  it('uses "+" sign for foreign income entries', () => {
    const entry = makeEntry({
      id: 'entry-a11y-income',
      type: 'income',
      categoryId: null,
      fx: {
        currency: 'CNY',
        amount: 12_000,
        rate: 3600,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    renderAt(
      <TransactionRow
        row={asRow(entry)}
        categories={[foodCategory]}
        wallets={[vndWallet]}
      />,
    );

    const row = screen.getByTestId('tx-row-entry-a11y-income');
    const label = row.getAttribute('aria-label') ?? '';
    expect(label).toContain('+120,00 CNY, ≈ 432.000₫');
  });

  it('keeps plain rows aria-label unchanged', () => {
    const entry = makeEntry({ id: 'entry-a11y-plain' });
    renderAt(
      <TransactionRow
        row={asRow(entry)}
        categories={[foodCategory]}
        wallets={[vndWallet]}
      />,
    );

    const row = screen.getByTestId('tx-row-entry-a11y-plain');
    expect(row.getAttribute('aria-label')).toBe('Ăn uống. −432.000₫. Dim sum');
  });
});
