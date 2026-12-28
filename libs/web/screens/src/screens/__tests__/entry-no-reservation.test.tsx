import { chooseDepositTerm } from './chooseDepositTerm';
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

const date = '2026-12-02';
const path = '/api/me/personal/transactions';
const annual = { id: 'annual', type: 'annual', date, principal: 110_000_000, interest: 10_000_000, paidPrincipal: 0, paidInterest: 0 };
const allocation = { loanId: 'home', dueId: 'annual', principal: 110_000_000, interest: 10_000_000, fee: 0, revision: 8, id: 'allocation', extraPrincipal: 0 };
const expense: EntryView = {
  id: 'original', type: 'expense', walletId: 'bank', currency: 'VND', amount: 120_000_000,
  categoryId: 'cat', date, time: null, note: null, tags: [], excludeFromReports: false,
  transferId: null, counterpartWalletId: null, source: 'manual', beforeStart: false, createdAt: date,
};
const linked = { ...expense, loanAllocation: allocation };

function setup(entry = expense) {
  const wallet = { currency: 'VND', balance: 400_000_000, startDate: '2026-01-01' };
  return mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: date }, personalArea: true },
    'GET /api/me/personal/wallets': { wallets: [
      { ...wallet, id: 'bank', name: 'Bank', isDefault: true, kind: 'everyday' },
      { ...wallet, id: 'saving', name: 'Savings', kind: 'saving', balance: 100_000 },
      { ...wallet, id: 'gold', name: 'Gold', kind: 'investment', balance: 0 },
    ] },
    'GET /api/me/personal/assets': { assets: [{ id: 'metal', name: 'Metal', groupName: 'Metals', unit: 'g', decimals: 2, hidden: false, sortOrder: 0 }] },
    'GET /api/me/personal/holdings': { holdings: [] },
    'POST /api/me/personal/deposits': { deposit: { id: 'deposit' } },
    'GET /api/me/personal/categories': { categories: [{ id: 'cat', type: 'expense', name: 'Banking', icon: 'house', parentId: null, sortOrder: 0, hidden: false }], recentIds: ['cat'] },
    'GET /api/me/personal/loans': { loans: [{ id: 'home', name: 'Home loan', archivedAt: null, state: { principalLeft: 580_000_000 } }] },
    'GET /api/me/personal/loans/home/readiness': {
      obligations: [annual], outstandingPrincipal: 580_000_000, reservationId: 'home-fund',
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
              <Route path="/trips" element={<div>Trips</div>} />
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

const save = () => screen.getByTestId('entry-save-btn');

function expectNoFunding(body: unknown) {
  expect(JSON.stringify(body)).not.toMatch(/reserv|fundingLots|renewalFunding/i);
}

async function deposit(amount: string) {
  const user = userEvent.setup();
  const api = setup();
  open('/entries/new?type=expense&wallet=saving&reservation=obsolete');
  await finishAmount(user, amount);
  await user.type(await screen.findByTestId('deposit-rate'), '5');
  await chooseDepositTerm(user, 3);
  return { user, api };
}

it('a new deposit has no purpose picker and sends no reservation fields', async () => {
  const { user, api } = await deposit('50000');
  expect(screen.queryByTestId('reservation-picker')).toBeNull();
  expect(screen.getByTestId('deposit-loan-row')).toBeVisible();
  await user.click(save());
  const post = () => api.calls.find(c => c.method === 'POST' && c.path.endsWith('/deposits'));
  await waitFor(() => expect(post()).toBeDefined());
  expectNoFunding(post()?.body);
});

it('a deposit larger than the balance shows deposit.onlyHave', async () => {
  const { user } = await deposit('200000');
  await user.click(screen.getByTestId('entry-cash-wallet-row'));
  await user.click(await screen.findByTestId('cash-wallet-option-own'));
  expect(screen.getByTestId('deposit-disabled-reason')).toHaveTextContent('The wallet only has 100.000₫.');
  expect(save()).toBeDisabled();
});

it("a buy larger than the payer's cash shows the shortfall and can still be saved", async () => {
  const user = userEvent.setup();
  const api = setup();
  open('/entries/new?type=expense&wallet=gold');
  await finishAmount(user, '500000000');
  await user.click(await screen.findByTestId('entry-asset-row'));
  await user.click(await screen.findByTestId('asset-option-metal'));
  await user.type(screen.getByTestId('entry-quantity'), '1');
  expect(screen.getByTestId('entry-cash-wallet-shortfall')).toBeVisible();
  await user.click(save());
  await waitFor(() => expect(api.calls.find(c => c.method === 'POST' && c.path === path)?.body)
    .toMatchObject({ type: 'buy', cashWalletId: 'bank' }));
});

it.each(['expense', 'transfer'])('%s saves in one tap without requesting reservations', async type => {
  const user = userEvent.setup();
  const api = setup();
  open('/entries/new?type=' + type + '&wallet=bank');
  await finishAmount(user, '50000');
  if (type === 'expense') await clickCategoryTile(user, 'category-tile-cat');
  await user.click(save());
  await waitFor(() => expect(api.calls.filter(c => c.method === 'POST' && c.path === path)).toHaveLength(1));
  expect(api.calls.some(c => c.path.includes('/reservations'))).toBe(false);
});

it('a yearly loan payment has no reserved cash field', async () => {
  setup();
  open('/entries/new?loanId=home&dueId=annual&part=principal');
  expect(await screen.findByLabelText('Principal')).toHaveValue('110.000.000');
  expect(screen.queryByLabelText('Use loan savings')).toBeNull();
});

it('undoing a loan expense sends no reservation fields', async () => {
  const user = userEvent.setup();
  const api = setup(linked);
  open('/entries/original/edit', linked);
  await user.click(await screen.findByRole('button', { name: 'Remove bank loan' }));
  await user.click(screen.getByRole('button', { name: 'Unlink payment' }));
  await user.click(save());
  await user.click(await screen.findByRole('button', { name: 'Undo' }));
  const writes = () => api.calls.filter(c => c.method === 'PATCH');
  await waitFor(() => expect(writes()).toHaveLength(2));
  expect(writes()[1]?.body).toMatchObject({ loanAllocation: { loanId: 'home' } });
  expectNoFunding(writes()[1]?.body);
});
