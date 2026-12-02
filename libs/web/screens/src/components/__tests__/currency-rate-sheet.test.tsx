import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ExchangeRateResponse, TripFxContext } from '@cc/core';
import { renderAt, mockApi } from '../../test/render';
import { CurrencyRateSheet, type CurrencyRateSheetProps } from '../CurrencyRateSheet';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const fxContext: TripFxContext = {
  lastCurrency: 'CNY',
  rates: {
    CNY: { rate: 3500, updatedAt: '2026-11-30T10:00:00Z', updatedByName: 'An' },
  },
};

function setup(props: Partial<CurrencyRateSheetProps> = {}) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  const all: CurrencyRateSheetProps = {
    open: true,
    initialStep: 'currency',
    onClose,
    tripId: 't-1',
    currency: 'VND',
    foreignMinor: 18500,
    rate: null,
    rateMode: 'rate',
    rateSource: 'group',
    lockedVndTotal: null,
    fxContext,
    onApply,
    ...props,
  };
  renderAt(<CurrencyRateSheet {...all} />);
  return { onApply, onClose };
}

const rateInput = () => screen.getByTestId('fx-unit-rate-input') as HTMLInputElement;
const vndInput = () => screen.getByTestId('fx-vnd-total-input') as HTMLInputElement;

describe('CurrencyRateSheet step 1 (currency)', () => {
  it('pins currencies used in the group with their last rate', async () => {
    mockApi({});
    setup();
    const pinned = await screen.findByTestId('currency-pinned');
    expect(within(pinned).getByText('Used in this group')).toBeInTheDocument();
    const cny = within(pinned).getByTestId('currency-option-CNY');
    expect(cny).toHaveTextContent('Last rate 3.500₫');
    // A pinned currency is not listed twice.
    expect(screen.getAllByTestId('currency-option-CNY')).toHaveLength(1);
  });

  it('picking VND applies right away and closes', async () => {
    mockApi({});
    const { onApply, onClose } = setup({ currency: 'CNY', rate: 3500 });
    await userEvent.click(await screen.findByTestId('currency-option-VND'));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ currency: 'VND', lockedVndTotal: null }));
    expect(onClose).toHaveBeenCalled();
  });

  it('picking CNY moves to the rate step in the same sheet, with a back button', async () => {
    mockApi({});
    const { onApply } = setup();
    await userEvent.click(await screen.findByTestId('currency-option-CNY'));
    expect(onApply).not.toHaveBeenCalled();
    expect(await screen.findByText('Rate · Chinese Yuan')).toBeInTheDocument();
    expect(rateInput().value).toBe('3.500');
    expect(screen.getByText('Last time · An')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('currency-pinned')).toBeInTheDocument();
  });
});

describe('CurrencyRateSheet online rate', () => {
  it('fetches the online rate for a first-time currency, showing a skeleton meanwhile', async () => {
    let resolve!: (r: Response) => void;
    const urls: string[] = [];
    mockApi({
      'GET /api/trips/t-1/exchange-rate': (_init: unknown, url: string) => {
        urls.push(url);
        return new Promise<Response>((r) => {
          resolve = r;
        });
      },
    });
    const { onApply } = setup({ foreignMinor: 1000 });
    await userEvent.click(await screen.findByTestId('currency-option-JPY'));
    expect(await screen.findByTestId('fx-rate-skeleton')).toBeInTheDocument();
    expect(urls[0]).toContain('currency=JPY');
    const body: ExchangeRateResponse = { currency: 'JPY', rate: 172.5, fetchedAt: '2026-12-02T00:00:00Z', source: 'online', stale: false };
    resolve(Response.json(body));
    await waitFor(() => expect(rateInput().value).toBe('172,50'));
    expect(screen.queryByTestId('fx-rate-skeleton')).toBeNull();
    expect(screen.getByText('Online rate')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Use this rate' }));
    expect(onApply).toHaveBeenCalledWith({
      currency: 'JPY',
      rate: 172.5,
      rateMode: 'rate',
      rateSource: 'online',
      lockedVndTotal: null,
    });
  });

  it('falls back to manual entry when the online rate is unavailable', async () => {
    const body: ExchangeRateResponse = { currency: 'JPY', rate: null, fetchedAt: null, source: 'unavailable', stale: false };
    mockApi({ 'GET /api/trips/t-1/exchange-rate': body });
    const { onApply } = setup({ foreignMinor: 1000 });
    await userEvent.click(await screen.findByTestId('currency-option-JPY'));
    expect(await screen.findByText("Can't get the online rate right now. Enter it yourself.")).toBeInTheDocument();
    expect(rateInput()).toBeEnabled();
    await userEvent.type(rateInput(), '170');
    await userEvent.click(screen.getByRole('button', { name: 'Use this rate' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ currency: 'JPY', rate: 170, rateSource: 'manual' }));
  });
});

describe('CurrencyRateSheet step 2 (rate)', () => {
  it('editing the unit rate updates the VND total', async () => {
    mockApi({});
    const { onApply } = setup({ initialStep: 'rate', currency: 'CNY', rate: 3500 });
    await userEvent.clear(rateInput());
    await userEvent.type(rateInput(), '3600');
    expect(vndInput().value).toBe('666.000');
    await userEvent.click(screen.getByRole('button', { name: 'Use this rate' }));
    expect(onApply).toHaveBeenCalledWith({
      currency: 'CNY',
      rate: 3600,
      rateMode: 'rate',
      rateSource: 'manual',
      lockedVndTotal: null,
    });
  });

  it('a bank balance subtraction locks the exact VND total and derives the rate', async () => {
    mockApi({});
    const { onApply } = setup({ initialStep: 'rate', currency: 'CNY', rate: 3500 });
    await userEvent.clear(vndInput());
    await userEvent.type(vndInput(), '15000000');
    await userEvent.click(screen.getByRole('button', { name: 'Insert minus sign' }));
    await userEvent.type(vndInput(), '14331550');
    expect(vndInput().value).toBe('15000000-14331550');
    expect(screen.getByTestId('fx-vnd-total-result')).toHaveTextContent('= 668.450₫');
    expect(rateInput().value).toBe('3.613,24');
    expect(screen.getByText('From the bank total')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Use this rate' }));
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ currency: 'CNY', rateMode: 'total', lockedVndTotal: 668450 }),
    );
    expect(onApply.mock.calls[0]![0].rate).toBeCloseTo(3613.243243, 5);
  });

  it('without a foreign amount the VND total is disabled while the rate stays editable', async () => {
    mockApi({});
    setup({ initialStep: 'rate', currency: 'CNY', rate: 3500, foreignMinor: null });
    expect(vndInput()).toBeDisabled();
    expect(screen.getByText('Enter the amount first to use this.')).toBeInTheDocument();
    expect(rateInput()).toBeEnabled();
    await userEvent.clear(rateInput());
    await userEvent.type(rateInput(), '3600');
    expect(rateInput().value).toBe('3600');
  });

  it('locked to an existing currency: no back button, offers switching to VND', async () => {
    mockApi({});
    const { onApply, onClose } = setup({
      initialStep: 'rate',
      currency: 'CNY',
      rate: 3500,
      lockedToExistingCurrency: true,
    });
    expect(await screen.findByText('Rate · Chinese Yuan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Switch to VND' }));
    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ currency: 'VND' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('CurrencyRateSheet reads the typed amount in the picked currency', () => {
  it('VND "120" then CNY: the bank total is enabled and a balance subtraction locks 668.450₫', async () => {
    mockApi({});
    const { onApply } = setup({ currency: 'VND', foreignMinor: null, amountText: '120' });
    await userEvent.click(await screen.findByTestId('currency-option-CNY'));
    expect(await screen.findByText('Amount: 120,00 CNY')).toBeInTheDocument();
    expect(vndInput()).toBeEnabled();
    // At the group's 3.500₫: 120 CNY = 420.000₫.
    expect(vndInput().value).toBe('420.000');
    await userEvent.clear(vndInput());
    await userEvent.type(vndInput(), '15000000-14331550');
    await userEvent.click(screen.getByRole('button', { name: 'Use this rate' }));
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ currency: 'CNY', rateMode: 'total', lockedVndTotal: 668450 }),
    );
    const { rate } = onApply.mock.calls[0]![0] as { rate: number };
    expect(rate).toBeCloseTo(668450 / 120, 4);
  });

  it('CNY "185" then JPY: converts 185 JPY (0 decimals), not 18.500', async () => {
    mockApi({});
    const ctx: TripFxContext = {
      lastCurrency: 'CNY',
      rates: { ...fxContext.rates, JPY: { rate: 170, updatedAt: '2026-11-29T10:00:00Z', updatedByName: 'An' } },
    };
    const { onApply } = setup({ currency: 'CNY', rate: 3500, foreignMinor: 18500, amountText: '185', fxContext: ctx });
    await userEvent.click(await screen.findByTestId('currency-option-JPY'));
    expect(await screen.findByText('Amount: 185 JPY')).toBeInTheDocument();
    expect(vndInput().value).toBe('31.450');
    await userEvent.clear(vndInput());
    await userEvent.type(vndInput(), '34000');
    await userEvent.click(screen.getByRole('button', { name: 'Use this rate' }));
    // 34.000₫ over 185 JPY, not over 18.500.
    const { rate } = onApply.mock.calls[0]![0] as { rate: number };
    expect(rate).toBeCloseTo(34000 / 185, 4);
  });

  it('a decimal CNY amount is not a JPY amount: the bank total waits for a valid amount', async () => {
    mockApi({});
    const ctx: TripFxContext = {
      lastCurrency: 'CNY',
      rates: { ...fxContext.rates, JPY: { rate: 170, updatedAt: '2026-11-29T10:00:00Z', updatedByName: 'An' } },
    };
    setup({ currency: 'CNY', rate: 3500, foreignMinor: 6150, amountText: '61,50', fxContext: ctx });
    await userEvent.click(await screen.findByTestId('currency-option-JPY'));
    await screen.findByTestId('fx-rate-step');
    expect(vndInput()).toBeDisabled();
    expect(rateInput()).toBeEnabled();
  });
});
