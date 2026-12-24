import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type {
  AssetView,
  CategoriesResponse,
  CategoryView,
  ConfirmPlannedInput,
  EntryView,
  InboxItemView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '@cc/web-shared/test/render';
import { InboxItemPanel } from '../InboxItemPanel';
import { canQuickConfirm } from '../quickConfirm';

beforeEach(() => {
  localStorage.clear();
  setLang('vi', false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const vcbWallet: WalletDetailView = {
  id: 'w-vcb',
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

const cashWallet: WalletDetailView = {
  id: 'w-cash',
  name: 'Tiền mặt',
  currency: 'VND',
  balance: 2_000_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 2_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 2_000_000,
  icon: 'wallet',
  sortOrder: 1,
  archived: false,
  entryCount: 2,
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

const moveCat: CategoryView = {
  id: 'cat-move',
  type: 'expense',
  name: 'Di chuyển',
  icon: 'bus',
  parentId: null,
  sortOrder: 1,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, moveCat],
  recentIds: ['cat-food', 'cat-move'],
};

function makeCaptureItem(overrides: Partial<NonNullable<InboxItemView['capture']>> = {}): InboxItemView {
  return {
    id: 'cap-1',
    kind: 'capture',
    ruleId: null,
    dueOn: '2026-11-29',
    draft: null,
    status: 'waiting',
    meta: null,
    createdOn: '2026-11-29',
    waitingDays: 0,
    capture: {
      draft: {
        type: 'expense',
        amount: 85_000,
        currency: 'VND',
        walletId: 'w-vcb',
        categoryId: 'cat-food',
        merchant: 'GRAB*FOOD 8821 HCM',
        occurredAt: '2026-11-29T12:40:00.000Z',
        note: null,
        tags: [],
        ...overrides.draft,
      },
      meta: {
        source: 'VCB',
        templateId: 'tpl-1',
        trusted: true,
        explicitFields: false,
        notPayment: false,
        accountLast4: '1234',
        balance: 9_915_000,
        merchantKey: 'GRAB FOOD',
        clue: { total: 5, categoryId: 'cat-food', byBucket: false },
        needsAmount: false,
        ...overrides.meta,
      },
      hasRaw: overrides.hasRaw ?? true,
      flags: overrides.flags ?? [],
      looksFine: overrides.looksFine ?? true,
    },
  };
}

function renderPanel(item: InboxItemView, onDone?: () => void) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const utils = render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <InboxItemPanel item={item} onDone={onDone} />
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('InboxItemPanel', () => {
  it('shows editable amount, clue line, wallet/category chips, raw message sheet, and confirms with edited values', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    const confirmed: ConfirmPlannedInput[] = [];

    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet, cashWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/inbox/cap-1/raw': {
        text: 'TK 0011****1234 -85,000VND luc 19:40 29/11/2026 GRAB*FOOD 8821 HCM',
      },
      'POST /api/me/personal/planned/cap-1/confirm': (init: RequestInit | undefined) => {
        confirmed.push(JSON.parse(String(init?.body ?? '{}')) as ConfirmPlannedInput);
        return Response.json({ ok: true, transactionId: 'tx-1' });
      },
    });

    renderPanel(makeCaptureItem(), onDone);

    const amountInput = await screen.findByTestId('inbox-panel-amount-input');
    await waitFor(() => {
      expect(amountInput).toHaveValue('85000');
    });

    expect(await screen.findByTestId('capture-clue')).toHaveTextContent(
      '5 lần gần nhất ở GRAB FOOD: Ăn uống',
    );
    expect(screen.getByTestId('inbox-panel-edit')).toHaveAttribute(
      'href',
      '/entries/new?planned=cap-1',
    );

    // Open raw text sheet
    await user.click(screen.getByTestId('capture-raw-link'));
    expect(await screen.findByTestId('capture-raw-text')).toHaveTextContent(
      'TK 0011****1234 -85,000VND luc 19:40 29/11/2026 GRAB*FOOD 8821 HCM',
    );
    await user.keyboard('{Escape}');

    // Edit amount, wallet and category via chips
    await user.clear(amountInput);
    await user.type(amountInput, '90000');

    await user.click(screen.getByTestId('inbox-panel-wallet-chip'));
    await user.click(await screen.findByTestId('wallet-option-w-cash'));

    await user.click(screen.getByTestId('inbox-panel-category-chip'));
    await user.click(await screen.findByTestId('category-tile-cat-move'));

    await user.click(screen.getByTestId('inbox-panel-confirm'));

    await waitFor(() => {
      expect(confirmed).toHaveLength(1);
    });
    expect(confirmed[0]?.entry).toMatchObject({
      type: 'expense',
      walletId: 'w-cash',
      categoryId: 'cat-move',
      amount: 90_000,
      date: '2026-11-29',
      time: '19:40',
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('renders two stacked cards and resolves duplicate inline with same / different', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();

    const api = mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'POST /api/me/personal/inbox/cap-1/resolve': { ok: true },
    });

    const dupItem = makeCaptureItem({
      flags: [{ kind: 'transaction', id: 'tx-existing' }],
      looksFine: false,
    });

    renderPanel(dupItem, onDone);

    expect(await screen.findByTestId('inbox-panel-duplicate-cards')).toBeInTheDocument();
    expect(screen.queryByTestId('inbox-panel-wallet-chip')).not.toBeInTheDocument();
    expect(screen.queryByTestId('inbox-panel-category-chip')).not.toBeInTheDocument();
    expect(screen.getByTestId('inbox-panel-dup-same')).toHaveTextContent('Cùng một khoản');
    expect(screen.getByTestId('inbox-panel-dup-different')).toHaveTextContent('Khác, giữ cả hai');

    await user.click(screen.getByTestId('inbox-panel-dup-same'));

    await waitFor(() => {
      expect(
        api.calls.some(
          (c) =>
            c.method === 'POST' &&
            c.path === '/api/me/personal/inbox/cap-1/resolve' &&
            (c.body as { same?: boolean; matchId?: string })?.same === true &&
            (c.body as { matchId?: string })?.matchId === 'tx-existing',
        ),
      ).toBe(true);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('shows Turmeric foreign-currency estimate and pre-fills VND from the wallet recent entry', async () => {
    const prevFxEntry: EntryView = {
      id: 'tx-prev-usd',
      walletId: 'w-vcb',
      type: 'expense',
      amount: 250_000,
      currency: 'VND',
      categoryId: 'cat-food',
      transferId: null,
      counterpartWalletId: null,
      date: '2026-11-20',
      time: '10:00',
      note: 'Netflix · 10.00 USD',
      tags: [],
      excludeFromReports: false,
      source: 'capture',
      beforeStart: false,
      createdAt: '2026-11-20T03:00:00.000Z',
    };

    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/transactions': {
        rows: [{ kind: 'entry', entry: prevFxEntry }],
        totals: [],
      },
    });

    const usdItem = makeCaptureItem({
      draft: {
        type: 'expense',
        amount: 1250,
        currency: 'USD',
        walletId: 'w-vcb',
        categoryId: 'cat-food',
        merchant: 'Spotify',
        occurredAt: '2026-11-29T12:40:00.000Z',
        note: null,
        tags: [],
      },
      looksFine: false,
    });

    renderPanel(usdItem);

    const fxNote = await screen.findByTestId('capture-fx-estimate');
    expect(fxNote).toHaveTextContent('12.50 USD');

    const amountInput = await screen.findByTestId('inbox-panel-amount-input');
    await waitFor(() => {
      expect(amountInput).toHaveValue('312500');
    });
  });

  it('lets user pick an asset and enter quantity to confirm a buy capture on an investment wallet', async () => {
    const user = userEvent.setup();
    const onDone = vi.fn();
    const confirmed: ConfirmPlannedInput[] = [];

    const ssiWallet: WalletDetailView = {
      ...vcbWallet,
      id: 'w-ssi',
      name: 'SSI',
      isDefault: false,
      kind: 'investment',
      sortOrder: 2,
    };
    const vcbStock: AssetView = {
      id: 'asset-vcb',
      name: 'VCB',
      unit: 'cp',
      groupName: 'Cổ phiếu',
      decimals: 0,
      hidden: false,
      sortOrder: 0,
      entryCount: 1,
    };

    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet, ssiWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [vcbStock] },
      'POST /api/me/personal/planned/cap-buy/confirm': (init: RequestInit | undefined) => {
        confirmed.push(JSON.parse(String(init?.body ?? '{}')) as ConfirmPlannedInput);
        return Response.json({ ok: true, transactionId: 'tx-buy-1' });
      },
    });

    const buyItem: InboxItemView = {
      ...makeCaptureItem({
        draft: {
          type: 'buy',
          amount: 9_000_000,
          currency: 'VND',
          walletId: 'w-ssi',
          categoryId: null,
          assetId: null,
          quantity: null,
          merchant: 'Mua VCB',
          occurredAt: '2026-11-29T02:30:00.000Z',
          note: null,
          tags: ['import'],
        },
        meta: {
          source: 'sheet',
          templateId: null,
          trusted: true,
          explicitFields: true,
          notPayment: false,
          accountLast4: null,
          balance: null,
          merchantKey: null,
          clue: null,
          needsAmount: false,
          importId: 'imp-1',
          sheet: { wallet: 'SSI', toWallet: null, category: null, asset: 'VCB' },
        },
        looksFine: false,
      }),
      id: 'cap-buy',
    };

    renderPanel(buyItem, onDone);

    const confirmBtn = await screen.findByTestId('inbox-panel-confirm');
    expect(confirmBtn).toBeDisabled();

    await user.click(screen.getByTestId('inbox-panel-asset-chip'));
    await user.click(await screen.findByTestId('asset-option-asset-vcb'));

    const qtyInput = screen.getByTestId('inbox-panel-quantity-input');
    await user.type(qtyInput, '100');

    await waitFor(() => {
      expect(confirmBtn).toBeEnabled();
    });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(confirmed).toHaveLength(1);
    });
    expect(confirmed[0]?.entry).toMatchObject({
      type: 'buy',
      walletId: 'w-ssi',
      assetId: 'asset-vcb',
      quantity: 100,
      amount: 9_000_000,
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('lets user promote an imported expense on an investment wallet to a buy trade via Asset chip', async () => {
    const user = userEvent.setup();
    const confirmed: ConfirmPlannedInput[] = [];

    const ssiWallet: WalletDetailView = {
      ...vcbWallet,
      id: 'w-ssi',
      name: 'SSI',
      isDefault: false,
      kind: 'investment',
      sortOrder: 2,
    };
    const etfAsset: AssetView = {
      id: 'asset-etf',
      name: 'E1VFVN30',
      unit: 'CCQ',
      groupName: 'Quỹ',
      decimals: 2,
      hidden: false,
      sortOrder: 0,
      entryCount: 0,
    };

    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet, ssiWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [etfAsset] },
      'POST /api/me/personal/planned/cap-inv-exp/confirm': (init: RequestInit | undefined) => {
        confirmed.push(JSON.parse(String(init?.body ?? '{}')) as ConfirmPlannedInput);
        return Response.json({ ok: true, transactionId: 'tx-buy-2' });
      },
    });

    const expOnInvestment: InboxItemView = {
      ...makeCaptureItem({
        draft: {
          type: 'expense',
          amount: 2_500_000,
          currency: 'VND',
          walletId: 'w-ssi',
          categoryId: null,
          merchant: 'Mua chứng chỉ quỹ',
          occurredAt: '2026-11-29T02:30:00.000Z',
          note: null,
          tags: ['import'],
        },
        looksFine: false,
      }),
      id: 'cap-inv-exp',
    };

    renderPanel(expOnInvestment);

    await user.click(await screen.findByTestId('inbox-panel-asset-chip'));
    await user.click(await screen.findByTestId('asset-option-asset-etf'));

    const qtyInput = await screen.findByTestId('inbox-panel-quantity-input');
    await user.type(qtyInput, '10.5');

    const confirmBtn = screen.getByTestId('inbox-panel-confirm');
    await waitFor(() => {
      expect(confirmBtn).toBeEnabled();
    });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(confirmed).toHaveLength(1);
    });
    expect(confirmed[0]?.entry).toMatchObject({
      type: 'buy',
      walletId: 'w-ssi',
      assetId: 'asset-etf',
      quantity: 1050,
      amount: 2_500_000,
    });
  });

  it('lets user pick destination wallet and confirm a transfer capture', async () => {
    const user = userEvent.setup();
    const confirmed: ConfirmPlannedInput[] = [];

    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet, cashWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/planned/cap-tr/confirm': (init: RequestInit | undefined) => {
        confirmed.push(JSON.parse(String(init?.body ?? '{}')) as ConfirmPlannedInput);
        return Response.json({ ok: true, transactionId: 'tx-tr-1' });
      },
    });

    const transferItem: InboxItemView = {
      ...makeCaptureItem({
        draft: {
          type: 'transfer',
          amount: 1_000_000,
          currency: 'VND',
          walletId: 'w-vcb',
          toWalletId: null,
          categoryId: null,
          merchant: 'Rút tiền mặt',
          occurredAt: '2026-11-29T02:30:00.000Z',
          note: null,
          tags: ['import'],
        },
        looksFine: false,
      }),
      id: 'cap-tr',
    };

    renderPanel(transferItem);

    const confirmBtn = await screen.findByTestId('inbox-panel-confirm');
    expect(confirmBtn).toBeDisabled();

    await user.click(screen.getByTestId('inbox-panel-to-wallet-chip'));
    await user.click(await screen.findByTestId('wallet-option-w-cash'));

    await waitFor(() => {
      expect(confirmBtn).toBeEnabled();
    });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(confirmed).toHaveLength(1);
    });
    expect(confirmed[0]?.entry).toMatchObject({
      type: 'transfer',
      fromWalletId: 'w-vcb',
      toWalletId: 'w-cash',
      amountSent: 1_000_000,
    });
  });

  it('canQuickConfirm supports valid buy/sell/transfer captures and blocks incomplete ones', () => {
    const ssiWallet: WalletDetailView = {
      ...vcbWallet,
      id: 'w-ssi',
      name: 'SSI',
      kind: 'investment',
    };
    const walletsById = new Map<string, WalletDetailView>([
      [vcbWallet.id, vcbWallet],
      [cashWallet.id, cashWallet],
      [ssiWallet.id, ssiWallet],
    ]);

    const validBuy = makeCaptureItem({
      draft: {
        type: 'buy',
        amount: 5_000_000,
        currency: 'VND',
        walletId: 'w-ssi',
        categoryId: null,
        assetId: 'asset-vcb',
        quantity: 100,
        merchant: 'Mua VCB',
        occurredAt: '2026-11-29T02:30:00.000Z',
        note: null,
        tags: ['import'],
      },
    });
    const buyMissingAsset = makeCaptureItem({
      draft: { ...validBuy.capture!.draft, assetId: null },
    });
    const buyWrongWallet = makeCaptureItem({
      draft: { ...validBuy.capture!.draft, walletId: 'w-vcb' },
    });
    const validTransfer = makeCaptureItem({
      draft: {
        type: 'transfer',
        amount: 500_000,
        currency: 'VND',
        walletId: 'w-vcb',
        toWalletId: 'w-cash',
        categoryId: null,
        merchant: 'Chuyển tiền',
        occurredAt: '2026-11-29T02:30:00.000Z',
        note: null,
        tags: ['import'],
      },
    });
    const transferNoDest = makeCaptureItem({
      draft: { ...validTransfer.capture!.draft, toWalletId: null },
    });

    expect(canQuickConfirm(validBuy, walletsById)).toBe(true);
    expect(canQuickConfirm(buyMissingAsset, walletsById)).toBe(false);
    expect(canQuickConfirm(buyWrongWallet, walletsById)).toBe(false);
    expect(canQuickConfirm(validTransfer, walletsById)).toBe(true);
    expect(canQuickConfirm(transferNoDest, walletsById)).toBe(false);
  });
});
