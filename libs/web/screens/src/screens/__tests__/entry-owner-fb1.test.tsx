import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  BudgetImpact,
  CategoriesResponse,
  CategoryView,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { finishAmount } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { holdDateTime, releaseHeldDateTime } from '../entry/heldDate';
import { EntryPage } from '../EntryPage';

const MOCK_TODAY = '2026-12-19';
const MOCK_YESTERDAY = '2026-12-18';

vi.mock('@cc/web-util/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-util/localDate')>();
  return {
    ...actual,
    todayLocal: (now?: Date) => (now ? actual.todayLocal(now) : MOCK_TODAY),
    currentMonthLocal: () => MOCK_TODAY.slice(0, 7),
  };
});

let mockedBudgetImpacts: BudgetImpact[] = [];

vi.mock('@cc/web-data-access/budgets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-data-access/budgets')>();
  return {
    ...actual,
    useBudgetImpacts: () => mockedBudgetImpacts,
  };
});

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Techcombank',
  currency: 'VND',
  balance: 100_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 100_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 100_000_000,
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

const sampleBudgetImpact: BudgetImpact = {
  budgetId: 'b-food',
  name: 'Ăn uống',
  before: {
    budgetId: 'b-food',
    period: { from: '2026-12-01', to: '2026-12-31' },
    limit: 2_000_000,
    spent: 1_800_000,
    left: 200_000,
    elapsed: 19 / 31,
    daysLeft: 13,
    state: 'near',
    projectedOverPct: null,
    pace: { unit: 'day', amount: 15_384 },
    ended: false,
  },
  after: {
    budgetId: 'b-food',
    period: { from: '2026-12-01', to: '2026-12-31' },
    limit: 2_000_000,
    spent: 2_300_000,
    left: -300_000,
    elapsed: 19 / 31,
    daysLeft: 13,
    state: 'over',
    projectedOverPct: null,
    pace: null,
    ended: false,
  },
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

function setupApi(overrides: Record<string, unknown> = {}) {
  return mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    'GET /api/me/personal/wallets': { wallets: [bankWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/loans': { loans: [] },
    'POST /api/me/personal/transactions': () =>
      Response.json({ entries: [{ id: 'tx-new' }] }, { status: 201 }),
    ...overrides,
  });
}

function renderEntryPage(route = '/entries/new?type=expense') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const [pathname, search] = route.split('?');
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={[
            { pathname: '/personal' },
            { pathname, search: search ? `?${search}` : '' },
          ]}
          initialIndex={1}
        >
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/personal" element={<div data-testid="personal-route">Home</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${MOCK_TODAY}T10:00:00`));
  mockedBudgetImpacts = [];
  releaseHeldDateTime();
  localStorage.clear();
  hideUndo();
  setLang('vi');
  mockMedia();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  mockedBudgetImpacts = [];
  releaseHeldDateTime();
  localStorage.clear();
  hideUndo();
});

describe('EntryPage — B9 owner feedback round 1', () => {
  it('item 1: renders budget warning directly after the amount block in DOM order', async () => {
    const user = userEvent.setup();
    mockedBudgetImpacts = [sampleBudgetImpact];
    setupApi();

    renderEntryPage();
    await finishAmount(user, '500000');

    const amountDisplay = screen.getByTestId('amount-display');
    const warning = await screen.findByTestId('entry-budget-warning');
    const categoryRow = screen.getByTestId('entry-category-row');

    expect(warning).toHaveClass('fsl-budget-warning');
    expect(amountDisplay.compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(warning.compareDocumentPosition(categoryRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('item 2: held date shows no held-date tag or warning highlight in the date row, while keeping the keypad pill', async () => {
    const user = userEvent.setup();
    setupApi();
    holdDateTime(`${MOCK_YESTERDAY}T14:30`);

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    expect(screen.getByTestId('entry-held-date-pill')).toBeInTheDocument();

    await finishAmount(user, '50000');

    const dateRow = await screen.findByTestId('entry-date-row');
    expect(screen.queryByTestId('entry-held-date-tag')).toBeNull();
    expect(dateRow.className).not.toContain('bg-warning-soft');
  });

  it('item 3: hides quick date chips when date is today and shows them after picking yesterday', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await finishAmount(user, '50000');

    await screen.findByTestId('entry-date-row');
    expect(screen.queryByTestId('entry-date-chip-quick')).toBeNull();
    expect(screen.queryByTestId('entry-date-chip-pick')).toBeNull();

    const dateOverlay = screen.getByTestId('entry-date-overlay-value');
    fireEvent.change(dateOverlay, { target: { value: MOCK_YESTERDAY } });

    expect(await screen.findByTestId('entry-date-chip-quick')).toBeInTheDocument();
    expect(screen.getByTestId('entry-date-chip-pick')).toBeInTheDocument();
  });

  it('item 4: renders entry-cho-ai before entry-extras in DOM order', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await finishAmount(user, '50000');

    const choAi = await screen.findByTestId('entry-cho-ai');
    const extras = screen.getByTestId('entry-extras');

    expect(choAi.compareDocumentPosition(extras) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
