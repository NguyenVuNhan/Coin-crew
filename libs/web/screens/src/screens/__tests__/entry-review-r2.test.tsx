import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type { CategoriesResponse, CategoryView, TripView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi, renderAt } from '../../test/render';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { AppNav } from '@cc/web-shared/components/AppNav';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { finishAmount, openDetails, pickPeople } from '../../test/entry';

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
    ],
    balances: { 'led-o': 0, 'led-m': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function LocationDisplay() {
  const loc = useLocation();
  return <div data-testid="current-location">{loc.pathname + loc.search}</div>;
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
            <LocationDisplay />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/entries/:id/edit" element={<EntryPage />} />
              <Route path="/t/:tripId/expenses/new" element={<div data-testid="quick-expense-route">Quick</div>} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

// Vay/Nợ is folded into Chia với ai? on the entry page, so the AddMenu no longer offers it.
describe('Review Round 2 — Vay/Nợ shortcut', () => {
  it('+ has no Vay/Nợ shortcut: it opens a new expense', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me': {
        user: { id: 'u-1', email: 'a@b.com', name: 'A', consentAt: '2026-01-01T00:00:00Z' },
        personalArea: true,
        signIn: { zalo: true },
        mergeRequests: { incoming: [], outgoing: [] },
      },
      'GET /api/me/personal/wallets': { wallets: [vndCash] },
    });

    renderAt(<AppNav section="home" addHref="/t/t-led/expenses/new" />, { route: '/trips' });
    await waitFor(() =>
      expect(screen.getAllByTestId('nav-add')[0]).toHaveAttribute('href', '/entries/new?type=expense'),
    );
    // No menu any more (PM-7): + opens a new expense, whose Chi / Thu tabs cover income; no other shortcuts.
    await user.click(screen.getAllByTestId('nav-add')[0]!);
    expect(screen.queryByTestId('add-menu-expense')).toBeNull();
  });
});
