import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  EntryView,
  FxLastRatesResponse,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

function mockPointerMatchMedia(isMouse: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: isMouse && query === '(hover: hover) and (pointer: fine)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi', false);
  mockPointerMatchMedia(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

const vndWallet: WalletDetailView = {
  id: 'w-vnd',
  name: 'VCB',
  currency: 'VND',
  balance: 10_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 10_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 10_000_000,
  icon: 'bank',
  sortOrder: 0,
  archived: false,
  entryCount: 5,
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

const lastRatesWithCny: FxLastRatesResponse = {
  to: 'VND',
  used: ['CNY'],
  rates: { CNY: { rate: 3_600, at: '2026-12-01T10:00:00.000Z' } },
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
      participantId: 'p-me',
      participantPending: false,
      isOrganiser: true,
    },
    people: [
      { id: 'p-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
      { id: 'p-minh', name: 'Minh', status: 'active', isMember: false, bank: 'none' },
    ],
    balances: { 'p-me': 0, 'p-minh': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function renderEntryPage(initialEntries: (string | { pathname: string; state?: unknown })[] = ['/entries/new']) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={initialEntries}>
          <NavHistoryProvider>
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/entries/:id/edit" element={<EntryPage />} />
              <Route path="*" element={<div data-testid="nav-fallback" />} />
            </Routes>
            <UndoSnackbarHost />
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

describe('EntryPage hides "Chia với ai" for foreign-currency entries', () => {
  it('hides Chia với ai once a foreign currency is picked on a VND wallet', async () => {
    mockApi({
      'GET /api/me': {
        user: { id: 'u-1', email: 'an@example.com', name: 'An', consentAt: '2026-01-01T00:00:00Z' },
        personalArea: true,
        signIn: { zalo: false },
        mergeRequests: { incoming: [], outgoing: [] },
      },
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/trips/t-led/version': { version: 1 },
      'GET /api/me/people/candidates': [],
      'GET /api/me/personal/wallets': { wallets: [vndWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/events': { events: [] },
      'GET /api/me/personal/fx/last-rates': lastRatesWithCny,
    });

    renderEntryPage(['/entries/new']);

    // Visible initially on plain VND expense (B9: the "Cho ai" section)
    expect(await screen.findByTestId('entry-cho-ai')).toBeInTheDocument();

    // Pick CNY via currency picker
    await userEvent.click(screen.getByTestId('amount-currency-trigger'));
    await userEvent.click(await screen.findByTestId('currency-option-CNY'));
    await userEvent.click(await screen.findByRole('button', { name: 'Dùng tỷ giá này' }));

    await waitFor(() => {
      expect(screen.queryByTestId('entry-cho-ai')).not.toBeInTheDocument();
    });
  });

  it('hides Chia với ai when editing an existing foreign-currency entry', async () => {
    const foreignEntry: EntryView = {
      id: 'tx-fx-edit-1',
      type: 'expense',
      walletId: 'w-vnd',
      currency: 'VND',
      amount: 432_000,
      categoryId: 'cat-food',
      assetId: null,
      quantity: null,
      transferId: null,
      counterpartWalletId: null,
      date: '2026-12-01',
      time: '12:00',
      note: 'Bữa trưa',
      tags: [],
      excludeFromReports: false,
      source: 'manual',
      fx: {
        currency: 'CNY',
        amount: 12_000,
        rate: 3_600,
        rateMode: 'rate',
        rateSource: 'manual',
      },
      beforeStart: false,
      createdAt: '2026-12-01T05:00:00.000Z',
    };

    mockApi({
      'GET /api/me': {
        user: { id: 'u-1', email: 'an@example.com', name: 'An', consentAt: '2026-01-01T00:00:00Z' },
        personalArea: true,
        signIn: { zalo: false },
        mergeRequests: { incoming: [], outgoing: [] },
      },
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/trips/t-led/version': { version: 1 },
      'GET /api/me/people/candidates': [],
      'GET /api/me/personal/wallets': { wallets: [vndWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/events': { events: [] },
      'GET /api/me/personal/fx/last-rates': lastRatesWithCny,
    });

    renderEntryPage([{ pathname: '/entries/tx-fx-edit-1/edit', state: { entry: foreignEntry } }]);

    await waitFor(() => {
      expect(screen.getByTestId('amount-currency-trigger')).toHaveTextContent('CNY');
    });
    expect(screen.queryByText(/Chia với ai/)).not.toBeInTheDocument();
  });
});
