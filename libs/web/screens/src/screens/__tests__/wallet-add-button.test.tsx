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
  WalletDetailView,
} from '@cc/core';
import { DIVIDEND_CATEGORY_KEY, INVESTMENT_FEE_CATEGORY_KEY } from '@cc/core';
import { readLastWallet, writeLastWallet } from '@cc/web-data-access/personalMoney';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { finishAmount, openCategorySheet } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { WalletScreen } from '../WalletScreen';
import { EntryPage } from '../EntryPage';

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

const archivedWallet: WalletDetailView = {
  id: 'w-arch',
  name: 'Ví cũ',
  currency: 'VND',
  balance: 0,
  isDefault: false,
  kind: 'everyday',
  startAmount: 0,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 0,
  icon: null,
  sortOrder: 3,
  archived: true,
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
  quantity: 150_000_000,
  cost: 30_000_000,
  costVnd: 30_000_000,
};

function renderWalletAt(path: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <NavHistoryProvider>
            <Routes>
              <Route path="/wallets/:id" element={<WalletScreen />} />
              <Route path="/entries/new" element={<div>new entry</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

function renderEntryAt(path: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <NavHistoryProvider>
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/trips" element={<div data-testid="trips-page">trips</div>} />
            </Routes>
            <UndoSnackbarHost />
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

function walletRoutes(wallets = [everydayWallet, investmentWallet, savingWallet, archivedWallet]) {
  return {
    'GET /api/me': { user: { id: 'u1', name: 'An', consentAt: '2026-01-01' }, personalArea: true },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [btcAsset] },
    'GET /api/me/personal/holdings': { holdings: [btcHolding] },
    'GET /api/me/personal/deposits': { deposits: [] },
    'GET /api/me/personal/reservations': { reservations: [], wallets: [], lots: [] },
    'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
    'GET /api/me/personal/transactions': { rows: [], groupRows: [], total: 0 },
  };
}

function entryRoutes(wallets = [everydayWallet, investmentWallet, savingWallet]) {
  return {
    'GET /api/me': { user: { id: 'u1', name: 'An', consentAt: '2026-01-01' }, personalArea: true },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [btcAsset] },
    'GET /api/me/personal/holdings': { holdings: [btcHolding] },
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/loans': { loans: [] },
    'GET /api/me/personal/reservations': { reservations: [], wallets: [], lots: [] },
    'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
    'GET /api/me/personal/transactions': { rows: [], groupRows: [], total: 0 },
    'GET /api/me/personal/fx-rates': { rates: {} },
    'GET /api/me/ledger': { ledger: null },
    'GET /api/me/groups': { groups: [] },
  };
}

describe('WalletScreen + button', () => {
  it.each([
    ['investment', '/wallets/w-inv', '/entries/new?type=expense&wallet=w-inv'],
    ['saving', '/wallets/w-sav', '/entries/new?type=expense&wallet=w-sav'],
    ['everyday', '/wallets/w-vnd', '/entries/new?type=expense&wallet=w-vnd'],
  ])('on %s wallet: hides quick-add and links + to that wallet', async (_kind, path, expectedHref) => {
    mockApi(walletRoutes());
    renderWalletAt(path);

    await screen.findByTestId('wallet-see-all');
    expect(screen.queryByTestId('wallet-quick-add')).not.toBeInTheDocument();

    const addLinks = screen.getAllByTestId('nav-add');
    expect(addLinks.length).toBeGreaterThan(0);
    for (const link of addLinks) {
      expect(link).toHaveAttribute('href', expectedHref);
    }
  });

  it('keeps the wallet when + is tapped before the wallet has loaded', async () => {
    mockApi({ ...walletRoutes(), 'GET /api/me/personal/wallets': () => new Promise<Response>(() => {}) });
    renderWalletAt('/wallets/w-sav');
    await waitFor(() => expect(screen.getAllByTestId('nav-add')[0]).toHaveAttribute(
      'href',
      '/entries/new?type=expense&wallet=w-sav',
    ));
  });

  it('on an archived wallet: hides quick-add and links + without wallet preset', async () => {
    mockApi(walletRoutes());
    renderWalletAt('/wallets/w-arch');

    await screen.findByTestId('wallet-see-all');
    expect(screen.queryByTestId('wallet-quick-add')).not.toBeInTheDocument();

    const addLinks = screen.getAllByTestId('nav-add');
    expect(addLinks.length).toBeGreaterThan(0);
    for (const link of addLinks) {
      expect(link).toHaveAttribute('href', '/entries/new?type=expense');
    }
  });
});

describe('last wallet stays everyday', () => {
  it('saving a trade keeps readLastWallet() on w-vnd', async () => {
    writeLastWallet('w-vnd');
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...entryRoutes(),
      'POST /api/me/personal/transactions': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const entry: EntryView = {
          id: 'tx-trade',
          type: 'buy',
          walletId: String(body.walletId),
          amount: Number(body.amount),
          date: String(body.date),
          time: null,
          note: null,
          categoryId: null,
          tags: [],
          excludeFromReports: false,
          assetId: String(body.assetId),
          quantity: Number(body.quantity),
          createdAt: '2026-12-23T10:00:00Z',
          currency: 'VND',
          transferId: null,
          counterpartWalletId: null,
          source: 'manual',
          beforeStart: false,
        };
        return Response.json({ entries: [entry] }, { status: 201 });
      },
    });

    renderEntryAt('/entries/new?type=expense&wallet=w-inv');
    await screen.findByTestId('entry-wallet-row');
    await finishAmount(user, '500000');
    await user.click(await screen.findByTestId('entry-asset-row'));
    await user.click(await screen.findByTestId('asset-option-asset-btc'));
    await user.type(screen.getByTestId('entry-quantity'), '0,01');
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/personal/transactions')).toBe(true);
    });
    expect(readLastWallet()).toBe('w-vnd');
  });

  it('saving a fee keeps readLastWallet() on w-vnd', async () => {
    writeLastWallet('w-vnd');
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...entryRoutes(),
      'POST /api/me/personal/transactions': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const entry: EntryView = {
          id: 'tx-fee',
          type: 'expense',
          walletId: String(body.walletId),
          amount: Number(body.amount),
          date: String(body.date),
          time: null,
          note: null,
          categoryId: String(body.categoryId),
          tags: [],
          excludeFromReports: false,
          createdAt: '2026-12-23T10:00:00Z',
          currency: 'VND',
          transferId: null,
          counterpartWalletId: null,
          source: 'manual',
          beforeStart: false,
        };
        return Response.json({ entries: [entry] }, { status: 201 });
      },
    });

    renderEntryAt('/entries/new?type=expense&wallet=w-inv');
    await screen.findByTestId('entry-wallet-row');
    await finishAmount(user, '50000');
    await user.click(await screen.findByTestId('invest-pill-other'));
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/personal/transactions')).toBe(true);
    });
    expect(readLastWallet()).toBe('w-vnd');
  });

  it('saving a dividend keeps readLastWallet() on w-vnd', async () => {
    writeLastWallet('w-vnd');
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...entryRoutes(),
      'POST /api/me/personal/transactions': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const entry: EntryView = {
          id: 'tx-div',
          type: 'income',
          walletId: String(body.walletId),
          amount: Number(body.amount),
          date: String(body.date),
          time: null,
          note: null,
          categoryId: String(body.categoryId),
          tags: [],
          excludeFromReports: false,
          createdAt: '2026-12-23T10:00:00Z',
          currency: 'VND',
          transferId: null,
          counterpartWalletId: null,
          source: 'manual',
          beforeStart: false,
        };
        return Response.json({ entries: [entry] }, { status: 201 });
      },
    });

    renderEntryAt('/entries/new?type=income&wallet=w-inv');
    await screen.findByTestId('entry-wallet-row');
    await finishAmount(user, '100000');
    await user.click(await screen.findByTestId('invest-pill-other'));
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/personal/transactions')).toBe(true);
    });
    expect(readLastWallet()).toBe('w-vnd');
  });

  it('saving income in a saving wallet keeps readLastWallet() on w-vnd', async () => {
    writeLastWallet('w-vnd');
    const user = userEvent.setup();
    const { calls } = mockApi({
      ...entryRoutes(),
      'POST /api/me/personal/transactions': (init: RequestInit | undefined) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        const entry: EntryView = {
          id: 'tx-sav-inc',
          type: 'income',
          walletId: String(body.walletId),
          amount: Number(body.amount),
          date: String(body.date),
          time: null,
          note: null,
          categoryId: body.categoryId ? String(body.categoryId) : null,
          tags: [],
          excludeFromReports: false,
          createdAt: '2026-12-23T10:00:00Z',
          currency: 'VND',
          transferId: null,
          counterpartWalletId: null,
          source: 'manual',
          beforeStart: false,
        };
        return Response.json({ entries: [entry] }, { status: 201 });
      },
    });

    renderEntryAt('/entries/new?type=income&wallet=w-sav');
    await screen.findByTestId('entry-wallet-row');
    await finishAmount(user, '200000');
    await openCategorySheet(user);
    await user.click(await screen.findByTestId('category-tile-cat-salary'));
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/personal/transactions')).toBe(true);
    });
    expect(readLastWallet()).toBe('w-vnd');
  });

  it('with stored last wallet w-inv, /entries/new?type=expense opens on the default everyday wallet', async () => {
    writeLastWallet('w-inv');
    mockApi(entryRoutes());

    renderEntryAt('/entries/new?type=expense');
    await waitFor(() => {
      expect(screen.getByTestId('entry-wallet-row')).toHaveTextContent('Tiền mặt');
    });
    expect(screen.queryByTestId('entry-asset-row')).not.toBeInTheDocument();
  });

  it('with stored last wallet w-inv and a saving default, opens on the first everyday wallet', async () => {
    writeLastWallet('w-inv');
    mockApi(
      entryRoutes([
        { ...savingWallet, isDefault: true, sortOrder: 0 },
        { ...investmentWallet, sortOrder: 1 },
        { ...everydayWallet, isDefault: false, sortOrder: 2 },
      ]),
    );

    renderEntryAt('/entries/new?type=expense');
    await waitFor(() => {
      expect(screen.getByTestId('entry-wallet-row')).toHaveTextContent('Tiền mặt');
    });
  });

  it('/entries/new?type=expense&wallet=w-inv still opens on w-inv', async () => {
    writeLastWallet('w-vnd');
    mockApi(entryRoutes());

    renderEntryAt('/entries/new?type=expense&wallet=w-inv');
    await waitFor(() => {
      expect(screen.getByTestId('entry-wallet-row')).toHaveTextContent('Binance');
    });
    expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Mua');
    expect(screen.getByTestId('entry-tab-income')).toHaveTextContent('Bán');
  });
});
