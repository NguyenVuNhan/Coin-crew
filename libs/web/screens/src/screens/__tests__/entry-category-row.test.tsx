import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clickCategoryTile, openCategorySheet } from '../../test/entry';
import { render, screen, within } from '@testing-library/react';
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

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'VCB',
  currency: 'VND',
  balance: 5_000_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 5_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 5_000_000,
  icon: null,
  sortOrder: 1,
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

const salaryCat: CategoryView = {
  id: 'cat-salary',
  type: 'income',
  name: 'Lương',
  icon: 'wallet',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, salaryCat],
  recentIds: ['cat-food', 'cat-salary'],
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

function mockEntryApi(wallets: WalletDetailView[] = [vndCash, bankWallet]) {
  return mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/holdings': { holdings: [] },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
  });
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

async function enterAmountAndClose(user: ReturnType<typeof userEvent.setup>, digits = '120000') {
  await screen.findByTestId('amount-keypad');
  for (const ch of digits) {
    await user.click(screen.getByTestId(`key-${ch}`));
  }
  await user.click(screen.getByTestId('key-done'));
  await screen.findByTestId('entry-category-row');
}

describe('EntryPage — the "Danh mục" row and its sheet (B9)', () => {
  it('picking a recent chip on the keypad picks the category and closes the keypad', async () => {
    const user = userEvent.setup();
    mockEntryApi();
    renderEntryPage('/entries/new?type=expense');
    await screen.findByTestId('amount-keypad');
    for (const ch of '120000') await user.click(screen.getByTestId(`key-${ch}`));

    await user.click(screen.getByTestId('entry-recent-category-cat-food'));

    expect(screen.queryByTestId('amount-keypad')).toBeNull();
    expect(await screen.findByTestId('entry-category-row')).toHaveTextContent('Ăn uống');
  });

  it('the Transfer tab has no category row and shows both wallet rows', async () => {
    const user = userEvent.setup();
    mockEntryApi();
    renderEntryPage('/entries/new?type=expense');
    await enterAmountAndClose(user);

    await user.click(screen.getByTestId('entry-tab-transfer'));

    expect(screen.queryByTestId('entry-category-row')).toBeNull();
    expect(await screen.findByTestId('entry-wallet-row')).toBeInTheDocument();
    expect(screen.getByTestId('entry-to-wallet-row')).toBeInTheDocument();
  });

  it('an investment wallet shows "Mua tài sản" with the asset row and quantity, and no category row', async () => {
    const user = userEvent.setup();
    mockEntryApi([binanceWallet]);
    renderEntryPage('/entries/new?type=expense&wallet=w-inv');
    await screen.findByTestId('amount-keypad');
    for (const ch of '120000') await user.click(screen.getByTestId(`key-${ch}`));
    await user.keyboard('{Escape}');

    expect(screen.queryByTestId('category-grid')).toBeNull();
    expect(screen.queryByTestId('entry-category-row')).toBeNull();
    expect(await screen.findByTestId('invest-pill-trade')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('entry-asset-row')).toBeInTheDocument();
    expect(screen.getByTestId('entry-quantity')).toBeInTheDocument();
  });

  it('switching Chi → Thu clears the category; the Thu sheet has nothing pressed', async () => {
    const user = userEvent.setup();
    mockEntryApi();
    renderEntryPage('/entries/new?type=expense');
    await enterAmountAndClose(user);
    await clickCategoryTile(user, 'category-tile-cat-food');
    expect(await screen.findByTestId('entry-category-row')).toHaveTextContent('Ăn uống');

    await user.click(screen.getByTestId('entry-tab-income'));

    expect(await screen.findByTestId('amount-display')).toHaveTextContent('120.000');
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Chọn danh mục');
    await openCategorySheet(user);
    const grid = await screen.findByTestId('category-grid');
    expect(within(grid).getByTestId('category-tile-cat-salary')).toBeInTheDocument();
    expect(within(grid).queryByRole('button', { pressed: true })).toBeNull();
  });

  it('saving with no category opens the sheet with the error', async () => {
    const user = userEvent.setup();
    mockEntryApi();
    renderEntryPage('/entries/new?type=expense');
    await enterAmountAndClose(user, '120000');

    const saveBtn = screen.getByTestId('entry-save-btn');
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    const grid = await screen.findByTestId('category-grid');
    expect(grid.className).toContain('ring-danger');
    expect(screen.getByTestId('category-error')).toHaveTextContent('Hãy chọn một danh mục.');
  });

  it('an investment wallet shows the asset row after Escape', async () => {
    const user = userEvent.setup();
    mockEntryApi([binanceWallet]);
    renderEntryPage('/entries/new?type=expense&wallet=w-inv');
    await screen.findByTestId('amount-keypad');
    for (const ch of '120000') await user.click(screen.getByTestId(`key-${ch}`));
    await user.keyboard('{Escape}');

    expect(await screen.findByTestId('entry-asset-row')).toBeVisible();
  });
});
