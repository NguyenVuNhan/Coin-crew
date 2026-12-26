import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Reservation, ReservationsResponse } from '@cc/core-loans';
import type { TermDepositView, WalletDetailView } from '@cc/core';
import { clickCategoryTile, finishAmount } from '../../test/entry';
import { mockApi, renderAt } from '../../test/render';
import { EntryPage } from '../EntryPage';
import { WalletScreen } from '../WalletScreen';

const date = '2026-12-20';
const house: Reservation = {
  id: 'house', name: 'House loan', userId: 'owner', revision: 2, archivedAt: null,
  createdAt: date, updatedAt: date,
};
const wallet: WalletDetailView = {
  id: 'savings', name: 'Savings', currency: 'VND', kind: 'saving', balance: 50_000_000,
  isDefault: true, startAmount: 50_000_000, startDate: date, startCostVnd: null,
  vndValue: 50_000_000, icon: null, sortOrder: 0, archived: false, entryCount: 0,
};
const path = '/api/me/personal';
const reservedCash: ReservationsResponse = {
  reservations: [house],
  lots: [
    { id: 'principal', amount: 10_000_000, kind: 'principal', originDate: '2026-11-20', location: { walletId: wallet.id, purposeId: house.id } },
    { id: 'earnings', amount: 600_000, kind: 'earnings', originDate: date, location: { walletId: wallet.id, purposeId: house.id } },
  ],
  wallets: [{ walletId: wallet.id, liquidMinor: wallet.balance, availableMinor: 39_400_000, reservedMinor: 10_600_000, lockedMinor: 0 }],
};
const lockedDeposit: TermDepositView = {
  id: 'locked', walletId: wallet.id, amount: 10_000_000, rateBps: 400, startDate: date,
  endDate: '2027-05-20', note: null, interest: 150_000, returnAmount: 10_150_000,
  depositTxId: 'deposit-tx', principalTxId: null, interestTxId: null, status: 'active', closedAt: null,
};

function setup(extra: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    'GET /api/me': { user: { id: house.userId, name: 'Owner', consentAt: date }, personalArea: true },
    [`GET ${path}/wallets`]: { wallets: [wallet] },
    [`GET ${path}/categories`]: { categories: [], recentIds: [] },
    [`GET ${path}/reservations`]: {
      reservations: [house], lots: [],
      wallets: [{ walletId: wallet.id, liquidMinor: wallet.balance, availableMinor: wallet.balance, reservedMinor: 0, lockedMinor: 0 }],
    },
    [`GET ${path}/loans`]: { loans: [{
      id: 'loan', reservationId: house.id, name: house.name, archivedAt: null, paidBy: 'owner',
      state: { principalLeft: 120_000_000, interestAccrued: 0 },
    }] },
    [`GET ${path}/loans/loan/readiness`]: {
      monthlyTarget: 40_000_000, monthlyRemaining: 10_000_000, latestMaturity: '2027-06-20',
      maxMonths: 6, maxDays: null,
      annualGaps: [{ id: 'due', date: '2027-06-20', shortfall: 20_000_000 }],
    },
    [`GET ${path}/deposits`]: { deposits: [] },
    [`POST ${path}/deposits`]: { deposit: { id: 'deposit' } },
    ...extra,
  });
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 10));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const loanOverview = {
  [`GET ${path}/loans/loan/readiness`]: {
    outstandingPrincipal: 120_000_000, monthlyTarget: 40_000_000, freshContributions: 30_000_000,
    holdingsByWallet: [],
    obligations: [{ id: 'due', date: '2027-06-20', type: 'annual', principal: 20_000_000, interest: 0, paidPrincipal: 0, paidInterest: 0 }],
  },
};

it('selects House loan below the amount, warns on a long term, and saves the shorter term', async () => {
  const user = userEvent.setup();
  const { calls } = setup(loanOverview);
  renderAt(<EntryPage />, { route: '/entries/new?type=expense&wallet=savings', path: '/entries/new' });
  await finishAmount(user, '10000000');
  const picker = await screen.findByTestId('deposit-loan-row');
  expect(picker).toBeVisible();
  expect(picker.compareDocumentPosition(screen.getByTestId('deposit-rate')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  picker.focus();
  await user.keyboard('{Enter}');
  expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent(house.name);
  await user.type(screen.getByTestId('deposit-rate'), '5.2');
  await user.click(screen.getByTestId('deposit-term-12'));
  expect(await screen.findByTestId('deposit-loan-warning')).toHaveTextContent('20/06/2027');
  expect(screen.getByTestId('entry-save-btn')).toBeEnabled();
  await user.click(screen.getByTestId('deposit-term-6'));
  expect(screen.queryByTestId('deposit-loan-warning')).toBeNull();
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
    method: 'POST', path: `${path}/deposits`,
    body: expect.objectContaining({ amount: 10_000_000, loanId: 'loan', endDate: '2027-06-20' }),
  })));
});

it('legacy reservation link keeps House loan below the amount, warns on a long term, and saves the shorter term', async () => {
  const user = userEvent.setup();
  const { calls } = setup();
  renderAt(<EntryPage />, { route: '/entries/new?type=expense&wallet=savings&reservation=house', path: '/entries/new' });
  await finishAmount(user, '10000000');
  expect(await screen.findByTestId('reservation-monthly-remaining')).toHaveTextContent('10.000.000');
  await user.type(screen.getByTestId('deposit-rate'), '5.2');
  await user.click(screen.getByTestId('deposit-term-12'));
  expect(await screen.findByTestId('reservation-maturity-warning')).toHaveTextContent('20/06/2027');
  expect(screen.getByTestId('entry-save-btn')).toBeEnabled();
  await user.click(screen.getByTestId('deposit-term-6'));
  expect(screen.queryByTestId('reservation-maturity-warning')).toBeNull();
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
    method: 'POST', path: `${path}/deposits`,
    body: expect.objectContaining({ amount: 10_000_000, reservationId: house.id, endDate: '2027-06-20' }),
  })));
});

it('reserves a portion of cash from the wallet without posting a transaction', async () => {
  const user = userEvent.setup();
  const { calls } = setup({
    [`POST ${path}/reservations/house/movements`]: { reservation: house, movements: [] },
  });
  renderAt(<WalletScreen />, { route: '/wallets/savings', path: '/wallets/:id' });
  await user.click(await screen.findByRole('button', { name: 'Reserve cash' }));
  const dialog = screen.getByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: /Reserve for/ }));
  await user.click(await screen.findByRole('button', { name: 'House loan' }));
  await user.type(screen.getByLabelText('Amount (VND)'), '12000000');
  await user.click(screen.getByRole('button', { name: 'Confirm reservation' }));
  await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
    method: 'POST', path: `${path}/reservations/house/movements`,
    body: expect.objectContaining({ kind: 'reserve', walletId: wallet.id, amount: 12_000_000, revision: 2 }),
  })));
  expect(calls.some((call) => call.method === 'POST' && call.path === `${path}/transactions`)).toBe(false);
});

it('opens an ordinary deposit without reservation fields', async () => {
  const user = userEvent.setup();
  const { calls } = setup();
  renderAt(<EntryPage />, { route: '/entries/new?type=expense&wallet=savings', path: '/entries/new' });
  await finishAmount(user, '3000000');
  await user.type(screen.getByTestId('deposit-rate'), '4');
  await user.click(screen.getByTestId('deposit-term-3'));
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(calls.find(({ method, path: url }) => method === 'POST' && url === `${path}/deposits`)?.body)
    .toEqual(expect.objectContaining({ amount: 3_000_000 })));
  const body = calls.find(({ method, path: url }) => method === 'POST' && url === `${path}/deposits`)?.body;
  expect(body).not.toHaveProperty('reservationId');
  expect(body).not.toHaveProperty('fundingLots');
});

it('creates and selects a standalone purpose from the wallet picker', async () => {
  const user = userEvent.setup();
  const trip = { ...house, id: 'trip', name: 'Family trip', revision: 0 };
  const { calls } = setup({
    [`POST ${path}/reservations`]: { reservation: trip },
    [`POST ${path}/reservations/trip/movements`]: { reservation: trip, movements: [] },
  });
  renderAt(<WalletScreen />, { route: '/wallets/savings', path: '/wallets/:id' });
  await user.click(await screen.findByRole('button', { name: 'Reserve cash' }));
  await user.click(screen.getByRole('button', { name: /Reserve for/ }));
  await user.click(screen.getByRole('button', { name: 'New purpose' }));
  await user.type(screen.getByLabelText('Purpose name'), 'Family trip{Enter}');
  await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
    method: 'POST', path: `${path}/reservations`, body: expect.objectContaining({ name: 'Family trip' }),
  })));
  await waitFor(() => expect(screen.getByTestId('reservation-picker')).toHaveTextContent('Family trip'));
  await user.type(screen.getByLabelText('Amount (VND)'), '2000000');
  await user.click(screen.getByRole('button', { name: 'Confirm reservation' }));
  await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
    method: 'POST', path: `${path}/reservations/trip/movements`, body: expect.objectContaining({ amount: 2_000_000 }),
  })));
});

it('assigns an existing locked deposit after confirmation and leaves it unchanged on cancel', async () => {
  const user = userEvent.setup();
  const { calls } = setup({
    ...loanOverview,
    [`GET ${path}/deposits`]: { deposits: [lockedDeposit] },
    [`PATCH ${path}/deposits/locked`]: { deposit: { ...lockedDeposit, loanId: 'loan' } },
  });
  renderAt(<WalletScreen />, { route: '/wallets/savings', path: '/wallets/:id' });
  await user.click(await screen.findByTestId('deposit-row-locked'));
  const assign = async () => {
    await user.click(await screen.findByTestId('deposit-edit'));
    const row = await screen.findByTestId('deposit-loan-row');
    expect(row).toHaveTextContent('None');
    await user.click(row);
    expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent(house.name);
  };
  await assign();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(calls.some(({ method }) => method === 'PATCH')).toBe(false);
  await assign();
  await user.click(screen.getByTestId('deposit-edit-save'));
  await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
    method: 'PATCH', path: `${path}/deposits/locked`, body: expect.objectContaining({ loanId: 'loan' }),
  })));
});

it('carries existing principal and earnings into a mixed renewal', async () => {
  const user = userEvent.setup();
  const { calls } = setup({
    [`GET ${path}/reservations`]: reservedCash,
    [`GET ${path}/loans/loan/readiness`]: {
      outstandingPrincipal: 10_600_000,
      monthlyTarget: 40_000_000,
      freshContributions: 30_000_000,
      monthlyRemaining: 10_000_000,
      latestMaturity: null,
      maxMonths: null,
      maxDays: null,
      obligations: [{ id: 'june', date: '2027-06-20', type: 'annual', principal: 10_600_000, interest: 0, paidPrincipal: 0, paidInterest: 0 }],
      holdingsByWallet: [{ walletId: wallet.id, walletName: wallet.name, holdings: [
        { kind: 'cash', depositId: null, amount: 10_600_000, maturityDate: null, availableOn: null, availableNow: true },
      ] }],
    },
  });
  renderAt(<EntryPage />, { route: '/entries/new?type=expense&wallet=savings&reservation=house', path: '/entries/new' });
  await finishAmount(user, '12600000');
  expect(screen.getByText('10.600.000₫')).toBeVisible();
  expect(screen.getByText('2.000.000₫')).toBeVisible();
  await user.type(screen.getByTestId('deposit-rate'), '4');
  await user.click(screen.getByTestId('deposit-term-12'));
  expect(await screen.findByTestId('reservation-maturity-warning')).toHaveTextContent('20/06/2027');
  await user.click(screen.getByTestId('deposit-term-6'));
  expect(screen.queryByTestId('reservation-maturity-warning')).toBeNull();
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
    method: 'POST', path: `${path}/deposits`,
    body: expect.objectContaining({
      reservationId: house.id, amount: 12_600_000,
      fundingLots: [{ lotId: 'principal', amount: 10_000_000 }, { lotId: 'earnings', amount: 600_000 }],
    }),
  })));
});

it('lets an owner edit the reserved lot in a partially funded transfer', async () => {
  const user = userEvent.setup();
  let attempts = 0;
  const { calls } = setup({
    [`GET ${path}/wallets`]: { wallets: [wallet, { ...wallet, id: 'bank', name: 'Bank', kind: 'everyday', isDefault: false }] },
    [`GET ${path}/reservations`]: reservedCash,
    [`POST ${path}/transactions`]: () => ++attempts === 1
      ? Response.json({ error: { code: 'INTERNAL', message: 'Try again' } }, { status: 500 })
      : Response.json({ entries: [] }),
  });
  renderAt(<EntryPage />, { route: '/entries/new?type=transfer&wallet=savings', path: '/entries/new' });
  await finishAmount(user, '40000000');
  await user.click(screen.getByTestId('entry-save-btn'));
  const dialog = await screen.findByRole('dialog', { name: 'Transfer funding' });
  await user.click(within(dialog).getByText('Choose which funds to use'));
  await user.clear(within(dialog).getByLabelText(/Principal from/));
  await user.type(within(dialog).getByLabelText(/Interest from/), '600000');
  await user.click(within(dialog).getByRole('button', { name: 'Confirm transfer' }));
  await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
    method: 'POST', path: `${path}/transactions`,
    body: expect.objectContaining({
      requestId: expect.any(String),
      reservationTransfers: [{ reservationId: house.id, amount: 600_000, lots: [{ lotId: 'earnings', amount: 600_000 }] }],
    }),
  })));
  await waitFor(() => expect(screen.getByTestId('entry-save-btn')).toBeEnabled());
  await user.click(screen.getByTestId('entry-save-btn'));
  const sent = () => calls.filter(({ method, path: url }) => method === 'POST' && url === `${path}/transactions`);
  await waitFor(() => expect(sent()).toHaveLength(2));
  expect(sent()[1]?.body).toEqual(sent()[0]?.body);
});

it('requests confirmation before releasing reserved cash for an ordinary expense', async () => {
  const user = userEvent.setup();
  const { calls } = setup({
    [`GET ${path}/wallets`]: { wallets: [{ ...wallet, kind: 'everyday' }] },
    [`GET ${path}/categories`]: { categories: [{ id: 'food', type: 'expense', parentId: null, name: 'Food', icon: 'utensils', hidden: false, sortOrder: 0 }], recentIds: [] },
    [`GET ${path}/reservations`]: reservedCash,
    [`POST ${path}/transactions`]: { entries: [] },
  });
  renderAt(<EntryPage />, { route: '/entries/new?type=expense&wallet=savings', path: '/entries/new' });
  await finishAmount(user, '40000000');
  await clickCategoryTile(user, 'category-tile-food');
  await user.click(screen.getByTestId('entry-save-btn'));
  let dialog = await screen.findByRole('dialog', { name: 'Release reserved cash to pay' });
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(calls.some(({ method, path: url }) => method === 'POST' && url === `${path}/transactions`)).toBe(false);
  await user.click(screen.getByTestId('entry-save-btn'));
  dialog = await screen.findByRole('dialog', { name: 'Release reserved cash to pay' });
  await user.click(within(dialog).getByRole('button', { name: 'Confirm release' }));
  await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
    method: 'POST', path: `${path}/transactions`,
    body: expect.objectContaining({ reservationReleases: [{ reservationId: house.id, amount: 600_000, lots: [{ lotId: 'principal', amount: 600_000 }] }] }),
  })));
});
