import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  CategoriesResponse,
  CategoryView,
  EntryView,
  TripListItem,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { finishAmount, clickCategoryTile } from '../../test/entry';
import { hideUndo } from '../../components/UndoSnackbarHost';
import { App } from '../../App';

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Techcombank',
  currency: 'VND',
  balance: 2_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 2_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 2_000_000,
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

const meResp = {
  user: { id: 'u-1', email: 'an@example.com', name: 'An', consentAt: '2026-01-01T00:00:00Z' },
  personalArea: true,
  signIn: { zalo: false },
  mergeRequests: { incoming: [], outgoing: [], joining: [], claim: null },
};

const myGroupsList: TripListItem[] = [
  { id: 'g-dalat', name: 'Đà Lạt 2026', archived: false, myBalance: 0, preset: 'trip' },
];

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

function makeEntry(overrides: Partial<EntryView> = {}): EntryView {
  return {
    id: 'e-1',
    type: 'expense',
    walletId: 'w-bank',
    currency: 'VND',
    amount: 50_000,
    categoryId: 'cat-food',
    date: '2026-11-21',
    time: '08:30',
    note: null,
    tags: [],
    excludeFromReports: false,
    transferId: null,
    counterpartWalletId: null,
    source: 'manual',
    beforeStart: false,
    createdAt: '2026-11-21T01:30:00Z',
    ...overrides,
  };
}

function baseRoutes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /api/me': meResp,
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/trips/t-led/version': { version: 1 },
    'GET /api/trips': () =>
      new Response(JSON.stringify(myGroupsList), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'X-Archived-Count': '0' },
      }),
    'GET /api/me/people/candidates': [],
    'GET /api/me/personal/wallets': { wallets: [bankWallet], totalVnd: 2_000_000 },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/budgets/progress': { budgets: [] },
    'GET /api/me/personal/fx/last-rates': { rates: {}, used: [] },
    'GET /api/me/personal/inbox/dismissed-match': { item: null },
    'POST /api/me/personal/transactions': () =>
      Response.json({ entries: [makeEntry()] }, { status: 201 }),
    ...overrides,
  };
}

describe('EntryPage — background requests (PM-1, GR-12)', () => {
  beforeEach(() => {
    setLang('vi');
    localStorage.clear();
    hideUndo();
  });

  afterEach(() => {
    hideUndo();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('(a) a plain new expense reads the ledger id once but makes no /api/trips/… or groups call', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(baseRoutes());

    renderAt(<App />, { route: '/entries/new?type=expense' });
    await finishAmount(user, '50000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'POST' && c.path === '/api/me/personal/transactions'),
      ).toBe(true);
    });

    expect(calls.filter((c) => c.path === '/api/me/ledger').length).toBe(1);
    expect(calls.some((c) => c.path === '/api/trips' || c.path.startsWith('/api/trips/'))).toBe(
      false,
    );
  });

  it('(b) opening the split/share fold triggers /api/trips/t-led and groups calls', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(baseRoutes());

    renderAt(<App />, { route: '/entries/new?type=expense' });
    await finishAmount(user, '50000');

    // No ledger view or groups before opening the split sheet
    expect(calls.some((c) => c.path === '/api/trips' || c.path.startsWith('/api/trips/'))).toBe(
      false,
    );

    const peopleSection = await screen.findByTestId('entry-people');
    await user.click(within(peopleSection).getAllByRole('button')[0]!);

    // Direct ledger person and group pill both appear after the lazy fetches resolve
    expect(await screen.findByRole('button', { name: /^(Thêm|Add) Minh$/ })).toBeInTheDocument();
    expect(await screen.findByTestId('split-group-pill')).toBeInTheDocument();

    expect(calls.some((c) => c.path === '/api/trips/t-led')).toBe(true);
    expect(calls.some((c) => c.path === '/api/trips')).toBe(true);
  });

  it('(c) typing 5 amount characters quickly calls dismissed-match once', async () => {
    const user = userEvent.setup();
    const dismissedMatchUrls: string[] = [];
    mockApi(
      baseRoutes({
        'GET /api/me/personal/inbox/dismissed-match': (_init: RequestInit | undefined, url: string) => {
          dismissedMatchUrls.push(url);
          return Response.json({ item: null });
        },
      }),
    );

    renderAt(<App />, { route: '/entries/new?type=expense' });
    await screen.findByTestId('amount-keypad', {}, { timeout: 5000 });

    // Type 5 digits back-to-back well within the 400ms debounce window
    for (const d of ['1', '5', '0', '0', '0']) {
      await user.click(screen.getByTestId(`key-${d}`));
    }

    // Immediately after typing, no dismissed-match call should have fired yet
    expect(dismissedMatchUrls).toHaveLength(0);

    // After the 400ms debounce settles, exactly one call should fire with the final amount
    await waitFor(
      () => {
        expect(dismissedMatchUrls).toHaveLength(1);
        expect(dismissedMatchUrls[0]).toContain('amount=15000');
      },
      { timeout: 2000 },
    );
  });
});
