import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { EntryView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { finishAmount } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { EntryPage } from '../EntryPage';

const date = '2026-12-02';
const path = '/api/me/personal/transactions';
const annual = { id: 'annual', type: 'annual', date, principal: 110_000_000, interest: 10_000_000, paidPrincipal: 0, paidInterest: 0 };
const monthly = { id: 'monthly', type: 'monthly', date, principal: 0, interest: 3_000_000, paidPrincipal: 0, paidInterest: 0 };
const allocation = { loanId: 'home', dueId: 'annual', principal: 110_000_000, interest: 10_000_000, fee: 0, revision: 8, id: 'allocation', extraPrincipal: 0 };
const expense: EntryView = {
  id: 'original', type: 'expense', walletId: 'bank', currency: 'VND', amount: 120_000_000,
  categoryId: 'cat', date, time: null, note: null, tags: ['Holiday'], excludeFromReports: false,
  transferId: null, counterpartWalletId: null, source: 'manual', beforeStart: false, createdAt: date,
};
const linked = { ...expense, loanAllocation: allocation };

function setup(entry = expense) {
  return mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: date }, personalArea: true },
    'GET /api/me/personal/wallets': { wallets: [{ id: 'bank', name: 'Bank', currency: 'VND', balance: 400_000_000, isDefault: true, kind: 'everyday', startDate: '2026-01-01' }, { id: 'house', name: 'House fund', currency: 'VND', balance: 300_000_000, isDefault: false, kind: 'saving', startDate: '2026-01-01' }] },
    'GET /api/me/personal/categories': { categories: [{ id: 'cat', type: 'expense', name: 'Banking', icon: 'house', parentId: null, sortOrder: 0, hidden: false }], recentIds: ['cat'] },
    'GET /api/me/personal/tags': { tags: [{ id: 'holiday-tag', name: 'Holiday', useCount: 1 }] },
    'GET /api/me/personal/events': { events: [{ id: 'holiday', name: 'Holiday', tagId: 'holiday-tag', tagName: 'Holiday', start: date, end: date, countsFrom: date, stoppedAt: null, groupIds: [], budgetId: null, createdAt: date }] },
    'GET /api/me/personal/loans': { loans: [{ id: 'home', name: 'Home loan', archivedAt: null, state: { principalLeft: 580_000_000 } }] },
    'GET /api/me/personal/loans/home/readiness': {
      obligations: [annual, monthly], outstandingPrincipal: 580_000_000, reservationId: 'home-fund',
      holdingsByWallet: [{ walletId: 'house', walletName: 'House fund', holdings: [{ kind: 'cash', amount: 20_000_000, availableNow: true }] }],
    },
    'GET /api/me/personal/loans/home/history': {
      revision: 8, principal: 580_000_000,
      anchors: [{ id: 'opening', date: '2026-01-01', principal: 580_000_000, kind: 'opening', supersedesAnchorId: null, reversedAt: null }],
      draws: [], payments: [],
    },
    'GET /api/me/personal/budgets': { budgets: [] },
    [`GET ${path}`]: { rows: [{ kind: 'entry', entry }] },
    [`GET ${path}/original`]: { entry },
    [`PATCH ${path}/original`]: { entries: [linked] },
    [`POST ${path}`]: { entries: [linked] },
    [`DELETE ${path}/original`]: { entries: [linked], restoreToken: 'undo-token' },
    [`POST ${path}/restore`]: { entries: [linked] },
    'POST /api/me/personal/loans/home/payments': { payment: allocation, history: { revision: 9 } },
  });
}

function open(route: string, entry?: EntryView) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const [pathname, search] = route.split('?');
  render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/loans/home', { pathname, search: search && `?${search}`, state: entry && { entry } }]} initialIndex={1}>
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/entries/:id/edit" element={<EntryPage />} />
              <Route path="/book" element={<div>Book</div>} />
              <Route path="/" element={<div>Book</div>} />
              <Route path="/loans/home" element={<div>Loan detail</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${date}T10:00:00`));
  setLang('en');
  localStorage.clear();
  hideUndo();
  mockMedia();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  hideUndo();
});

const posts = (api: ReturnType<typeof setup>) => api.calls.filter(({ method }) => method === 'POST');

async function pickLoanFromSavings(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByTestId('entry-tab-transfer'));
  await user.click(await screen.findByTestId('entry-to-wallet-row'));
  await user.click(await screen.findByTestId('loan-option-home'));
}

it('pays a loan from the savings wallet with the money set aside for it', async () => {
  const user = userEvent.setup();
  const api = setup();
  open('/entries/new?type=expense&wallet=house');
  await waitFor(() => expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Deposit'));

  await user.click(screen.getByTestId('entry-tab-transfer'));
  await finishAmount(user, '120000000');
  await user.click(await screen.findByTestId('entry-to-wallet-row'));
  await user.click(await screen.findByTestId('loan-option-home'));

  expect(await screen.findByTestId('entry-loan-row')).toHaveTextContent('Home loan');
  expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Expense');
  expect(screen.getByTestId('entry-wallet-row')).toHaveTextContent('House fund');
  await user.click(await screen.findByTestId('entry-loan-purpose-row'));
  await user.click(await screen.findByTestId('entry-loan-purpose-option-annual'));
  await user.click(screen.getByTestId('entry-category-row'));
  await user.click(await screen.findByTestId('category-tile-cat'));
  await user.click(screen.getByTestId('entry-save-btn'));

  await waitFor(() => expect(posts(api)).toHaveLength(1));
  expect(posts(api)[0]).toMatchObject({ path, body: {
    type: 'expense', walletId: 'house', amount: 120_000_000,
    loanAllocation: { loanId: 'home', dueId: 'annual', reservedAmount: 20_000_000 },
  } });
  expect(localStorage.getItem('cc.personal.lastWallet')).toBeNull();
});

it('goes back to a deposit when the loan is removed, and when the first tab is opened again', async () => {
  const user = userEvent.setup();
  setup();
  open('/entries/new?type=expense&wallet=house');
  await pickLoanFromSavings(user);
  await user.click(await screen.findByRole('button', { name: 'Remove bank loan' }));
  expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Deposit');
  expect(screen.queryByTestId('entry-loan-row')).not.toBeInTheDocument();

  await pickLoanFromSavings(user);
  expect(await screen.findByTestId('entry-loan-row')).toBeInTheDocument();
  await user.click(screen.getByTestId('entry-tab-income'));
  await user.click(screen.getByTestId('entry-tab-expense'));
  expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Deposit');
  expect(screen.queryByTestId('entry-loan-row')).not.toBeInTheDocument();
});

it('keeps the loan when a payment opened from the loan switches to the savings wallet, without repeat or save-and-add', async () => {
  const user = userEvent.setup();
  setup();
  open('/entries/new?loanId=home&dueId=annual&part=principal');
  expect(await screen.findByTestId('entry-wallet-row')).toHaveTextContent('Bank');
  await screen.findByTestId('entry-loan-purpose-row');
  expect(screen.getByTestId('entry-repeat')).toBeInTheDocument();
  await user.click(screen.getByTestId('entry-wallet-row'));
  await user.click(await screen.findByTestId('wallet-option-house'));
  expect(screen.getByTestId('entry-wallet-row')).toHaveTextContent('House fund');
  expect(screen.getByTestId('entry-loan-row')).toHaveTextContent('Home loan');
  expect(screen.queryByTestId('entry-repeat')).not.toBeInTheDocument();
  expect(screen.queryByTestId('entry-save-add-btn')).not.toBeInTheDocument();
});

it('honours a savings wallet asked for in the link', async () => {
  setup();
  open('/entries/new?loanId=home&dueId=annual&part=principal&wallet=house');
  expect(await screen.findByTestId('entry-loan-row')).toHaveTextContent('Home loan');
  expect(screen.getByTestId('entry-wallet-row')).toHaveTextContent('House fund');
});
