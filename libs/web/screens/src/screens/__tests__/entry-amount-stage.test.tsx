import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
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

const binanceWallet: WalletDetailView = {
  id: 'w-inv',
  name: 'Binance',
  currency: 'VND',
  balance: 50_000_000,
  isDefault: false,
  kind: 'investment',
  startAmount: 50_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 50_000_000,
  icon: null,
  sortOrder: 1,
  archived: false,
  entryCount: 0,
};

const usdWallet: WalletDetailView = {
  id: 'w-usd',
  name: 'Ví USD',
  currency: 'USD',
  balance: 50_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 50_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 1_250_000_000,
  icon: null,
  sortOrder: 2,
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

function renderEntryPage(route: string) {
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
              <Route path="/entries/:id/edit" element={<EntryPage />} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

async function tapKeypadDigits(user: ReturnType<typeof userEvent.setup>, digits: string) {
  for (const ch of digits) {
    await user.click(screen.getByTestId(`key-${ch}`));
  }
}

const baseRoutes = (wallets: WalletDetailView[]) => ({
  'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
  'GET /api/me/personal/wallets': { wallets },
  'GET /api/me/personal/categories': categoriesResp,
  'GET /api/me/personal/assets': { assets: [] },
  'GET /api/trips/t-led': directTripView(),
  'GET /api/me/people/candidates': [],
});

describe('EntryPage — amount keypad stage on phones (B9)', () => {
  it('opens on the keypad with only the amount above it; the lists appear once it closes', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes([vndCash]));
    renderEntryPage('/entries/new?type=expense');

    await screen.findByTestId('amount-keypad');
    expect(screen.getByTestId('amount-display')).toBeInTheDocument();
    expect(screen.queryByTestId('entry-essentials')).toBeNull();

    await tapKeypadDigits(user, '120000');
    await user.click(screen.getByTestId('key-done'));

    expect(screen.queryByTestId('amount-keypad')).toBeNull();
    expect(await screen.findByTestId('entry-essentials')).toBeInTheDocument();
    expect(screen.getByTestId('amount-display')).toHaveTextContent('120.000');

    // Tapping the amount brings the keypad back.
    await user.click(screen.getByTestId('amount-display'));
    expect(await screen.findByTestId('amount-keypad')).toBeInTheDocument();
  });

  it('keeps the wallet chip beside the amount in both stages', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes([vndCash, binanceWallet]));
    renderEntryPage('/entries/new?type=expense');

    await screen.findByTestId('amount-keypad');
    expect(screen.getAllByTestId('entry-wallet-row')).toHaveLength(1);
    await tapKeypadDigits(user, '5000');
    await user.click(screen.getByTestId('key-done'));
    expect(screen.getAllByTestId('entry-wallet-row')).toHaveLength(1);
  });

  it('has no docked keypad in mouse mode and shows the lists at once', async () => {
    mockMedia({ mouse: true });
    mockApi(baseRoutes([vndCash]));
    renderEntryPage('/entries/new?type=expense');

    expect(await screen.findByTestId('entry-essentials')).toBeInTheDocument();
    expect(screen.queryByTestId('amount-keypad')).toBeNull();
  });

  it('keeps a different-currency transfer on the keypad until the second amount is entered', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes([vndCash, usdWallet]));
    renderEntryPage('/entries/new?type=transfer');
    await screen.findByTestId('amount-received-box');

    await tapKeypadDigits(user, '250000');
    await user.click(screen.getByTestId('key-done'));
    // The keypad closes, but the received amount is still missing, so Lưu can't save yet.
    expect(screen.getByTestId('amount-received-box')).toBeInTheDocument();
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();

    await user.click(screen.getByTestId('amount-received-box'));
    await tapKeypadDigits(user, '10');
    await user.click(screen.getByTestId('key-done'));

    expect(screen.queryByTestId('amount-keypad')).toBeNull();
    expect(screen.getByTestId('amount-received-box')).toHaveTextContent('10');
  });

  it('closes the keypad on an outside tap when the amount is above 0', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes([vndCash]));
    renderEntryPage('/entries/new?type=expense');
    await screen.findByTestId('amount-keypad');
    await tapKeypadDigits(user, '120000');

    const main = document.querySelector('main');
    expect(main).not.toBeNull();
    await user.click(main as HTMLElement);

    expect(screen.queryByTestId('amount-keypad')).toBeNull();
    expect(await screen.findByTestId('entry-category-row')).toBeInTheDocument();
  });

  it('keeps the amount and the closed keypad when switching Chi → Thu → Chi', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes([vndCash]));
    renderEntryPage('/entries/new?type=expense');
    await screen.findByTestId('amount-keypad');
    await tapKeypadDigits(user, '120000');
    await user.click(screen.getByTestId('key-done'));

    await user.click(screen.getByTestId('entry-tab-income'));
    expect(await screen.findByTestId('amount-display')).toHaveTextContent('120.000');
    expect(screen.queryByTestId('amount-keypad')).toBeNull();

    await user.click(screen.getByTestId('entry-tab-expense'));
    expect(await screen.findByTestId('amount-display')).toHaveTextContent('120.000');
    expect(screen.queryByTestId('amount-keypad')).toBeNull();
  });
});
