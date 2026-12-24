import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { BookRow, CategoryView, EntryView, WalletDetailView } from '@cc/core';
import { renderAt } from '../../test/render';
import { TransactionRow } from '@cc/web-shared/components/TransactionRow';
import { TransactionDetailContent } from '../../screens/TransactionDetail';

afterEach(() => {
  vi.unstubAllGlobals();
});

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

const usdWallet: WalletDetailView = {
  ...vndWallet,
  id: 'w-usd',
  name: 'USD Cash',
  currency: 'USD',
  vndValue: null,
  isDefault: false,
  sortOrder: 1,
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
    id: 'entry-fx-1',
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
    fx: {
      currency: 'CNY',
      amount: 12_000,
      rate: 3600,
      rateMode: 'rate',
      rateSource: 'manual',
    },
    ...overrides,
  };
}

function asRow(entry: EntryView): BookRow {
  return { kind: 'entry', entry };
}

describe('TransactionRow with fx', () => {
  it('shows foreign code amount first and approximate wallet amount below when rateMode is rate', () => {
    const entry = makeEntry();
    renderAt(
      <TransactionRow
        row={asRow(entry)}
        categories={[foodCategory]}
        wallets={[vndWallet]}
      />,
    );

    const row = screen.getByTestId('tx-row-entry-fx-1');
    const fxCol = row.querySelector('.fsl-tx-row__fx') as HTMLElement;
    expect(fxCol).not.toBeNull();
    expect(within(fxCol).getByText('120,00 CNY')).toBeInTheDocument();
    expect(within(fxCol).getByText('−')).toBeInTheDocument();
    expect(within(fxCol).getByText('≈ 432.000₫')).toBeInTheDocument();
  });

  it('omits ≈ on the wallet amount when rateMode is total', () => {
    const entry = makeEntry({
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

    const row = screen.getByTestId('tx-row-entry-fx-1');
    expect(within(row).getByText('120,00 CNY')).toBeInTheDocument();
    expect(within(row).getByText('432.000₫')).toBeInTheDocument();
    expect(within(row).queryByText(/≈/)).toBeNull();
  });

  it('shows USD wallet amount below foreign amount for a USD wallet', () => {
    const entry = makeEntry({
      walletId: 'w-usd',
      amount: 1661,
      currency: 'USD',
      fx: {
        currency: 'CNY',
        amount: 12_000,
        rate: 0.1384,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    renderAt(
      <TransactionRow
        row={asRow(entry)}
        categories={[foodCategory]}
        wallets={[usdWallet]}
      />,
    );

    const row = screen.getByTestId('tx-row-entry-fx-1');
    expect(within(row).getByText('120,00 CNY')).toBeInTheDocument();
    expect(within(row).getByText('≈ 16,61 $')).toBeInTheDocument();
  });

  it('renders plain entry row without fx unchanged', () => {
    const entry = makeEntry({ fx: undefined });
    renderAt(
      <TransactionRow
        row={asRow(entry)}
        categories={[foodCategory]}
        wallets={[vndWallet]}
      />,
    );

    const row = screen.getByTestId('tx-row-entry-fx-1');
    expect(row.querySelector('.fsl-tx-row__fx')).toBeNull();
    const amountEl = row.querySelector('.fsl-tx-row__amount') as HTMLElement;
    expect(amountEl).not.toBeNull();
    expect(amountEl.className).toBe(
      'fsl-tx-row__amount text-sm font-semibold tabular-nums whitespace-nowrap text-danger',
    );
    expect(amountEl).toHaveTextContent('−432.000₫');
    expect(within(row).queryByText(/≈/)).toBeNull();
  });
});

describe('TransactionDetailContent with fx', () => {
  it('shows foreign hero amount, approximate VND below, and rate fact row for VND wallet', () => {
    const entry = makeEntry();
    renderAt(
      <TransactionDetailContent
        entry={entry}
        wallets={[vndWallet]}
        categories={[foodCategory]}
        onDone={() => {}}
      />,
    );

    const hero = screen.getByTestId('tx-detail-amount');
    expect(within(hero).getByText('120,00 CNY')).toBeInTheDocument();
    expect(within(hero).getByText('−')).toBeInTheDocument();
    expect(within(hero).getByText('≈ 432.000₫')).toBeInTheDocument();

    expect(screen.getByText('Rate')).toBeInTheDocument();
    expect(screen.getByTestId('tx-detail-fx-rate')).toHaveTextContent('1 CNY = 3.600₫');
  });

  it('shows pair rate fact row for non-VND wallet', () => {
    const entry = makeEntry({
      walletId: 'w-usd',
      amount: 1661,
      currency: 'USD',
      fx: {
        currency: 'CNY',
        amount: 12_000,
        rate: 1 / 7.2239,
        rateMode: 'total',
        rateSource: 'manual',
      },
    });
    renderAt(
      <TransactionDetailContent
        entry={entry}
        wallets={[usdWallet]}
        categories={[foodCategory]}
        onDone={() => {}}
      />,
    );

    const hero = screen.getByTestId('tx-detail-amount');
    expect(within(hero).getByText('120,00 CNY')).toBeInTheDocument();
    expect(within(hero).getByText('16,61 $')).toBeInTheDocument();
    expect(within(hero).queryByText(/≈/)).toBeNull();

    expect(screen.getByText('Rate')).toBeInTheDocument();
    expect(screen.getByTestId('tx-detail-fx-rate')).toHaveTextContent('1 USD = 7,2239 CNY');
  });
});
