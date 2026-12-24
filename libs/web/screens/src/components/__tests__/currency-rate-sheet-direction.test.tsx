import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CategoryView, EntryView, WalletDetailView } from '@cc/core';
import { renderAt } from '../../test/render';
import {
  CurrencyRateSheet,
  type CurrencyRateProvider,
  type CurrencyRateSheetProps,
} from '@cc/web-shared/components/CurrencyRateSheet';
import { FxRateStrip } from '@cc/web-shared/components/FxRateStrip';
import { TransactionDetailContent } from '../../screens/TransactionDetail';

afterEach(() => {
  vi.restoreAllMocks();
});

function makeProvider(overrides: Partial<CurrencyRateProvider> = {}): CurrencyRateProvider {
  return {
    remembered: {},
    pinned: [],
    rememberedSource: 'last',
    fetchOnline: vi.fn(async () => ({ rate: null, stale: false })),
    ...overrides,
  };
}

function setup(props: Partial<CurrencyRateSheetProps> = {}) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  const all: CurrencyRateSheetProps = {
    open: true,
    initialStep: 'currency',
    onClose,
    targetCurrency: 'USD',
    rateProvider: makeProvider(),
    currency: 'USD',
    foreignMinor: 12000,
    rate: null,
    rateMode: 'rate',
    rateSource: 'manual',
    lockedVndTotal: null,
    onApply,
    ...props,
  };
  renderAt(<CurrencyRateSheet {...all} />);
  return { onApply, onClose };
}

const rateInput = () => screen.getByTestId('fx-unit-rate-input') as HTMLInputElement;
const applyButton = () => screen.getByRole('button', { name: 'Use this rate' });

describe('CurrencyRateSheet stable direction, far-off warning, and remembered age', () => {
  it('keeps "1 USD" on the left for CNY in a USD wallet even when online fetch returns null', async () => {
    const fetchOnline = vi.fn(async () => ({ rate: null, stale: false }));
    setup({
      amountText: '120',
      foreignMinor: null,
      rateProvider: makeProvider({ fetchOnline }),
    });

    await userEvent.click(await screen.findByTestId('currency-option-CNY'));

    await waitFor(() =>
      expect(screen.getByTestId('fx-rate-status')).toHaveTextContent(
        "Can't get the online rate right now. Enter it yourself.",
      ),
    );
    expect(screen.getByLabelText('How many CNY is 1 USD?')).toBe(rateInput());
  });

  it('shows a soft far-off warning (without blocking Apply) when typing 0,14 against remembered 0.13843', async () => {
    const { onApply } = setup({
      amountText: '120',
      foreignMinor: null,
      rateProvider: makeProvider({
        remembered: { CNY: { rate: 0.13843, label: '3 days ago' } },
        pinned: ['CNY'],
        rememberedSource: 'last',
      }),
    });

    const pinned = await screen.findByTestId('currency-pinned');
    await userEvent.click(within(pinned).getByTestId('currency-option-CNY'));

    expect(await screen.findByText('Your last rate · 3 days ago')).toBeInTheDocument();
    expect(screen.getByLabelText('How many CNY is 1 USD?')).toBe(rateInput());
    expect(rateInput().value).toBe('7,2239');

    await userEvent.clear(rateInput());
    await userEvent.type(rateInput(), '0,14');

    const status = screen.getByTestId('fx-rate-status');
    expect(status).toHaveTextContent('This rate is far from the usual 1 USD = 7,2239 CNY. Check the direction.');
    expect(applyButton()).not.toBeDisabled();

    await userEvent.click(applyButton());
    expect(onApply).toHaveBeenCalledTimes(1);
  });
});

describe('FxRateStrip and TransactionDetail ≈ vs = and bank-total note', () => {
  it('shows ≈ for non-exact pair rate and = for exact pair rate at 4 decimals', () => {
    const { unmount } = renderAt(
      <FxRateStrip
        currency="CNY"
        targetCurrency="USD"
        rate={0.13843}
        vndTotal={1661}
        onClick={() => {}}
      />,
    );
    expect(screen.getByTestId('fx-rate-strip')).toHaveTextContent('1 USD ≈ 7,2239 CNY');
    unmount();

    renderAt(
      <FxRateStrip
        currency="EUR"
        targetCurrency="USD"
        rate={1.5}
        vndTotal={18000}
        onClick={() => {}}
      />,
    );
    expect(screen.getByTestId('fx-rate-strip')).toHaveTextContent('1 EUR = 1,5 USD');
  });

  it('appends "From the bank total" in TransactionDetail when rateMode is total', () => {
    const usdWallet: WalletDetailView = {
      id: 'w-usd',
      name: 'USD Cash',
      kind: 'everyday',
      currency: 'USD',
      icon: 'wallet',
      startAmount: 100_000,
      balance: 98_339,
      startDate: '2026-01-01',
      startCostVnd: null,
      vndValue: null,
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
    const entry: EntryView = {
      id: 'entry-fx-total',
      walletId: 'w-usd',
      type: 'expense',
      amount: 1661,
      currency: 'USD',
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
        rate: 0.13841667,
        rateMode: 'total',
        rateSource: 'manual',
      },
    };

    renderAt(
      <TransactionDetailContent
        entry={entry}
        wallets={[usdWallet]}
        categories={[foodCategory]}
        onDone={() => {}}
      />,
    );

    expect(screen.getByTestId('tx-detail-fx-rate')).toHaveTextContent(
      '1 USD ≈ 7,2246 CNY · From the bank total',
    );
  });
});
