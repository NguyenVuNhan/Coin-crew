import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { openCategorySheet } from '../../test/entry';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  EntryInput,
  EntryView,
  FxLastRatesResponse,
  InboxItemView,
  InboxResponse,
  PairRateResponse,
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

const cnyWallet: WalletDetailView = {
  id: 'w-cny',
  name: 'Alipay',
  currency: 'CNY',
  balance: 50_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 50_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: null,
  icon: 'wallet',
  sortOrder: 1,
  archived: false,
  entryCount: 1,
};

const usdWallet: WalletDetailView = {
  id: 'w-usd',
  name: 'USD Card',
  currency: 'USD',
  balance: 100_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 100_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: null,
  icon: 'card',
  sortOrder: 2,
  archived: false,
  entryCount: 1,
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

const emptyLastRates: FxLastRatesResponse = {
  to: 'VND',
  used: [],
  rates: {},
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

function makeForeignEntry(overrides?: Partial<EntryView>): EntryView {
  return {
    id: 'tx-fx-1',
    type: 'expense',
    walletId: 'w-vnd',
    counterpartWalletId: null,
    transferId: null,
    amount: 432_000,
    currency: 'VND',
    categoryId: 'cat-food',
    assetId: null,
    quantity: null,
    date: '2026-12-02',
    time: '19:30',
    note: 'Lẩu Tứ Xuyên',
    tags: [],
    excludeFromReports: false,
    source: 'manual',
    ruleId: null,
    beforeStart: false,
    fx: {
      currency: 'CNY',
      amount: 12_000,
      rate: 3600,
      rateMode: 'rate',
      rateSource: 'manual',
    },
    createdAt: '2026-12-02T12:30:00Z',
    ...overrides,
  };
}

function makeCaptureItem(): InboxItemView {
  return {
    id: 'cap-cny-1',
    kind: 'capture',
    ruleId: null,
    dueOn: '2026-12-02',
    draft: null,
    status: 'waiting',
    meta: null,
    createdOn: '2026-12-02',
    waitingDays: 0,
    capture: {
      draft: {
        type: 'expense',
        amount: 12_000,
        currency: 'CNY',
        walletId: 'w-vnd',
        categoryId: 'cat-food',
        merchant: 'Haidilao',
        occurredAt: '2026-12-02T12:00:00.000Z',
        note: null,
        tags: [],
      },
      meta: {
        source: 'VCB',
        templateId: 'tpl-1',
        trusted: true,
        explicitFields: false,
        notPayment: false,
        accountLast4: '1234',
        balance: null,
        merchantKey: 'HAIDILAO',
        clue: { total: 1, categoryId: 'cat-food', byBucket: false },
        needsAmount: true,
      },
      hasRaw: false,
      flags: [],
      looksFine: false,
    },
  };
}

function makeInbox(items: InboxItemView[]): InboxResponse {
  return {
    days: items.length > 0 ? [{ date: items[0]!.dueOn, items, fineCount: 0 }] : [],
    dismissed: [],
    notPayment: [],
    oldestWaitingDays: 0,
  };
}

function baseMocks(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets: [vndWallet, cnyWallet, usdWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/budgets/progress': { rows: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/planned': { items: [] },
    'GET /api/me/personal/fx/last-rates': emptyLastRates,
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    ...extra,
  };
}

function renderEntryPage(initialPath: string, state?: unknown) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const [pathname, search] = initialPath.split('?');
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={[
            '/so-chi-tieu',
            { pathname: pathname!, search: search ? `?${search}` : '', state },
          ]}
          initialIndex={1}
        >
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/entries/:id/edit" element={<EntryPage />} />
              <Route path="/inbox" element={<div data-testid="inbox-page">Inbox</div>} />
              <Route path="/so-chi-tieu" element={<div data-testid="book-page">Book</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

describe('EntryPage foreign currency (FX)', () => {
  it('picks CNY, enters 120, applies rate 3600, and saves converted amount + fx', async () => {
    const user = userEvent.setup();
    let savedBody: EntryInput | null = null;

    mockApi(
      baseMocks({
        'GET /api/me/personal/exchange-rate': {
          from: 'CNY',
          to: 'VND',
          rate: null,
          fetchedAt: null,
          source: 'unavailable',
          stale: false,
        } satisfies PairRateResponse,
        'POST /api/me/personal/transactions': (init?: RequestInit) => {
          savedBody = JSON.parse(String(init?.body)) as EntryInput;
          return { entries: [makeForeignEntry()] };
        },
      }),
    );

    renderEntryPage('/entries/new');

    const trigger = await screen.findByTestId('amount-currency-trigger');
    await user.click(trigger);

    const search = await screen.findByTestId('currency-picker-search');
    await user.type(search, 'CNY');
    await user.click(await screen.findByTestId('currency-option-CNY'));

    const rateInput = await screen.findByTestId('fx-unit-rate-input');
    await user.clear(rateInput);
    await user.type(rateInput, '3600');
    // The apply button sits in the sheet footer, outside the form it submits.
    await user.click(screen.getByRole('button', { name: /dùng tỷ giá/i }));

    const amountInput = screen.getByTestId('amount-input');
    await user.type(amountInput, '120');

    expect(await screen.findByTestId('fx-rate-strip')).toHaveTextContent('432.000');

    await openCategorySheet(user);
    await user.click(await screen.findByRole('button', { name: 'Ăn uống' }));
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(savedBody).not.toBeNull();
    });
    expect(savedBody).toMatchObject({
      type: 'expense',
      walletId: 'w-vnd',
      amount: 432_000,
      fx: {
        currency: 'CNY',
        amount: 12_000,
        rate: 3600,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
  });

  it('shows currency pill trigger on touch devices (keypad path)', async () => {
    mockPointerMatchMedia(false);
    mockApi(baseMocks());

    renderEntryPage('/entries/new');

    const trigger = await screen.findByTestId('amount-currency-trigger');
    expect(trigger).toBeInTheDocument();
  });

  it('prefills foreign entry in edit mode showing ¥120 and FxRateStrip', async () => {
    const existing = makeForeignEntry();
    mockApi(baseMocks());

    renderEntryPage('/entries/tx-fx-1/edit', { entry: existing });

    const amountInput = await screen.findByTestId('amount-input');
    expect(amountInput).toHaveValue('120,00');
    expect(screen.getByTestId('amount-currency-trigger')).toHaveTextContent('CNY');
    const strip = screen.getByTestId('fx-rate-strip');
    expect(strip).toHaveTextContent('432.000');
  });

  it('drops fx and saves plain CNY entry when switching wallet to a CNY wallet in edit mode', async () => {
    const user = userEvent.setup();
    const existing = makeForeignEntry();
    let patchedBody: Record<string, unknown> | null = null;

    mockApi(
      baseMocks({
        'PATCH /api/me/personal/transactions/tx-fx-1': (init?: RequestInit) => {
          patchedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return {
            entries: [
              { ...existing, walletId: 'w-cny', amount: 12_000, currency: 'CNY', fx: undefined },
            ],
          };
        },
      }),
    );

    renderEntryPage('/entries/tx-fx-1/edit', { entry: existing });

    await screen.findByTestId('fx-rate-strip');
    await user.click(screen.getByTestId('entry-wallet-row'));
    const sheet = await screen.findByRole('dialog');
    await user.click(within(sheet).getByText('Alipay'));

    await waitFor(() => {
      expect(screen.queryByTestId('fx-rate-strip')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('amount-input')).toHaveValue('120,00');

    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(patchedBody).not.toBeNull();
    });
    expect(patchedBody).toMatchObject({
      walletId: 'w-cny',
      amount: 12_000,
    });
    expect(patchedBody).not.toHaveProperty('fx');
  });

  it('keeps foreign amount, clears rate, and opens rate step when switching to another currency wallet', async () => {
    const user = userEvent.setup();
    const existing = makeForeignEntry();

    mockApi(
      baseMocks({
        'GET /api/me/personal/exchange-rate': {
          from: 'CNY',
          to: 'USD',
          rate: 0.13843,
          fetchedAt: '2026-12-02T12:00:00Z',
          source: 'online',
          stale: false,
        } satisfies PairRateResponse,
      }),
    );

    renderEntryPage('/entries/tx-fx-1/edit', { entry: existing });

    await screen.findByTestId('fx-rate-strip');
    await user.click(screen.getByTestId('entry-wallet-row'));
    const walletSheet = await screen.findByRole('dialog');
    await user.click(within(walletSheet).getByText('USD Card'));

    // Rate step opens automatically for CNY -> USD
    expect(await screen.findByTestId('fx-unit-rate-input')).toBeInTheDocument();
    expect(screen.getByTestId('amount-input')).toHaveValue('120,00');
  });

  it('prefills foreign capture draft CNY 120 into VND wallet with rate step open and unchanged note', async () => {
    const cap = makeCaptureItem();

    mockApi(
      baseMocks({
        'GET /api/me/personal/inbox': makeInbox([cap]),
        'GET /api/me/personal/exchange-rate': {
          from: 'CNY',
          to: 'VND',
          rate: 3600,
          fetchedAt: '2026-12-02T12:00:00Z',
          source: 'online',
          stale: false,
        } satisfies PairRateResponse,
      }),
    );

    renderEntryPage('/entries/new?planned=cap-cny-1');

    // Rate step opens automatically
    expect(await screen.findByTestId('fx-unit-rate-input')).toBeInTheDocument();
    expect(screen.getByTestId('amount-input')).toHaveValue('120,00');
    expect(screen.getByTestId('entry-note-input')).toHaveValue('Haidilao');
    expect(screen.queryByTestId('capture-fx-estimate')).not.toBeInTheDocument();
  });

  it('hides currency button when Repeat is turned on and converts foreign amount to wallet currency', async () => {
    const user = userEvent.setup();

    mockApi(
      baseMocks({
        'GET /api/me/personal/exchange-rate': {
          from: 'CNY',
          to: 'VND',
          rate: null,
          fetchedAt: null,
          source: 'unavailable',
          stale: false,
        } satisfies PairRateResponse,
      }),
    );

    renderEntryPage('/entries/new');

    // Set foreign currency CNY 120 @ 3600 = 432000 VND
    await user.click(await screen.findByTestId('amount-currency-trigger'));
    await user.type(await screen.findByTestId('currency-picker-search'), 'CNY');
    await user.click(await screen.findByTestId('currency-option-CNY'));
    await user.type(await screen.findByTestId('fx-unit-rate-input'), '3600');
    await user.click(screen.getByRole('button', { name: /dùng tỷ giá/i }));
    await user.type(screen.getByTestId('amount-input'), '120');

    expect(await screen.findByTestId('fx-rate-strip')).toBeInTheDocument();

    // Turn Repeat on
    await user.click(screen.getByTestId('entry-repeat'));
    const sheet = await screen.findByRole('dialog');
    await user.click(within(sheet).getByTestId('repeat-option-month'));

    await waitFor(() => {
      expect(screen.queryByTestId('amount-currency-trigger')).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId('fx-rate-strip')).not.toBeInTheDocument();
    expect(screen.getByTestId('amount-input')).toHaveValue('432.000');
  });

  it('hides currency button in transfer mode', async () => {
    mockApi(baseMocks());

    renderEntryPage('/entries/new?type=transfer');

    await screen.findByTestId('amount-input');
    expect(screen.queryByTestId('amount-currency-trigger')).not.toBeInTheDocument();
  });

  it('blocks save with validation error when foreign rate is missing', async () => {
    const user = userEvent.setup();
    const existing = makeForeignEntry();
    let patchCalled = false;

    mockApi(
      baseMocks({
        'GET /api/me/personal/exchange-rate': {
          from: 'CNY',
          to: 'USD',
          rate: null,
          fetchedAt: null,
          source: 'unavailable',
          stale: false,
        } satisfies PairRateResponse,
        'PATCH /api/me/personal/transactions/tx-fx-1': () => {
          patchCalled = true;
          return { entries: [existing] };
        },
      }),
    );

    renderEntryPage('/entries/tx-fx-1/edit', { entry: existing });

    await screen.findByTestId('fx-rate-strip');
    // Switch wallet to USD -> clears rate and opens rate sheet
    await user.click(screen.getByTestId('entry-wallet-row'));
    const walletSheet = await screen.findByRole('dialog');
    await user.click(within(walletSheet).getByText('USD Card'));

    await screen.findByTestId('fx-unit-rate-input');
    // Dismiss sheet without applying a rate
    await user.keyboard('{Escape}');

    await user.click(screen.getByTestId('entry-save-btn'));

    // The save is refused with a reason and the rate step opens so the rate can be entered.
    expect(await screen.findByTestId('fx-unit-rate-input')).toBeInTheDocument();
    expect(patchCalled).toBe(false);
  });

  it('preserves lockedTargetTotal for rateMode=total in edit mode and saves exact bank total', async () => {
    const user = userEvent.setup();
    const totalEntry = makeForeignEntry({
      amount: 668_450,
      fx: {
        currency: 'CNY',
        amount: 18_500,
        rate: 3613.2432,
        rateMode: 'total',
        rateSource: 'manual',
      },
    });
    let patchedBody: Record<string, unknown> | null = null;

    mockApi(
      baseMocks({
        'PATCH /api/me/personal/transactions/tx-fx-1': (init?: RequestInit) => {
          patchedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return { entries: [totalEntry] };
        },
      }),
    );

    renderEntryPage('/entries/tx-fx-1/edit', { entry: totalEntry });

    const strip = await screen.findByTestId('fx-rate-strip');
    expect(strip).toHaveTextContent('668.450');
    expect(screen.getByTestId('amount-input')).toHaveValue('185,00');

    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(patchedBody).not.toBeNull();
    });
    expect(patchedBody).toMatchObject({
      amount: 668_450,
      fx: {
        currency: 'CNY',
        amount: 18_500,
        rate: 3613.2432,
        rateMode: 'total',
        rateSource: 'manual',
      },
    });
  });
});
