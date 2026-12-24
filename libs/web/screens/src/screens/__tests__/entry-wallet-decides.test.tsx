import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  AssetView,
  CategoriesResponse,
  CategoryView,
  EntryView,
  HoldingView,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { DIVIDEND_CATEGORY_KEY, INVESTMENT_FEE_CATEGORY_KEY } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import {
  finishAmount,
  openCategorySheet,
  clickCategoryTile,
  pickPeople,
  closeKeypad,
} from '../../test/entry';
import { writeEntryDraft } from '../entry/entryDraft';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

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

const everydayWallet: WalletDetailView = {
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

const secondEverydayWallet: WalletDetailView = {
  id: 'w-vnd-2',
  name: 'Vietcombank',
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

const savingWallet: WalletDetailView = {
  id: 'w-sav',
  name: 'Tiết kiệm',
  currency: 'VND',
  balance: 20_000_000,
  isDefault: false,
  kind: 'saving',
  startAmount: 20_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 20_000_000,
  icon: null,
  sortOrder: 2,
  archived: false,
  entryCount: 0,
};

const investmentWallet: WalletDetailView = {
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

const foodCat: CategoryView = {
  id: 'cat-food',
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const feeCat: CategoryView = {
  id: 'cat-inv-fee',
  type: 'expense',
  name: 'Phí đầu tư',
  icon: 'receipt',
  parentId: null,
  sortOrder: 10,
  hidden: false,
  systemKey: INVESTMENT_FEE_CATEGORY_KEY,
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

const dividendCat: CategoryView = {
  id: 'cat-dividend',
  type: 'income',
  name: 'Cổ tức',
  icon: 'coins',
  parentId: null,
  sortOrder: 10,
  hidden: false,
  systemKey: DIVIDEND_CATEGORY_KEY,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, feeCat, salaryCat, dividendCat],
  recentIds: ['cat-food', 'cat-salary'],
};

const btcAsset: AssetView = {
  id: 'asset-btc',
  name: 'BTC',
  unit: 'BTC',
  groupName: 'Crypto',
  decimals: 8,
  hidden: false,
  sortOrder: 0,
  entryCount: 1,
};

const btcHolding: HoldingView = {
  walletId: 'w-inv',
  assetId: 'asset-btc',
  quantity: 150_000_000, // 1,5 BTC
  cost: 30_000_000,
  costVnd: 30_000_000,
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
      { id: 'led-b', name: 'Bình', status: 'active', isMember: false, bank: 'none' },
    ],
    balances: { 'led-o': 0, 'led-b': 0 },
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

describe('EntryPage — wallet decides add form (Mua / Bán)', () => {
  it('picking an investment wallet opens the buy form', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/me/personal/holdings': { holdings: [btcHolding] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    renderEntryPage('/entries/new?type=expense');
    await finishAmount(user, '100000');

    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-inv'));

    expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Mua');
    expect(screen.getByTestId('entry-tab-income')).toHaveTextContent('Bán');
    expect(screen.getByTestId('invest-pills')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Mua' })).toBe(screen.getByTestId('invest-pills'));
    expect(screen.getByTestId('invest-pill-trade')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('entry-asset-row')).toBeInTheDocument();
    expect(screen.queryByTestId('entry-category-row')).toBeNull();
  });

  it('Bán opens the sell form and posts type sell', async () => {
    const user = userEvent.setup();
    const createdEntry: EntryView = {
      id: 'e-sell-1',
      walletId: 'w-inv',
      type: 'sell',
      amount: 100_000_000,
      currency: 'VND',
      categoryId: null,
      assetId: 'asset-btc',
      quantity: 50_000_000,
      transferId: null,
      counterpartWalletId: null,
      date: '2026-11-18',
      time: null,
      note: null,
      tags: [],
      excludeFromReports: false,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-11-18T08:00:00Z',
    };
    const { calls } = mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/me/personal/holdings': { holdings: [btcHolding] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
      'POST /api/me/personal/transactions': { entries: [createdEntry] },
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-inv');
    await finishAmount(user, '100000000');

    await user.click(screen.getByTestId('entry-tab-income'));
    expect(screen.getByTestId('entry-asset-row')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Bán' })).toBe(screen.getByTestId('invest-pills'));
    expect(screen.getByTestId('invest-pill-trade')).toHaveTextContent('Bán tài sản');
    expect(screen.getByTestId('invest-pill-other')).toHaveTextContent('Cổ tức');

    await user.click(screen.getByTestId('entry-asset-row'));
    await user.click(await screen.findByTestId('asset-option-asset-btc'));
    await user.type(screen.getByTestId('entry-quantity'), '0,5');
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      const postCalls = calls.filter(
        (c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/transactions'),
      );
      expect(postCalls).toHaveLength(1);
      expect(postCalls[0]!.body).toMatchObject({
        type: 'sell',
        walletId: 'w-inv',
        assetId: 'asset-btc',
        quantity: 50_000_000,
        amount: 100_000_000,
      });
    });
  });

  it('Phí records an expense with the investment-fee category and keeps category row changeable', async () => {
    const user = userEvent.setup();
    const createdEntry: EntryView = {
      id: 'e-fee-1',
      walletId: 'w-inv',
      type: 'expense',
      amount: 50_000,
      currency: 'VND',
      categoryId: 'cat-inv-fee',
      assetId: null,
      quantity: null,
      transferId: null,
      counterpartWalletId: null,
      date: '2026-11-18',
      time: null,
      note: null,
      tags: [],
      excludeFromReports: false,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-11-18T08:00:00Z',
    };
    const { calls } = mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
      'POST /api/me/personal/transactions': { entries: [createdEntry] },
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-inv');
    await finishAmount(user, '50000');

    await user.click(screen.getByTestId('invest-pill-other'));
    expect(screen.getByTestId('invest-pill-other')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('entry-asset-row')).toBeNull();
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Phí đầu tư');

    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      const postCalls = calls.filter(
        (c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/transactions'),
      );
      expect(postCalls).toHaveLength(1);
      expect(postCalls[0]!.body).toMatchObject({
        type: 'expense',
        walletId: 'w-inv',
        categoryId: 'cat-inv-fee',
        amount: 50_000,
      });
    });
  });

  it('Cổ tức records an income with the dividend category and keeps category row changeable', async () => {
    const user = userEvent.setup();
    const createdEntry: EntryView = {
      id: 'e-div-1',
      walletId: 'w-inv',
      type: 'income',
      amount: 200_000,
      currency: 'VND',
      categoryId: 'cat-dividend',
      assetId: null,
      quantity: null,
      transferId: null,
      counterpartWalletId: null,
      date: '2026-11-18',
      time: null,
      note: null,
      tags: [],
      excludeFromReports: false,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-11-18T08:00:00Z',
    };
    const { calls } = mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/me/personal/holdings': { holdings: [btcHolding] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
      'POST /api/me/personal/transactions': { entries: [createdEntry] },
    });

    renderEntryPage('/entries/new?type=income&wallet=w-inv');
    await finishAmount(user, '200000');

    await user.click(screen.getByTestId('invest-pill-other'));
    expect(screen.getByTestId('invest-pill-other')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('entry-asset-row')).toBeNull();
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Cổ tức');

    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      const postCalls = calls.filter(
        (c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/transactions'),
      );
      expect(postCalls).toHaveLength(1);
      expect(postCalls[0]!.body).toMatchObject({
        type: 'income',
        walletId: 'w-inv',
        categoryId: 'cat-dividend',
        amount: 200_000,
      });
    });
  });

  it('switching wallets keeps amount, date and note and drops the category and split', async () => {
    const user = userEvent.setup();
    const createdEntry: EntryView = {
      id: 'e-buy-switch',
      walletId: 'w-inv',
      type: 'buy',
      amount: 120_000,
      currency: 'VND',
      categoryId: null,
      assetId: 'asset-btc',
      quantity: 10_000_000,
      transferId: null,
      counterpartWalletId: null,
      date: '2026-11-18',
      time: null,
      note: 'Ghi chú giữ lại',
      tags: [],
      excludeFromReports: false,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-11-18T08:00:00Z',
    };
    const { calls } = mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
      'POST /api/me/personal/transactions': { entries: [createdEntry] },
    });

    renderEntryPage('/entries/new?type=expense');
    await finishAmount(user, '120000');

    await clickCategoryTile(user, 'category-tile-cat-food');
    await user.type(screen.getByLabelText(/Ghi chú|Note/i), 'Ghi chú giữ lại');
    await pickPeople(user, ['Bình']);

    const dateBefore = screen.getByTestId('entry-date-row').textContent;

    // Switch to investment wallet
    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-inv'));

    expect(screen.getByTestId('amount-display')).toHaveTextContent('120.000');
    expect(screen.getByLabelText(/Ghi chú|Note/i)).toHaveValue('Ghi chú giữ lại');
    expect(screen.getByTestId('entry-date-row').textContent).toBe(dateBefore);
    expect(screen.getByTestId('entry-asset-row')).toBeInTheDocument();
    expect(screen.queryByTestId('entry-category-row')).toBeNull();

    // Pick asset + qty and save
    await user.click(screen.getByTestId('entry-asset-row'));
    await user.click(await screen.findByTestId('asset-option-asset-btc'));
    await user.type(screen.getByTestId('entry-quantity'), '0,1');
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      const postCalls = calls.filter(
        (c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/transactions'),
      );
      expect(postCalls).toHaveLength(1);
      const body = postCalls[0]!.body as Record<string, unknown>;
      expect(body).toMatchObject({
        type: 'buy',
        walletId: 'w-inv',
        amount: 120_000,
        note: 'Ghi chú giữ lại',
      });
      expect(body.categoryId).toBeUndefined();
    });

    const postCalls = calls.filter((c) => c.method === 'POST');
    expect(postCalls).toHaveLength(1);
    expect(postCalls[0]!.path).toMatch(/\/api\/me\/personal\/transactions$/);
  }, 15_000);

  it('going back to an everyday wallet restores Chi / Thu with no asset fields', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-inv');
    await finishAmount(user, '100000');

    expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Mua');
    expect(screen.getByTestId('entry-asset-row')).toBeInTheDocument();

    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-vnd'));

    expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Chi');
    expect(screen.getByTestId('entry-tab-income')).toHaveTextContent('Thu');
    expect(screen.queryByTestId('invest-pills')).toBeNull();
    expect(screen.queryByTestId('entry-asset-row')).toBeNull();
    expect(screen.getByTestId('entry-category-row')).toBeInTheDocument();
  });

  it('Chuyển stays a transfer into an investment wallet', async () => {
    const user = userEvent.setup();
    const outEntry: EntryView = {
      id: 'e-tr-out',
      walletId: 'w-vnd',
      type: 'transfer_out',
      amount: 500_000,
      currency: 'VND',
      categoryId: null,
      assetId: null,
      quantity: null,
      transferId: 'tr-1',
      counterpartWalletId: 'w-inv',
      date: '2026-11-18',
      time: null,
      note: null,
      tags: [],
      excludeFromReports: true,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-11-18T08:00:00Z',
    };
    const { calls } = mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
      'POST /api/me/personal/transactions': { entries: [outEntry] },
    });

    renderEntryPage('/entries/new?type=transfer');
    await finishAmount(user, '500000');

    await user.click(screen.getByTestId('entry-to-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-inv'));

    expect(screen.queryByTestId('entry-asset-row')).toBeNull();
    expect(screen.queryByTestId('invest-pills')).toBeNull();

    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      const postCalls = calls.filter(
        (c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/transactions'),
      );
      expect(postCalls).toHaveLength(1);
      expect(postCalls[0]!.body).toMatchObject({
        type: 'transfer',
        fromWalletId: 'w-vnd',
        toWalletId: 'w-inv',
        amountSent: 500_000,
      });
    });
  });

  it('the trade tile is gone for new entries under Phí', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-inv');
    await finishAmount(user, '50000');

    await user.click(screen.getByTestId('invest-pill-other'));
    await openCategorySheet(user);
    await screen.findByTestId('category-picker');

    expect(screen.queryByTestId('category-tile-buy')).toBeNull();
    expect(screen.queryByTestId('category-tile-sell')).toBeNull();
  });

  it('everyday to second everyday wallet keeps category and split', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, secondEverydayWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    renderEntryPage('/entries/new?type=expense');
    await finishAmount(user, '120000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    await pickPeople(user, ['Bình']);

    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-vnd-2'));

    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Ăn uống');
    expect(screen.getByTestId('entry-people')).toHaveTextContent('Bình');
  }, 15_000);

  it('everyday to saving wallet on Thu tab keeps the income category', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, savingWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    renderEntryPage('/entries/new?type=income');
    await finishAmount(user, '5000000');
    await clickCategoryTile(user, 'category-tile-cat-salary');

    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-sav'));

    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Lương');
  });

  it('investment Phí to everyday wallet clears the fee category', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-inv');
    await finishAmount(user, '50000');
    await user.click(screen.getByTestId('invest-pill-other'));
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Phí đầu tư');

    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-vnd'));

    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Chọn danh mục');
    expect(screen.getByTestId('entry-category-row')).not.toHaveTextContent('Phí đầu tư');
  });

  it('continuing an investment draft without category opens the trade form', async () => {
    const user = userEvent.setup();
    writeEntryDraft('expense', {
      primaryExpr: '300000',
      categoryId: null,
      note: 'DCA',
      dateTime: '',
      walletId: 'w-inv',
      chosenPeopleIds: [],
      iAmPartOfThis: true,
      pickedGroupId: null,
    });
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    renderEntryPage('/entries/new?type=expense');
    await user.click(await screen.findByTestId('entry-draft-continue'));
    await closeKeypad(user);

    expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Mua');
    expect(screen.getByTestId('invest-pill-trade')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('entry-asset-row')).toBeInTheDocument();
    expect(screen.queryByTestId('entry-category-row')).toBeNull();
  });

  it('continuing an investment draft with category opens the fee pill and keeps category', async () => {
    const user = userEvent.setup();
    writeEntryDraft('expense', {
      primaryExpr: '50000',
      categoryId: 'cat-inv-fee',
      note: 'Phí giao dịch',
      dateTime: '',
      walletId: 'w-inv',
      chosenPeopleIds: [],
      iAmPartOfThis: true,
      pickedGroupId: null,
    });
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    renderEntryPage('/entries/new?type=expense');
    await user.click(await screen.findByTestId('entry-draft-continue'));
    await closeKeypad(user);

    expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Mua');
    expect(screen.getByTestId('invest-pill-other')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('entry-asset-row')).toBeNull();
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Phí đầu tư');
  });

  it('continuing an everyday draft while investment wallet is selected restores Chi fields, category and people', async () => {
    const user = userEvent.setup();
    writeEntryDraft('expense', {
      primaryExpr: '120000',
      categoryId: 'cat-food',
      note: 'Ăn trưa',
      dateTime: '',
      walletId: 'w-vnd',
      chosenPeopleIds: ['led-b'],
      iAmPartOfThis: true,
      pickedGroupId: null,
    });
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, investmentWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [btcAsset] },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-inv');
    await user.click(await screen.findByTestId('entry-draft-continue'));
    await closeKeypad(user);

    expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Chi');
    expect(screen.getByTestId('entry-tab-income')).toHaveTextContent('Thu');
    expect(screen.queryByTestId('invest-pills')).toBeNull();
    expect(screen.queryByTestId('entry-asset-row')).toBeNull();
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Ăn uống');
    expect(screen.getByTestId('entry-people')).toHaveTextContent('Bình');
  });
});
