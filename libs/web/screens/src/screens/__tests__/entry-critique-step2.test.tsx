import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, CategoryView, TripView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi, renderAt } from '../../test/render';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { ExpenseForm } from '@cc/web-groups/screens/ExpenseForm';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { finishAmount, openDetails, pickPeople } from '../../test/entry';
import { mockMedia } from '../../test/media';

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

const vndCash: WalletDetailView = {
  id: 'w-vnd',
  name: 'Tiền mặt',
  currency: 'VND',
  balance: 1_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 1_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 1_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

const foodCat: CategoryView = {
  id: 'cat-food',
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat],
  recentIds: ['cat-food'],
};

function directTripView(): TripView {
  return {
    trip: {
      id: 't-led',
      name: 'Quick expenses',
      currency: 'VND',
      fewestTransfers: true,
      archived: false,
      version: 1,
      total: 0,
      preset: 'direct',
    },
    me: {
      kind: 'member',
      participantId: 'led-o',
      participantPending: false,
      isOrganiser: true,
    },
    people: [
      { id: 'led-o', name: 'An', status: 'active', isMember: true, bank: 'none' },
      { id: 'led-m', name: 'Minh', status: 'active', isMember: false, bank: 'none' },
      { id: 'led-l', name: 'Lan', status: 'active', isMember: false, bank: 'none' },
    ],
    balances: { 'led-o': 0, 'led-m': 0, 'led-l': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function renderEntryPage(initialEntries: string[]) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={initialEntries}>
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

const loanRoutes = (extra: Record<string, unknown> = {}) => ({
  'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
  'GET /api/me/personal/wallets': { wallets: [vndCash] },
  'GET /api/me/personal/categories': categoriesResp,
  'GET /api/trips/t-led': directTripView(),
  'GET /api/me/people/candidates': [],
  'GET /api/me/personal/group-settings': {
    settings: { defaultGroupCategoryId: null, countLoans: false },
  },
  ...extra,
});

const loanLink = (expenseId: string) => ({
  [`PUT /api/me/personal/group-links/${expenseId}`]: () =>
    Response.json({
      link: { walletId: 'w-vnd', categoryId: null, tagIds: [], intent: 'loan', excludeFromReports: false },
    }),
});

describe('EntryPage critique step 2 — standalone group form', () => {
  it('guard: standalone /t/:tripId/expenses/new on a PC still renders the typed amount input and named split modes', async () => {
    // B9: phones get the keypad on the group form (group-b9-keypad); a mouse keeps the typed field.
    mockMedia({ mouse: true });
    setLang('en');
    mockApi({
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    const { container } = renderAt(<ExpenseForm />, {
      route: '/t/t-led/expenses/new',
      path: '/t/:tripId/expenses/new',
    });

    expect(await screen.findByRole('heading', { level: 1, name: 'New expense' })).toBeInTheDocument();
    expect(container.querySelector('#expense-amount')).toBeInTheDocument();
    expect(screen.queryByTestId('amount-keypad')).toBeNull();

    const picker = screen.getByRole('radiogroup', { name: 'Split' });
    // Owner: symbols on one line, each still named for screen readers.
    expect(within(picker).getByText('=')).toBeInTheDocument();
    expect(within(picker).getByText('1.23')).toBeInTheDocument();
    expect(within(picker).getByRole('radio', { name: 'Exact amounts' })).toBeInTheDocument();
  });
});
