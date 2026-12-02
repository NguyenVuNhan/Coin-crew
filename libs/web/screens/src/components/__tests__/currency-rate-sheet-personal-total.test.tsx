import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { deriveFxRate } from '@cc/core';
import { renderAt } from '../../test/render';
import {
  CurrencyRateSheet,
  type CurrencyRateProvider,
  type CurrencyRateSheetProps,
} from '../CurrencyRateSheet';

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

const rateInput = () => screen.getByTestId('fx-unit-rate-input') as HTMLInputElement;
const totalInput = () => screen.getByTestId('fx-vnd-total-input') as HTMLInputElement;
const applyButton = () => screen.getByRole('button', { name: 'Use this rate' });

describe('CurrencyRateSheet personal VND target total mode and rateFarOff gating', () => {
  it('derives KHR total rate with deriveFxRate (8 sig digits) when rateProvider is set', async () => {
    const onApply = vi.fn();
    const props: CurrencyRateSheetProps = {
      open: true,
      initialStep: 'rate',
      onClose: vi.fn(),
      targetCurrency: 'VND',
      rateProvider: makeProvider({
        remembered: { KHR: { rate: 6.3 } },
        pinned: ['KHR'],
      }),
      currency: 'KHR',
      foreignMinor: 150_000,
      rate: 6.3,
      rateMode: 'rate',
      rateSource: 'last',
      lockedVndTotal: null,
      onApply,
    };

    renderAt(<CurrencyRateSheet {...props} />);

    await userEvent.clear(totalInput());
    await userEvent.type(totalInput(), '950123');
    await userEvent.click(applyButton());

    const expectedRate = deriveFxRate(950_123, 150_000, 'KHR', 'VND');
    expect(expectedRate).toBe(6.3341533);
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        currency: 'KHR',
        rate: expectedRate,
        rateMode: 'total',
        rateSource: 'manual',
        lockedVndTotal: 950_123,
        lockedTargetTotal: 950_123,
      }),
    );
  });

  it('does not show rateFarOff warning in group flow (no rateProvider)', async () => {
    const props: CurrencyRateSheetProps = {
      open: true,
      initialStep: 'rate',
      onClose: vi.fn(),
      tripId: 'trip-1',
      currency: 'CNY',
      foreignMinor: 12_000,
      rate: 3_600,
      rateMode: 'rate',
      rateSource: 'group',
      lockedVndTotal: null,
      fxContext: {
        lastCurrency: 'CNY',
        rates: {
          CNY: { rate: 3_600, updatedByName: 'An', updatedAt: '2026-12-01T00:00:00.000Z' },
        },
      },
      onApply: vi.fn(),
    };

    renderAt(<CurrencyRateSheet {...props} />);

    await userEvent.clear(rateInput());
    await userEvent.type(rateInput(), '9000');

    await waitFor(() => {
      expect(screen.getByTestId('fx-rate-status').textContent).toBe('');
    });
  });

  it('shows rateFarOff warning in personal flow (rateProvider set) when manual rate is far off', async () => {
    const props: CurrencyRateSheetProps = {
      open: true,
      initialStep: 'rate',
      onClose: vi.fn(),
      targetCurrency: 'VND',
      rateProvider: makeProvider({
        remembered: { CNY: { rate: 3_600 } },
        pinned: ['CNY'],
      }),
      currency: 'CNY',
      foreignMinor: 12_000,
      rate: 3_600,
      rateMode: 'rate',
      rateSource: 'last',
      lockedVndTotal: null,
      onApply: vi.fn(),
    };

    renderAt(<CurrencyRateSheet {...props} />);

    await userEvent.clear(rateInput());
    await userEvent.type(rateInput(), '9000');

    await waitFor(() => {
      expect(screen.getByTestId('fx-rate-status').textContent).toMatch(/3\.600/);
    });
  });
});
