import { describe, it, expect, afterEach, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TripFxContext } from '@cc/core';
import { renderAt, mockApi } from '../../test/render';
import { CurrencyRateSheet, type CurrencyRateSheetProps } from '../CurrencyRateSheet';
import { CurrencyPickerSheet } from '@cc/web-shared/components/CurrencyPickerSheet';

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

function setupRateSheet(props: Partial<CurrencyRateSheetProps> = {}) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  const all: CurrencyRateSheetProps = {
    open: true,
    initialStep: 'rate',
    onClose,
    tripId: 't-1',
    currency: 'CNY',
    foreignMinor: 18500,
    rate: 3500,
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
const searchInput = () => screen.getByTestId('currency-picker-search') as HTMLInputElement;
const applyButton = () => screen.getByRole('button', { name: 'Use this rate' });

describe('P1 select-on-focus for prefilled rate and bank-total fields', () => {
  it('selects the whole prefilled rate on focus so typing replaces it', async () => {
    mockApi({});
    setupRateSheet();
    const input = rateInput();
    expect(input.value).toBe('3.500');

    await userEvent.click(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('3.500'.length);

    await userEvent.keyboard('3600');
    expect(input.value).toBe('3600');
    expect(vndInput().value).toBe('666.000');
  });

  it('selects the whole prefilled bank total on focus so typing replaces it', async () => {
    mockApi({});
    setupRateSheet({
      rate: 3613.243243,
      rateMode: 'total',
      rateSource: 'manual',
      lockedVndTotal: 668450,
    });
    const input = vndInput();
    expect(input.value).toBe('668.450');

    await userEvent.click(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('668.450'.length);

    await userEvent.keyboard('700000');
    expect(input.value).toBe('700000');
  });

  it('keeps the cursor after "-" when using the insert-minus button', async () => {
    mockApi({});
    setupRateSheet();
    const input = vndInput();
    await userEvent.clear(input);
    await userEvent.type(input, '15000000');
    await userEvent.click(screen.getByRole('button', { name: 'Insert minus sign' }));
    await waitFor(() => expect(input).toHaveFocus());
    await userEvent.keyboard('14331550');
    expect(input.value).toBe('15000000-14331550');
  });
});

describe('P2 keyboard action key (enterKeyHint and Enter submit/pick)', () => {
  it('sets enterKeyHint="done" on both rate and bank-total fields and wraps step 2 in a form', () => {
    mockApi({});
    setupRateSheet();
    expect(rateInput()).toHaveAttribute('enterkeyhint', 'done');
    expect(vndInput()).toHaveAttribute('enterkeyhint', 'done');
    expect(screen.getByTestId('fx-rate-step').tagName).toBe('FORM');
    expect(applyButton()).toHaveAttribute('type', 'submit');
  });

  it('pressing Enter in the rate field applies the rate when valid', async () => {
    mockApi({});
    const { onApply, onClose } = setupRateSheet();
    await userEvent.click(rateInput());
    await userEvent.keyboard('3600');
    // The apply button lives in the sheet footer, tied to the form by its `form` attribute; browsers submit on Enter
    // through it, but user-event only finds submit buttons inside the form, so submit the form as Enter would.
    fireEvent.submit(screen.getByTestId('fx-rate-step'));
    expect(onApply).toHaveBeenCalledWith({
      currency: 'CNY',
      rate: 3600,
      rateMode: 'rate',
      rateSource: 'manual',
      lockedVndTotal: null,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('pressing Enter in the bank-total field applies the rate when valid', async () => {
    mockApi({});
    const { onApply, onClose } = setupRateSheet();
    await userEvent.click(vndInput());
    await userEvent.keyboard('668450');
    // The apply button lives in the sheet footer, tied to the form by its `form` attribute; browsers submit on Enter
    // through it, but user-event only finds submit buttons inside the form, so submit the form as Enter would.
    fireEvent.submit(screen.getByTestId('fx-rate-step'));
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        currency: 'CNY',
        rateMode: 'total',
        lockedVndTotal: 668450,
      }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('pressing Enter does nothing when apply is disabled', async () => {
    mockApi({});
    const { onApply, onClose } = setupRateSheet();
    await userEvent.clear(rateInput());
    expect(applyButton()).toBeDisabled();
    fireEvent.submit(screen.getByTestId('fx-rate-step'));
    await userEvent.keyboard('{Enter}');
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('sets enterKeyHint="search" on currency search and Enter picks the single match in CurrencyRateSheet', async () => {
    mockApi({});
    setupRateSheet({ initialStep: 'currency', currency: 'VND', rate: null });
    const search = await screen.findByTestId('currency-picker-search');
    expect(search).toHaveAttribute('enterkeyhint', 'search');

    await userEvent.type(search, 'cny{Enter}');
    expect(await screen.findByTestId('fx-rate-step')).toBeInTheDocument();
    expect(screen.getByText('Rate · Chinese Yuan')).toBeInTheDocument();
  });

  it('Enter in CurrencyPickerSheet picks the single match and does nothing when multiple match', async () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    renderAt(
      <CurrencyPickerSheet open onClose={onClose} value="VND" onSelect={onSelect} />,
    );
    const search = searchInput();
    expect(search).toHaveAttribute('enterkeyhint', 'search');

    // "do" matches multiple currencies (USD, CAD, AUD, etc.) -> Enter does nothing
    await userEvent.type(search, 'dollar{Enter}');
    expect(onSelect).not.toHaveBeenCalled();

    // Clear and search "cny" -> single match -> Enter picks CNY
    await userEvent.clear(search);
    await userEvent.type(search, 'cny{Enter}');
    expect(onSelect).toHaveBeenCalledWith('CNY');
    expect(onClose).toHaveBeenCalled();
  });
});

describe('P2 pinned apply button for adjustResize WebViews', () => {
  it('puts the step-2 apply button in the sheet footer, tied to the rate form', () => {
    mockApi({});
    setupRateSheet();
    expect(applyButton().closest('.fsl-sheet__footer')).not.toBeNull();
    expect(applyButton()).toHaveAttribute('form', screen.getByTestId('fx-rate-step').id);
  });
});
