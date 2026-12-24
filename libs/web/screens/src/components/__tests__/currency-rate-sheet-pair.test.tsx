import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CurrencyCode } from '@cc/core';
import { renderAt } from '../../test/render';
import {
  CurrencyRateSheet,
  type CurrencyRateProvider,
  type CurrencyRateSheetProps,
} from '../CurrencyRateSheet';
import { FxRateStrip } from '@cc/web-shared/components/FxRateStrip';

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
const totalInput = () => screen.getByTestId('fx-vnd-total-input') as HTMLInputElement;
const applyButton = () => screen.getByRole('button', { name: 'Use this rate' });

describe('CurrencyRateSheet pair mode (non-VND target)', () => {
  it('fetches online rate for CNY in a USD wallet, displays inverted >=1 direction and USD total', async () => {
    const fetchOnline = vi.fn(async (from: CurrencyCode) =>
      from === 'CNY' ? { rate: 0.13843, stale: false } : { rate: null, stale: false },
    );
    const { onApply } = setup({
      amountText: '120',
      foreignMinor: null,
      rateProvider: makeProvider({ fetchOnline }),
    });

    await userEvent.click(await screen.findByTestId('currency-option-CNY'));

    await waitFor(() => expect(rateInput().value).toBe('7,2239'));
    expect(screen.getByLabelText('How many CNY is 1 USD?')).toBe(rateInput());
    expect(totalInput().value).toBe('16,61');
    expect(screen.getByText('Online rate')).toBeInTheDocument();

    await userEvent.click(applyButton());
    expect(onApply).toHaveBeenCalledWith({
      currency: 'CNY',
      rate: 0.13843,
      rateMode: 'rate',
      rateSource: 'online',
      lockedVndTotal: null,
      lockedTargetTotal: null,
    });
  });

  it('typing a USD total locks lockedTargetTotal and derives the stored rate', async () => {
    const fetchOnline = vi.fn(async () => ({ rate: 0.13843, stale: false }));
    const { onApply } = setup({
      amountText: '120',
      foreignMinor: null,
      rateProvider: makeProvider({ fetchOnline }),
    });

    await userEvent.click(await screen.findByTestId('currency-option-CNY'));
    await waitFor(() => expect(rateInput().value).toBe('7,2239'));

    await userEvent.clear(totalInput());
    await userEvent.type(totalInput(), '16,61');
    expect(rateInput().value).toBe('7,2246');
    expect(screen.getByText('From the bank total')).toBeInTheDocument();

    await userEvent.click(applyButton());
    expect(onApply).toHaveBeenCalledWith({
      currency: 'CNY',
      rate: 0.13841667,
      rateMode: 'total',
      rateSource: 'manual',
      lockedVndTotal: 1661,
      lockedTargetTotal: 1661,
    });
  });

  it('typing a unit rate in the displayed direction converts back to stored rate and updates total', async () => {
    const fetchOnline = vi.fn(async () => ({ rate: 0.13843, stale: false }));
    const { onApply } = setup({
      amountText: '120',
      foreignMinor: null,
      rateProvider: makeProvider({ fetchOnline }),
    });

    await userEvent.click(await screen.findByTestId('currency-option-CNY'));
    await waitFor(() => expect(rateInput().value).toBe('7,2239'));

    await userEvent.clear(rateInput());
    await userEvent.type(rateInput(), '7,25');
    expect(totalInput().value).toBe('16,55');

    await userEvent.click(applyButton());
    expect(onApply).toHaveBeenCalledWith({
      currency: 'CNY',
      rate: 0.13793103,
      rateMode: 'rate',
      rateSource: 'manual',
      lockedVndTotal: null,
      lockedTargetTotal: null,
    });
  });

  it('lists VND in the picker when target is USD and enters the rate step for VND', async () => {
    const fetchOnline = vi.fn(async (from: CurrencyCode) =>
      from === 'VND' ? { rate: 0.00003937, stale: false } : { rate: null, stale: false },
    );
    const { onApply } = setup({
      amountText: '400000',
      foreignMinor: null,
      rateProvider: makeProvider({ fetchOnline }),
    });

    const vndOption = await screen.findByTestId('currency-option-VND');
    expect(vndOption).toBeInTheDocument();

    await userEvent.click(vndOption);
    expect(onApply).not.toHaveBeenCalled();
    expect(await screen.findByText('Rate · Vietnamese Dong')).toBeInTheDocument();
    await waitFor(() => expect(rateInput().value).toBe('25.400,0508'));
    expect(screen.getByLabelText('How many VND is 1 USD?')).toBe(rateInput());
    expect(totalInput().value).toBe('15,75');
  });

  it('uses remembered rate with rememberedSource="last" for a USD wallet', async () => {
    const { onApply } = setup({
      amountText: '120',
      foreignMinor: null,
      rateProvider: makeProvider({
        remembered: { CNY: { rate: 0.13843 } },
        pinned: ['CNY'],
        rememberedSource: 'last',
      }),
    });

    const pinned = await screen.findByTestId('currency-pinned');
    expect(within(pinned).getByText('Used before')).toBeInTheDocument();

    await userEvent.click(within(pinned).getByTestId('currency-option-CNY'));
    expect(await screen.findByText('Your last rate')).toBeInTheDocument();
    expect(rateInput().value).toBe('7,2239');

    await userEvent.click(applyButton());
    expect(onApply).toHaveBeenCalledWith({
      currency: 'CNY',
      rate: 0.13843,
      rateMode: 'rate',
      rateSource: 'last',
      lockedVndTotal: null,
      lockedTargetTotal: null,
    });
  });

  it('with targetCurrency="VND" and rememberedSource="last", applies with rateSource="last"', async () => {
    const { onApply } = setup({
      targetCurrency: 'VND',
      currency: 'VND',
      foreignMinor: 12000,
      rateProvider: makeProvider({
        remembered: { CNY: { rate: 3600 } },
        pinned: ['CNY'],
        rememberedSource: 'last',
      }),
    });

    const pinned = await screen.findByTestId('currency-pinned');
    expect(within(pinned).getByText('Used before')).toBeInTheDocument();

    await userEvent.click(within(pinned).getByTestId('currency-option-CNY'));
    expect(await screen.findByText('Your last rate')).toBeInTheDocument();
    expect(rateInput().value).toBe('3.600');

    await userEvent.click(applyButton());
    expect(onApply).toHaveBeenCalledWith({
      currency: 'CNY',
      rate: 3600,
      rateMode: 'rate',
      rateSource: 'last',
      lockedVndTotal: null,
      lockedTargetTotal: null,
    });
  });

  it('switching to the wallet currency from a foreign one via picker returns reset result', async () => {
    const { onApply, onClose } = setup({
      targetCurrency: 'USD',
      currency: 'CNY',
      rate: 0.13843,
    });

    await userEvent.click(await screen.findByTestId('currency-option-USD'));
    expect(onApply).toHaveBeenCalledWith({
      currency: 'USD',
      rate: 1,
      rateMode: 'rate',
      rateSource: 'manual',
      lockedVndTotal: null,
      lockedTargetTotal: null,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('lockedToExistingCurrency offers "Use USD" when target is USD and returns reset result', async () => {
    const { onApply, onClose } = setup({
      initialStep: 'rate',
      targetCurrency: 'USD',
      currency: 'CNY',
      rate: 0.13843,
      lockedToExistingCurrency: true,
    });

    expect(await screen.findByText('Rate · Chinese Yuan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Use USD' }));
    expect(onApply).toHaveBeenCalledWith({
      currency: 'USD',
      rate: 1,
      rateMode: 'rate',
      rateSource: 'manual',
      lockedVndTotal: null,
      lockedTargetTotal: null,
    });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('FxRateStrip pair mode', () => {
  it('shows converted target total and pair rate with codes for non-VND target', () => {
    renderAt(
      <FxRateStrip
        currency="CNY"
        targetCurrency="USD"
        rate={0.13843}
        vndTotal={1661}
        onClick={() => {}}
      />,
    );
    const strip = screen.getByTestId('fx-rate-strip');
    expect(strip).toHaveTextContent('≈ 16,61 $');
    expect(strip).toHaveTextContent('1 USD ≈ 7,2239 CNY');
  });

  it('shows exact bank total without ≈ for non-VND target', () => {
    renderAt(
      <FxRateStrip
        currency="CNY"
        targetCurrency="USD"
        rate={0.13841667}
        vndTotal={1661}
        bankTotal
        onClick={() => {}}
      />,
    );
    const strip = screen.getByTestId('fx-rate-strip');
    expect(strip).toHaveTextContent('Card total 16,61 $');
    expect(strip).not.toHaveTextContent('≈ 16,61 $');
    expect(strip).toHaveTextContent('1 USD ≈ 7,2246 CNY');
  });
});
