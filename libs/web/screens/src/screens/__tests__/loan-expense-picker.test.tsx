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
import { finishAmount, clickCategoryTile } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { EntryPage } from '../EntryPage';
import { TransactionDetail } from '../TransactionDetail';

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
    'GET /api/me/personal/wallets': { wallets: [{ id: 'bank', name: 'Bank', currency: 'VND', balance: 400_000_000, isDefault: true, kind: 'everyday', startDate: '2026-01-01' }] },
    'GET /api/me/personal/categories': { categories: [{ id: 'cat', type: 'expense', name: 'Banking', icon: 'house', parentId: null, sortOrder: 0, hidden: false }], recentIds: ['cat'] },
    'GET /api/me/personal/tags': { tags: [{ id: 'holiday-tag', name: 'Holiday', useCount: 1 }] },
    'GET /api/me/personal/events': { events: [{ id: 'holiday', name: 'Holiday', tagId: 'holiday-tag', tagName: 'Holiday', start: date, end: date, countsFrom: date, stoppedAt: null, groupIds: [], budgetId: null, createdAt: date }] },
    'GET /api/me/personal/loans': { loans: [{ id: 'home', name: 'Home loan', archivedAt: null, state: { principalLeft: 580_000_000 } }] },
    'GET /api/me/personal/loans/home/readiness': {
      obligations: [annual, monthly], outstandingPrincipal: 580_000_000, reservationId: 'home-fund',
      holdingsByWallet: [{ walletId: 'bank', walletName: 'Bank', holdings: [{ kind: 'cash', amount: 20_000_000, availableNow: true }] }],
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
              <Route path="/transactions/:id" element={<TransactionDetail />} />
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

it('edits an event expense into a mixed annual payment with a single write', async () => {
  const user = userEvent.setup();
  const api = setup();
  open('/entries/original/edit', expense);
  await user.click(await screen.findByTestId('entry-loan-row'));
  await user.click(await screen.findByTestId('entry-loan-purpose-row'));
  await user.click(await screen.findByTestId('entry-loan-purpose-option-annual'));
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => {
    const writes = api.calls.filter(({ method }) => method === 'POST' || method === 'PATCH');
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ method: 'PATCH', path: `${path}/original`, body: {
      tags: ['Holiday'], loanAllocation: { loanId: 'home', dueId: 'annual', principal: 110_000_000, interest: 10_000_000 },
    } });
    expect(writes[0]?.body).not.toHaveProperty('loanAllocation.reservedAmount');
  });
});

it('undoes an edit that linked an existing expense without changing its event tags', async () => {
  const user = userEvent.setup();
  const api = setup();
  open('/entries/original/edit', expense);
  await user.click(await screen.findByTestId('entry-loan-row'));
  await user.click(await screen.findByTestId('entry-loan-purpose-row'));
  await user.click(await screen.findByTestId('entry-loan-purpose-option-annual'));
  await user.click(screen.getByTestId('entry-save-btn'));
  await user.click(await screen.findByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'PATCH')).toMatchObject([
    { body: { loanAllocation: { loanId: 'home' } } },
    { body: { date, walletId: 'bank', amount: expense.amount, tags: ['Holiday'], loanAllocation: null, previousLoanRevision: 8 } },
  ]));
});

it('preselects an annual due and prevents overpayment before accepting a partial split', async () => {
  const user = userEvent.setup();
  const api = setup();
  open('/entries/new?loanId=home&dueId=annual&part=principal');
  expect(await screen.findByTestId('entry-loan-purpose-row')).toHaveTextContent('Annual payment');
  const principal = await screen.findByLabelText('Principal');
  expect(principal).toHaveValue('110.000.000');
  await user.clear(principal);
  await user.type(principal, '120000000');
  expect(screen.getByTestId('entry-save-btn')).toBeDisabled();
  await user.clear(principal);
  await user.type(principal, '5000000');
  const interest = screen.getByLabelText('Interest');
  await user.clear(interest);
  await user.click(screen.getByRole('button', { name: /Set expense to/ }));
  await clickCategoryTile(user, 'category-tile-cat');
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'POST')).toMatchObject([
    { path, body: { amount: 5_000_000, tags: ['Holiday'], loanAllocation: { principal: 5_000_000, interest: 0, reservedAmount: 5_000_000 } } },
  ]));
});

it('uses the main expense amount directly for monthly interest without a duplicate input', async () => {
  const user = userEvent.setup();
  const api = setup();
  open('/entries/new?loanId=home&dueId=monthly&part=interest');
  expect(await screen.findByTestId('entry-loan-purpose-row')).toHaveTextContent('Monthly interest');
  expect(screen.queryByLabelText('Principal')).toBeNull();
  expect(screen.queryByLabelText('Interest')).toBeNull();
  expect(screen.queryByRole('switch', { name: 'Paid by someone else' })).toBeNull();
  await clickCategoryTile(user, 'category-tile-cat');
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'POST')).toMatchObject([
    { path, body: { amount: 3_000_000, loanAllocation: { loanId: 'home', dueId: 'monthly', principal: 0, interest: 3_000_000 } } },
  ]));
});

it('confirms unlink and keeps the entry and its event', async () => {
  const user = userEvent.setup();
  const api = setup(linked);
  open('/entries/original/edit', linked);
  await user.click(await screen.findByRole('button', { name: 'Remove bank loan' }));
  expect(screen.getByText('Remove from this loan?')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Unlink payment' }));
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'PATCH')).toMatchObject([
    { path: `${path}/original`, body: { tags: ['Holiday'], loanAllocation: null, previousLoanRevision: 8 } },
  ]));
  expect(api.calls.some(({ method }) => method === 'DELETE')).toBe(false);
});

it('confirms the release when unlinking a payment whose original debit used matching reserved cash', async () => {
  const user = userEvent.setup();
  const used = { reservationId: 'home-fund', amount: 20_000_000, lots: [{ lotId: 'saved', amount: 20_000_000 }] };
  const paid = { ...linked, reservationPayments: [used] };
  const api = setup(paid);
  open('/entries/original/edit', paid);
  await user.click(await screen.findByRole('button', { name: 'Remove bank loan' }));
  expect(screen.getByText(/loan savings used will be freed/i)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Unlink payment' }));
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'PATCH')).toMatchObject([
    { path: `${path}/original`, body: { tags: ['Holiday'], loanAllocation: null, reservationReleases: [used] } },
  ]));
});

it('records principal above the annual due as a separate component in the same expense', async () => {
  const user = userEvent.setup();
  const api = setup();
  open('/entries/new?loanId=home&dueId=annual&part=principal');
  await user.click(await screen.findByRole('button', { name: 'Add extra principal or fee' }));
  const extraPrincipal = await screen.findByLabelText('Extra principal');
  await user.type(extraPrincipal, '1000000');
  await user.click(screen.getByRole('button', { name: /Set expense to/ }));
  await clickCategoryTile(user, 'category-tile-cat');
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'POST')).toMatchObject([
    { path, body: { amount: 121_000_000, loanAllocation: { principal: 110_000_000, interest: 10_000_000, extraPrincipal: 1_000_000 } } },
  ]));
});

it('deletes through the loan command and sends the original snapshot on Undo', async () => {
  const user = userEvent.setup();
  const api = setup(linked);
  open('/transactions/original', expense);
  await user.click(await screen.findByTestId('tx-detail-delete'));
  expect(await screen.findByText(/reverses its loan payment and restores any loan savings used/i)).toBeVisible();
  await waitFor(() => expect(screen.getByTestId('tx-delete-confirm')).toBeEnabled());
  await user.click(screen.getByTestId('tx-delete-confirm'));
  await user.click(await screen.findByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'DELETE' || method === 'POST')).toMatchObject([
    { method: 'DELETE', path: `${path}/original`, body: { previousLoanRevision: 8 } },
    { method: 'POST', path: `${path}/restore`, body: { entries: [linked], restoreToken: 'undo-token' } },
  ]));
});

it.each([
  { part: 'fee', label: 'Bank fee', split: { fee: 2_000_000, extraPrincipal: 0, reservedAmount: 0 } },
  { part: 'principal', label: 'Extra principal', split: { fee: 0, extraPrincipal: 2_000_000, reservedAmount: 2_000_000 } },
])('records $label from a loan link without a due', async ({ part, label, split }) => {
  const user = userEvent.setup();
  const api = setup();
  open(`/entries/new?loanId=home&part=${part}`);
  await finishAmount(user, '2000000');
  expect(await screen.findByTestId('entry-loan-purpose-row')).toHaveTextContent(label);
  await clickCategoryTile(user, 'category-tile-cat');
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'POST')).toMatchObject([
    { path, body: { amount: 2_000_000, loanAllocation: { dueId: null, principal: 0, interest: 0, ...split } } },
  ]));
});

it('shows the Vietnamese bank loan picker only on the expense tab', async () => {
  setLang('vi');
  setup();
  open('/entries/new?type=income&loanId=home&part=principal');
  await screen.findByTestId('amount-keypad');
  const user = userEvent.setup();
  await finishAmount(user, '1000000');
  expect(screen.queryByTestId('entry-loan-row')).toBeNull();
  await user.click(screen.getByTestId('entry-tab-expense'));
  expect(await screen.findByTestId('entry-loan-purpose-row')).toHaveTextContent('Trả thêm gốc');
});
