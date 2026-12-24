import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, CategoryView, TripView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { EntryPage } from '../EntryPage';

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
  mockMedia();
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

const usdWallet: WalletDetailView = {
  id: 'w-usd',
  name: 'Thẻ USD',
  currency: 'USD',
  balance: 10_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 10_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 2_500_000,
  icon: null,
  sortOrder: 1,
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

const coffeeCat: CategoryView = {
  id: 'cat-coffee',
  type: 'expense',
  name: 'Cà phê',
  icon: 'coffee',
  parentId: null,
  sortOrder: 1,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, coffeeCat],
  recentIds: ['cat-food', 'cat-coffee'],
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
    people: [{ id: 'led-o', name: 'An', status: 'active', isMember: true, bank: 'none' }],
    balances: { 'led-o': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function setupApi(wallets: WalletDetailView[] = [vndCash]) {
  mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
  });
}

function renderEntryPage(route = '/entries/new?type=expense') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/trips', route]} initialIndex={1}>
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

describe('EntryPage — B9 unfolded lists', () => {
  it('renders essentials, Cho ai and extras in order with no fold rows', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('entry-recent-category-cat-food'));

    const essentials = await screen.findByTestId('entry-essentials');
    const extras = screen.getByTestId('entry-extras');
    const choAi = screen.getByTestId('entry-cho-ai');

    // Owner: Cho ai comes before the extras.
    expect(
      essentials.compareDocumentPosition(choAi) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      choAi.compareDocumentPosition(extras) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(screen.queryByTestId('entry-fold-details')).toBeNull();
    expect(screen.queryByTestId('entry-fold-category')).toBeNull();
    expect(screen.queryByTestId('entry-fold-amount')).toBeNull();
  });

  it('note is the first row of the essentials list', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('entry-recent-category-cat-food'));

    const essentials = await screen.findByTestId('entry-essentials');
    const firstRow = essentials.firstElementChild;
    const noteInput = screen.getByTestId('entry-note-input');
    expect(firstRow).not.toBeNull();
    expect(firstRow?.contains(noteInput)).toBe(true);
  });

  it('category row opens a sheet; picking closes it', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('entry-recent-category-cat-food'));

    const categoryRow = await screen.findByTestId('entry-category-row');
    expect(categoryRow).toHaveTextContent('Ăn uống');
    expect(screen.queryByTestId('category-picker')).toBeNull();

    await user.click(categoryRow);
    const picker = await screen.findByTestId('category-picker');
    expect(picker).toBeInTheDocument();

    await user.click(screen.getByTestId('category-tile-cat-coffee'));
    await waitFor(() => {
      expect(screen.queryByTestId('category-picker')).toBeNull();
    });
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Cà phê');
  });

  it('no element sets view-transition-name', async () => {
    const user = userEvent.setup();
    setupApi();

    const { container } = renderEntryPage();
    await screen.findByTestId('amount-keypad');

    expect(container.querySelectorAll('[style*="view-transition-name"]').length).toBe(0);

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('entry-recent-category-cat-food'));
    await screen.findByTestId('entry-essentials');

    expect(container.querySelectorAll('[style*="view-transition-name"]').length).toBe(0);
  });

  it('a two-currency transfer still asks for the second amount', async () => {
    const user = userEvent.setup();
    setupApi([vndCash, usdWallet]);

    renderEntryPage('/entries/new?type=transfer');
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-1'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-done'));

    expect(await screen.findByTestId('amount-received-box')).toBeInTheDocument();
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();
  });
});
