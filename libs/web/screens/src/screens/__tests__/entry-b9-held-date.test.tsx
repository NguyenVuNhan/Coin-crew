import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, CategoryView, EntryView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { todayLocal } from '@cc/web-util/localDate';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { EntryPage } from '../EntryPage';
import { getHeldDateTime, holdDateTime, releaseHeldDateTime } from '../entry/heldDate';

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
  mockMedia();
});

afterEach(() => {
  releaseHeldDateTime();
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

function makeEntry(overrides: Partial<EntryView> = {}): EntryView {
  return {
    id: 'e-created-1',
    type: 'expense',
    walletId: 'w-vnd',
    currency: 'VND',
    amount: 85_000,
    categoryId: 'cat-food',
    date: '2026-11-17',
    time: '09:00',
    note: null,
    tags: [],
    excludeFromReports: false,
    transferId: null,
    counterpartWalletId: null,
    source: 'manual',
    beforeStart: false,
    createdAt: '2026-11-17T02:00:00Z',
    ...overrides,
  };
}

function yesterdayLocal(): string {
  const now = new Date();
  return todayLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
}

function setupApi() {
  mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets: [vndCash] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
  });
}

function renderEntryPage(route = '/entries/new?type=expense', state?: unknown) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const [pathname, search = ''] = route.split('?');
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={['/trips', { pathname, search: search ? `?${search}` : '', state }]}
          initialIndex={1}
        >
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/entries/:id/edit" element={<EntryPage />} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

describe('EntryPage — B9 held date', () => {
  it('shows entry-held-date-pill when a held date is active and clears it on click', async () => {
    const user = userEvent.setup();
    setupApi();
    holdDateTime(`${yesterdayLocal()}T09:00`);

    renderEntryPage('/entries/new?type=expense');
    await screen.findByTestId('amount-keypad');

    const pill = screen.getByTestId('entry-held-date-pill');
    expect(pill).toBeInTheDocument();

    await user.click(pill);

    expect(screen.queryByTestId('entry-held-date-pill')).toBeNull();
    expect(getHeldDateTime()).toBeNull();
  });

  it('?date= opens a new expense on that day, shows the pill, and holds nothing', async () => {
    setupApi();
    const day = yesterdayLocal();

    renderEntryPage(`/entries/new?type=expense&date=${day}`);
    await screen.findByTestId('amount-keypad');

    expect(screen.getByTestId('entry-held-date-pill')).toHaveTextContent(/hôm qua/i);
    expect(getHeldDateTime()).toBeNull();
  });

  it('?date= wins over a held date', async () => {
    setupApi();
    holdDateTime('2026-01-02T09:00');
    const day = yesterdayLocal();

    renderEntryPage(`/entries/new?type=expense&date=${day}`);
    await screen.findByTestId('amount-keypad');

    const pill = screen.getByTestId('entry-held-date-pill');
    expect(pill).toHaveTextContent(/hôm qua/i);
    expect(pill).not.toHaveTextContent('02/01');
  });

  it.each(['not-a-date', '2026-13-45', '2026-02-30'])('ignores a malformed ?date= (%s)', async (bad) => {
    setupApi();

    renderEntryPage(`/entries/new?type=expense&date=${bad}`);
    await screen.findByTestId('amount-keypad');

    expect(screen.queryByTestId('entry-held-date-pill')).toBeNull();
  });

  it('ignores the held date in edit mode', async () => {
    setupApi();
    const held = `${yesterdayLocal()}T09:00`;
    holdDateTime(held);

    renderEntryPage('/entries/e-created-1/edit', { entry: makeEntry() });
    await screen.findByTestId('entry-date-row');

    expect(screen.queryByTestId('entry-held-date-pill')).toBeNull();
    expect(screen.queryByTestId('entry-held-date-tag')).toBeNull();
    expect(getHeldDateTime()).toBe(held);
  });
});
