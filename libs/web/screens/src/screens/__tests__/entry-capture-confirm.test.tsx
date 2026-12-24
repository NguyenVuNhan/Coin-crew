import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clickCategoryTile, openCategorySheet } from '../../test/entry';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  ConfirmPlannedInput,
  EntryView,
  InboxItemView,
  InboxResponse,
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

function makeCaptureItem(
  overrides: Partial<NonNullable<InboxItemView['capture']>> & { id?: string; dueOn?: string } = {},
): InboxItemView {
  const id = overrides.id ?? 'cap-1';
  const dueOn = overrides.dueOn ?? '2026-11-29';
  return {
    id,
    kind: 'capture',
    ruleId: null,
    dueOn,
    draft: null,
    status: 'waiting',
    meta: null,
    createdOn: dueOn,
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

function makeInbox(items: InboxItemView[]): InboxResponse {
  return {
    days: items.length > 0 ? [{ date: items[0]!.dueOn, items, fineCount: 1 }] : [],
    dismissed: [],
    notPayment: [],
    oldestWaitingDays: 0,
  };
}

function baseMocks(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/budgets/progress': { rows: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/planned': { items: [] },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    ...extra,
  };
}

function renderEntryRoute(route: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/inbox', route]} initialIndex={1}>
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/inbox" element={<div data-testid="inbox-route">Inbox</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

describe('EntryPage — capture confirm & dismissed match', () => {
  it('pre-fills all fields for a capture item and posts confirm with the edited category', async () => {
    const user = userEvent.setup();
    const confirmedPayloads: ConfirmPlannedInput[] = [];
    const item = makeCaptureItem();

    mockApi(
      baseMocks({
        'GET /api/me/personal/inbox': makeInbox([item]),
        'POST /api/me/personal/planned/cap-1/confirm': (init: RequestInit | undefined) => {
          confirmedPayloads.push(JSON.parse(String(init?.body ?? '{}')) as ConfirmPlannedInput);
          return Response.json({ ok: true, transactionId: 'tx-cap-1' });
        },
      }),
    );

    renderEntryRoute('/entries/new?planned=cap-1');

    const amountInput = await screen.findByTestId('amount-input');
    await waitFor(() => {
      expect(amountInput).toHaveValue('85.000');
    });

    expect(screen.getByTestId('entry-note-input')).toHaveValue('GRAB*FOOD 8821 HCM');
    expect(screen.getByTestId('entry-wallet-row')).toHaveTextContent('VCB');
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Ăn uống');
    expect(screen.getByTestId('entry-save-btn')).toHaveTextContent('Xác nhận');

    // Change category and confirm
    await clickCategoryTile(user, 'category-tile-cat-move');
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(confirmedPayloads).toHaveLength(1);
    });
    expect(confirmedPayloads[0]?.entry).toMatchObject({
      type: 'expense',
      walletId: 'w-vcb',
      categoryId: 'cat-move',
      amount: 85_000,
      date: '2026-11-29',
      time: '19:40',
      note: 'GRAB*FOOD 8821 HCM',
    });

    expect(await screen.findByTestId('inbox-route')).toBeInTheDocument();
  });

  it('shows the clue line text and opens the raw message sheet', async () => {
    const user = userEvent.setup();
    const item = makeCaptureItem();

    mockApi(
      baseMocks({
        'GET /api/me/personal/inbox': makeInbox([item]),
        'GET /api/me/personal/inbox/cap-1/raw': {
          text: 'TK 0011****1234 -85,000VND luc 19:40 29/11/2026 GRAB*FOOD 8821 HCM',
        },
      }),
    );

    renderEntryRoute('/entries/new?planned=cap-1');

    expect(await screen.findByTestId('capture-clue')).toHaveTextContent(
      '5 lần gần nhất ở GRAB FOOD: Ăn uống',
    );

    await user.click(screen.getByTestId('capture-raw-link'));
    expect(await screen.findByTestId('capture-raw-sheet')).toBeInTheDocument();
    expect(await screen.findByTestId('capture-raw-text')).toHaveTextContent(
      'TK 0011****1234 -85,000VND luc 19:40 29/11/2026 GRAB*FOOD 8821 HCM',
    );
  });

  it('prefills the foreign USD amount and opens the rate step for a USD item on a VND wallet', async () => {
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

    const usdItem = makeCaptureItem({
      id: 'cap-usd',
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

    mockApi(
      baseMocks({
        'GET /api/me/personal/inbox': makeInbox([usdItem]),
        'GET /api/me/personal/transactions': {
          rows: [{ kind: 'entry', entry: prevFxEntry }],
          totals: [],
        },
      }),
    );

    renderEntryRoute('/entries/new?planned=cap-usd');

    expect(await screen.findByTestId('fx-unit-rate-input')).toBeInTheDocument();
    expect(screen.queryByTestId('capture-fx-estimate')).not.toBeInTheDocument();
    expect(screen.getByTestId('amount-input')).toHaveValue('12,50');
    expect(screen.getByTestId('entry-note-input')).toHaveValue('Spotify');
  });

  it('opens the keypad when needsAmount is true on a touch device', async () => {
    mockPointerMatchMedia(false);
    const needsAmtItem = makeCaptureItem({
      id: 'cap-no-amt',
      draft: {
        type: 'expense',
        amount: null,
        currency: 'VND',
        walletId: 'w-vcb',
        categoryId: 'cat-food',
        merchant: 'Grab',
        occurredAt: '2026-11-29T12:40:00.000Z',
        note: null,
        tags: [],
      },
      meta: {
        source: 'VCB',
        templateId: null,
        trusted: false,
        explicitFields: false,
        notPayment: false,
        accountLast4: null,
        balance: null,
        merchantKey: 'GRAB',
        clue: null,
        needsAmount: true,
      },
      looksFine: false,
    });

    mockApi(
      baseMocks({
        'GET /api/me/personal/inbox': makeInbox([needsAmtItem]),
      }),
    );

    renderEntryRoute('/entries/new?planned=cap-no-amt');

    const amountDisplay = await screen.findByTestId('amount-display');
    await waitFor(() => {
      expect(amountDisplay).toHaveAttribute('aria-expanded', 'true');
    });
  });

  it('shows the dismissed-match restore line on a plain new 85000 entry and posts restore when tapped', async () => {
    const user = userEvent.setup();
    const dismissedItem = makeCaptureItem({ id: 'cap-dis', dueOn: '2026-11-28' });
    dismissedItem.status = 'dismissed';

    const api = mockApi(
      baseMocks({
        'GET /api/me/personal/inbox/dismissed-match': { item: dismissedItem },
        'POST /api/me/personal/inbox/cap-dis/restore': { ok: true },
      }),
    );

    renderEntryRoute('/entries/new');

    const amountInput = await screen.findByTestId('amount-input');
    await user.type(amountInput, '85000');

    const matchBox = await screen.findByTestId('entry-dismissed-match');
    expect(matchBox).toHaveTextContent('khôi phục');

    await user.click(screen.getByTestId('entry-dismissed-match-restore'));

    await waitFor(() => {
      expect(
        api.calls.some(
          (c) =>
            c.method === 'POST' && c.path === '/api/me/personal/inbox/cap-dis/restore',
        ),
      ).toBe(true);
    });
  });
});
