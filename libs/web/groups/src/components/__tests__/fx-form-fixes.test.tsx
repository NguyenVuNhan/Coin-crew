import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mockMedia } from '@cc/web-shared/test/media';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ExchangeRateResponse, ExpenseView, TripFxContext, TripView } from '@cc/core';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { CurrencyRateSheet, type CurrencyRateSheetProps } from '@cc/web-shared/components/CurrencyRateSheet';
import { FxRateStrip } from '@cc/web-shared/components/FxRateStrip';
import { AmountField } from '@cc/web-shared/components/AmountField';
import { ExpenseForm } from '../../screens/ExpenseForm';
import { Settings } from '../../screens/Settings';

/** The group form shows its typed Amount field on a PC; phones get the keypad (tests in group-b9-keypad). */
beforeEach(() => {
  mockMedia({ mouse: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const cnyContext: TripFxContext = {
  lastCurrency: 'CNY',
  rates: { CNY: { rate: 3600, updatedAt: '2026-11-30T10:00:00Z', updatedByName: 'An' } },
};

function setupSheet(props: Partial<CurrencyRateSheetProps> = {}) {
  const onApply = vi.fn();
  const all: CurrencyRateSheetProps = {
    open: true,
    initialStep: 'currency',
    onClose: vi.fn(),
    tripId: 't-1',
    currency: 'VND',
    foreignMinor: 18500,
    rate: null,
    rateMode: 'rate',
    rateSource: 'group',
    lockedVndTotal: null,
    fxContext: cnyContext,
    onApply,
    ...props,
  };
  renderAt(<CurrencyRateSheet {...all} />);
  return { onApply };
}

const rateInput = () => screen.getByTestId('fx-unit-rate-input') as HTMLInputElement;
const vndInput = () => screen.getByTestId('fx-vnd-total-input') as HTMLInputElement;
const sheetStatus = () => screen.getByTestId('fx-rate-status');

function travelView(trip: Partial<TripView['trip']> = {}, overrides: Partial<TripView> = {}): TripView {
  const base = tripView();
  return { ...base, trip: { ...base.trip, preset: 'trip', multiCurrency: true, ...trip }, ...overrides };
}
const newRoute = { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' };
const amountBox = () => screen.getByLabelText('Amount') as HTMLInputElement;
const strip = () => screen.getByTestId('fx-rate-strip');

describe('P1 bank-total lock is visible', () => {
  it('the strip names the bank total and shows it exactly, without ≈', () => {
    renderAt(<FxRateStrip currency="CNY" rate={3613.243243} vndTotal={668450} bankTotal onClick={() => {}} />);
    expect(strip()).toHaveTextContent('Card total 668.450₫');
    expect(strip()).not.toHaveTextContent('≈ 668.450₫');
    expect(strip()).toHaveTextContent('1 CNY ≈ 3.613,24₫');
  });

  it('a plain rate keeps the ≈ total', () => {
    renderAt(<FxRateStrip currency="CNY" rate={3600} vndTotal={360000} onClick={() => {}} />);
    expect(strip()).toHaveTextContent('≈ 360.000₫');
    expect(strip()).not.toHaveTextContent('Card total');
  });

  it('editing the amount releases the lock with a polite notice that clears on the next rate change', async () => {
    mockApi({ 'GET /api/trips/t-1': travelView({}, { fxContext: cnyContext }) });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '185');
    expect(screen.getByTestId('fx-lock-released')).toBeEmptyDOMElement();
    await userEvent.click(strip());
    const vnd = await screen.findByTestId('fx-vnd-total-input');
    await userEvent.clear(vnd);
    await userEvent.type(vnd, '668450');
    await userEvent.click(screen.getByRole('button', { name: 'Use this rate' }));
    expect(strip()).toHaveTextContent('Card total 668.450₫');

    await userEvent.type(amountBox(), '0');
    const notice = screen.getByTestId('fx-lock-released');
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).toHaveTextContent('The bank total no longer applies');

    await userEvent.click(strip());
    await userEvent.click(await screen.findByRole('button', { name: 'Use this rate' }));
    expect(screen.getByTestId('fx-lock-released')).toBeEmptyDOMElement();
  });
});

describe('P1 focus stays in the sheet', () => {
  it('opening on step 1 focuses the currency search', async () => {
    mockApi({});
    setupSheet();
    await waitFor(() => expect(screen.getByLabelText('Search currency code or name...')).toHaveFocus());
  });

  it('the rate field stays mounted and focused while the online rate loads', async () => {
    let resolve!: (r: Response) => void;
    mockApi({
      'GET /api/trips/t-1/exchange-rate': () => new Promise<Response>((r) => { resolve = r; }),
    });
    setupSheet({ foreignMinor: 1000 });
    await userEvent.click(await screen.findByTestId('currency-option-JPY'));
    await screen.findByTestId('fx-rate-skeleton');
    expect(rateInput()).toBeInTheDocument();
    await waitFor(() => expect(rateInput()).toHaveFocus());
    const body: ExchangeRateResponse = { currency: 'JPY', rate: 172.5, fetchedAt: '2026-12-02T00:00:00Z', source: 'online', stale: false };
    resolve(Response.json(body));
    await waitFor(() => expect(rateInput().value).toBe('172,50'));
    expect(rateInput()).toHaveFocus();
  });

  it('refetching keeps focus on the fetch button (not disabled away from it)', async () => {
    let resolve!: (r: Response) => void;
    mockApi({
      'GET /api/trips/t-1/exchange-rate': () => new Promise<Response>((r) => { resolve = r; }),
    });
    setupSheet({ initialStep: 'rate', currency: 'CNY', rate: 3500 });
    const fetchBtn = screen.getByRole('button', { name: 'Get online rate' });
    await userEvent.click(fetchBtn);
    expect(fetchBtn).not.toBeDisabled();
    expect(fetchBtn).toHaveAttribute('aria-disabled', 'true');
    expect(fetchBtn).toHaveFocus();
    resolve(Response.json({ currency: 'CNY', rate: 3610, fetchedAt: null, source: 'online', stale: false }));
    await waitFor(() => expect(rateInput().value).toBe('3.610'));
  });
});

describe('P1 live regions', () => {
  it('loading, unavailable and the expression result go through one polite status region', async () => {
    let resolve!: (r: Response) => void;
    mockApi({
      'GET /api/trips/t-1/exchange-rate': () => new Promise<Response>((r) => { resolve = r; }),
    });
    setupSheet({ foreignMinor: 1000 });
    await userEvent.click(await screen.findByTestId('currency-option-JPY'));
    const status = sheetStatus();
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveAttribute('aria-atomic', 'true');
    expect(status).toHaveTextContent('Getting the online rate');
    resolve(Response.json({ currency: 'JPY', rate: null, fetchedAt: null, source: 'unavailable', stale: false }));
    await waitFor(() => expect(sheetStatus()).toHaveTextContent("Can't get the online rate right now"));
    await userEvent.type(rateInput(), '170');
    await userEvent.clear(vndInput());
    await userEvent.type(vndInput(), '15000000-14331550');
    expect(sheetStatus()).toHaveTextContent('= 668.450₫');
    expect(screen.getAllByRole('status').filter((el) => el.closest('.fsl-currency-rate'))).toHaveLength(1);
  });

  it('the currency button name includes the visible code', () => {
    renderAt(
      <AmountField label="Amount" value="" currency="CNY" onChange={() => {}} onCurrencyClick={() => {}} currencyLabel="Choose currency (CNY ¥)" />,
    );
    expect(screen.getByRole('button', { name: 'Choose currency (CNY ¥)' })).toBeInTheDocument();
  });

  it('the expense form names the currency button with its code', async () => {
    mockApi({ 'GET /api/trips/t-1': travelView({}, { fxContext: cnyContext }) });
    renderAt(<ExpenseForm />, newRoute);
    expect(await screen.findByRole('button', { name: 'Choose currency (CNY ¥)' })).toBeInTheDocument();
  });
});

describe('P2 over-limit conversion', () => {
  it('the form explains a converted total that is too large', async () => {
    const huge: TripFxContext = { lastCurrency: 'JPY', rates: { JPY: { rate: 999_000_000, updatedAt: '2026-11-30T10:00:00Z', updatedByName: 'An' } } };
    mockApi({ 'GET /api/trips/t-1': travelView({}, { fxContext: huge }) });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '1000');
    expect(screen.getByTestId('fx-over-limit')).toHaveTextContent('The VND amount is too large');
  });

  it('the sheet says so in its result line', async () => {
    mockApi({});
    setupSheet({ initialStep: 'rate', currency: 'CNY', rate: 3500, foreignMinor: 100_000_000 });
    await userEvent.clear(rateInput());
    await userEvent.type(rateInput(), '999999');
    expect(sheetStatus()).toHaveTextContent('The VND amount is too large');
    expect(screen.getByRole('button', { name: 'Use this rate' })).toBeDisabled();
  });
});

describe('P2 turned-off hint in Settings', () => {
  const at = { route: '/t/t-1/settings', path: '/t/:tripId/settings' };
  const fxExpense = (base: ExpenseView): ExpenseView => ({
    ...base,
    meta: { fx: { currency: 'CNY', amount: 10000, rate: 3600, rateMode: 'rate', rateSource: 'manual', shares: [] } },
  });

  it('shows when the switch is off and the group has foreign expenses', async () => {
    const base = tripView();
    const view: TripView = {
      ...base,
      trip: { ...base.trip, preset: 'trip', multiCurrency: false },
      expenses: base.expenses.length ? [fxExpense(base.expenses[0]!), ...base.expenses.slice(1)] : base.expenses,
      fxContext: cnyContext,
    };
    mockApi({ 'GET /api/trips/t-1': view });
    renderAt(<Settings />, at);
    await screen.findByRole('switch', { name: 'Multiple currencies' });
    expect(screen.getByText('Turned off. Existing foreign-currency expenses stay as they are.')).toBeInTheDocument();
  });

  it('stays hidden when off with no foreign expenses, and when on', async () => {
    const base = tripView();
    mockApi({ 'GET /api/trips/t-1': { ...base, trip: { ...base.trip, preset: 'trip', multiCurrency: false } } });
    renderAt(<Settings />, at);
    await screen.findByRole('switch', { name: 'Multiple currencies' });
    expect(screen.queryByText(/Existing foreign-currency expenses/)).toBeNull();
  });

  it('stays hidden while on even with foreign expenses', async () => {
    const base = tripView();
    mockApi({ 'GET /api/trips/t-1': { ...base, trip: { ...base.trip, preset: 'trip', multiCurrency: true }, fxContext: cnyContext } });
    renderAt(<Settings />, at);
    await screen.findByRole('switch', { name: 'Multiple currencies' });
    expect(screen.queryByText(/Existing foreign-currency expenses/)).toBeNull();
    void PIDS;
  });
});

describe('P3 polish', () => {
  it('the VND-total placeholder is short enough for a 375px sheet', () => {
    mockApi({});
    setupSheet({ initialStep: 'rate', currency: 'CNY', rate: 3500 });
    expect(vndInput().placeholder.length).toBeLessThanOrEqual(16);
  });

  it('loading pulse has a reduced-motion fallback', async () => {
    mockApi({ 'GET /api/trips/t-1/exchange-rate': () => new Promise<Response>(() => {}) });
    setupSheet({ foreignMinor: 1000 });
    await userEvent.click(await screen.findByTestId('currency-option-JPY'));
    const loading = await screen.findByTestId('fx-rate-skeleton');
    expect(loading.innerHTML).toContain('motion-reduce:animate-none');
  });
});
