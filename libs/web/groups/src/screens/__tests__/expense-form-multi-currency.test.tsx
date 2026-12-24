import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { mockMedia } from '@cc/web-shared/test/media';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ExpenseView, TripFxContext, TripView } from '@cc/core';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { tripView, PIDS } from '@cc/web-shared/test/fixtures';
import { ExpenseForm } from '../ExpenseForm';

/** The group form shows its typed Amount field on a PC; phones get the keypad (tests in group-b9-keypad). */
beforeEach(() => {
  mockMedia({ mouse: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const newRoute = { route: '/t/t-1/expenses/new', path: '/t/:tripId/expenses/new' };
const editRoute = (id: string) => ({ route: `/t/t-1/expenses/${id}/edit`, path: '/t/:tripId/expenses/:expenseId/edit' });

const cnyContext: TripFxContext = {
  lastCurrency: 'CNY',
  rates: { CNY: { rate: 3600, updatedAt: '2026-11-30T10:00:00Z', updatedByName: 'An' } },
};

function travelView(trip: Partial<TripView['trip']> = {}, overrides: Partial<TripView> = {}): TripView {
  const base = tripView();
  return { ...base, trip: { ...base.trip, preset: 'trip', multiCurrency: true, ...trip }, ...overrides };
}

const amountBox = () => screen.getByLabelText('Amount') as HTMLInputElement;
const strip = () => screen.getByTestId('fx-rate-strip');
const postBody = (calls: { method: string; body: unknown }[]) => calls.find((c) => c.method === 'POST')?.body;

async function typeTitle(text = 'Lẩu') {
  await userEvent.type(await screen.findByLabelText('What for'), text);
}

describe('ExpenseForm: groups without multi-currency', () => {
  it('a VND-only travel group has no currency trigger and keeps the VND hints', async () => {
    mockApi({ 'GET /api/trips/t-1': travelView({ multiCurrency: false }, { fxContext: cnyContext }) });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '120');
    expect(screen.queryByTestId('amount-currency-trigger')).toBeNull();
    expect(screen.queryByTestId('fx-rate-strip')).toBeNull();
    expect(screen.getByTestId('amount-suggestions')).toBeInTheDocument();
    expect(screen.getByText('You can type 180.000, 50k or 1,5tr.')).toBeInTheDocument();
  });

  it('a sport group has no currency trigger', async () => {
    mockApi({ 'GET /api/trips/t-1': travelView({ preset: 'sport', multiCurrency: true }, { fxContext: cnyContext }) });
    renderAt(<ExpenseForm />, newRoute);
    await screen.findByLabelText('What for');
    expect(screen.queryByTestId('amount-currency-trigger')).toBeNull();
    expect(screen.queryByTestId('fx-rate-strip')).toBeNull();
  });
});

describe('ExpenseForm: multi-currency travel group, new expense', () => {
  it('starts in the group last currency and rate, converts, and posts amount + fx', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': travelView({}, { fxContext: cnyContext }),
      'POST /api/trips/t-1/expenses': { expenseId: 'e-9' },
    });
    renderAt(<ExpenseForm />, newRoute);
    const trigger = await screen.findByTestId('amount-currency-trigger');
    expect(trigger).toHaveTextContent('CNY ¥');
    await typeTitle();
    await userEvent.type(amountBox(), '100');
    expect(strip()).toHaveTextContent('≈ 360.000₫');
    expect(strip()).toHaveTextContent('1 CNY = 3.600₫');
    expect(screen.queryByTestId('amount-suggestions')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() =>
      expect(postBody(calls)).toMatchObject({
        amount: 360000,
        fx: { currency: 'CNY', amount: 10000, rate: 3600, rateMode: 'rate', rateSource: 'group' },
      }),
    );
  });

  it('switching VND → CNY keeps the typed digits and hides the VND suggestions', async () => {
    mockApi({ 'GET /api/trips/t-1': travelView({}, { fxContext: { ...cnyContext, lastCurrency: 'VND' } }) });
    renderAt(<ExpenseForm />, newRoute);
    await userEvent.type(await screen.findByLabelText('Amount'), '120');
    expect(screen.getByTestId('amount-suggestions')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('amount-currency-trigger'));
    await userEvent.click(await screen.findByTestId('currency-option-CNY'));
    await userEvent.click(await screen.findByRole('button', { name: 'Use this rate' }));
    expect(amountBox()).toHaveValue('120');
    expect(strip()).toHaveTextContent('≈ 432.000₫');
    expect(screen.queryByTestId('amount-suggestions')).toBeNull();
  });

  it('VND "120" then CNY: the sheet reads 120 CNY and a bank total locks the VND', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': travelView({}, { fxContext: { ...cnyContext, lastCurrency: 'VND' } }),
      'POST /api/trips/t-1/expenses': { expenseId: 'e-9' },
    });
    renderAt(<ExpenseForm />, newRoute);
    await typeTitle();
    await userEvent.type(await screen.findByLabelText('Amount'), '120');
    await userEvent.click(screen.getByTestId('amount-currency-trigger'));
    await userEvent.click(await screen.findByTestId('currency-option-CNY'));
    const vnd = await screen.findByTestId('fx-vnd-total-input');
    expect(vnd).toBeEnabled();
    await userEvent.clear(vnd);
    await userEvent.type(vnd, '15000000-14331550');
    await userEvent.click(screen.getByRole('button', { name: 'Use this rate' }));
    expect(amountBox()).toHaveValue('120');
    expect(strip()).toHaveTextContent('Card total 668.450₫');
    expect(strip()).not.toHaveTextContent('≈ 668.450₫');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() =>
      expect(postBody(calls)).toMatchObject({
        amount: 668450,
        fx: { currency: 'CNY', amount: 12000, rateMode: 'total', rateSource: 'manual' },
      }),
    );
  });

  it('a locked bank VND total holds until the amount changes, then the unit rate takes over', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': travelView({}, { fxContext: cnyContext }),
      'POST /api/trips/t-1/expenses': { expenseId: 'e-9' },
    });
    renderAt(<ExpenseForm />, newRoute);
    await typeTitle();
    await userEvent.type(await screen.findByLabelText('Amount'), '185');
    await userEvent.click(strip());
    const vnd = await screen.findByTestId('fx-vnd-total-input');
    await userEvent.clear(vnd);
    await userEvent.type(vnd, '668450');
    await userEvent.click(screen.getByRole('button', { name: 'Use this rate' }));
    expect(strip()).toHaveTextContent('Card total 668.450₫');
    expect(strip()).not.toHaveTextContent('≈ 668.450₫');
    expect(strip()).toHaveTextContent('1 CNY ≈ 3.613,24₫');

    await userEvent.clear(amountBox());
    await userEvent.type(amountBox(), '200');
    expect(strip()).toHaveTextContent('≈ 722.649₫');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() =>
      expect(postBody(calls)).toMatchObject({
        amount: 722649,
        fx: { currency: 'CNY', amount: 20000, rateMode: 'rate' },
      }),
    );
    const fx = (postBody(calls) as { fx: { rate: number } }).fx;
    expect(fx.rate).toBeCloseTo(3613.243243, 5);
  });

  it('exact amounts are typed in CNY: each row shows CNY and ≈ VND, entries go in CNY minor units', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': travelView({}, { fxContext: cnyContext }),
      'POST /api/trips/t-1/expenses': { expenseId: 'e-9' },
    });
    renderAt(<ExpenseForm />, newRoute);
    await typeTitle();
    await userEvent.type(await screen.findByLabelText('Amount'), '285');
    await userEvent.click(screen.getByRole('radio', { name: 'Exact amounts' }));
    await userEvent.type(screen.getByLabelText('Amount for Minh'), '85');
    await userEvent.type(screen.getByLabelText('Amount for An'), '100');
    const binh = screen.getByTestId('split-row-Bình');
    expect(binh).toHaveTextContent('50,00 CNY');
    expect(binh).toHaveTextContent('≈ 180.000₫');
    expect(screen.getByTestId('split-row-An')).toHaveTextContent('100,00 CNY');
    expect(screen.getByTestId('split-row-An')).toHaveTextContent('≈ 360.000₫');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() =>
      expect(postBody(calls)).toMatchObject({
        amount: 1026000,
        mode: 'amounts',
        entries: [
          { participantId: PIDS.M, value: 8500 },
          { participantId: PIDS.A, value: 10000 },
          { participantId: PIDS.B, value: null },
          { participantId: PIDS.C, value: null },
        ],
        fx: { currency: 'CNY', amount: 28500 },
      }),
    );
  });

  it('adjustments are typed in CNY', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': travelView({}, { fxContext: cnyContext }),
      'POST /api/trips/t-1/expenses': { expenseId: 'e-9' },
    });
    renderAt(<ExpenseForm />, newRoute);
    await typeTitle();
    await userEvent.type(await screen.findByLabelText('Amount'), '100');
    await userEvent.click(screen.getByRole('radio', { name: 'Adjust' }));
    await userEvent.type(screen.getByLabelText('Adjustment for Minh'), '20');
    // 80 CNY left over 4 people = 20 each; Minh gets 20 + 20.
    expect(screen.getByTestId('split-row-Minh')).toHaveTextContent('40,00 CNY');
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await waitFor(() =>
      expect(postBody(calls)).toMatchObject({
        amount: 360000,
        mode: 'adjust',
        entries: expect.arrayContaining([{ participantId: PIDS.M, value: 2000 }]),
        fx: { currency: 'CNY', amount: 10000 },
      }),
    );
  });
});

describe('ExpenseForm: editing a foreign expense', () => {
  const fxExpense: ExpenseView = {
    id: 'e-fx',
    description: 'Vé tàu',
    amount: 668450,
    spentOn: '2026-11-30',
    payerId: PIDS.M,
    mode: 'amounts',
    status: 'approved',
    rejectReason: null,
    disabledByName: null,
    createdById: PIDS.M,
    shares: [
      { participantId: PIDS.M, amount: 307126, inputValue: 307126 },
      { participantId: PIDS.A, amount: 361324, inputValue: 361324 },
    ],
    meta: {
      fx: {
        currency: 'CNY',
        amount: 18500,
        rate: 3613.243243,
        rateMode: 'total',
        rateSource: 'manual',
        shares: [
          { participantId: PIDS.M, amount: 8500, inputValue: 8500 },
          { participantId: PIDS.A, amount: 10000, inputValue: 10000 },
        ],
      },
    },
  };
  const withFx = (multiCurrency: boolean) =>
    travelView({ multiCurrency }, { expenses: [fxExpense, ...tripView().expenses], fxContext: cnyContext });

  it('opens on the paid CNY amount and boxes, and patches the same fx back', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': withFx(true),
      'PATCH /api/trips/t-1/expenses/e-fx': { ok: true },
    });
    renderAt(<ExpenseForm />, editRoute('e-fx'));
    await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveValue('185'));
    expect(strip()).toHaveTextContent('Card total 668.450₫');
    expect(strip()).not.toHaveTextContent('≈ 668.450₫');
    expect(screen.getByLabelText('Amount for Minh')).toHaveValue('85');
    expect(screen.getByLabelText('Amount for An')).toHaveValue('100');
    expect(screen.getByTestId('amount-currency-trigger')).toHaveTextContent('CNY ¥');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({
        amount: 668450,
        mode: 'amounts',
        entries: [
          { participantId: PIDS.M, value: 8500 },
          { participantId: PIDS.A, value: 10000 },
        ],
        fx: { currency: 'CNY', amount: 18500, rateMode: 'total' },
      }),
    );
  });

  it('after the group switch is off, the strip still opens the rate step with Switch to VND', async () => {
    const { calls } = mockApi({
      'GET /api/trips/t-1': withFx(false),
      'PATCH /api/trips/t-1/expenses/e-fx': { ok: true },
    });
    renderAt(<ExpenseForm />, editRoute('e-fx'));
    await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveValue('185'));
    expect(screen.queryByTestId('amount-currency-trigger')).toBeNull();
    await userEvent.click(strip());
    const step = await screen.findByTestId('fx-rate-step');
    expect(within(step).queryByRole('button', { name: 'Back' })).toBeNull();
    await userEvent.click(within(step).getByRole('button', { name: 'Switch to VND' }));
    // Back in VND the amount is the VND it came to.
    expect(screen.queryByTestId('fx-rate-strip')).toBeNull();
    expect(amountBox()).toHaveValue('668.450');
    await userEvent.click(screen.getByRole('radio', { name: 'Equally' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ amount: 668450, mode: 'equal' }));
    expect(calls.find((c) => c.method === 'PATCH')?.body).not.toHaveProperty('fx');
  });
});
