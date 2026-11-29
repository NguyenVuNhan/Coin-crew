import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  BudgetDef,
  CategoryView,
  CountedSpendRow,
  EventRowsBatchResponse,
  EventView,
  ReportData,
  TagView,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';

vi.mock('@cc/web-util/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-util/localDate')>();
  return {
    ...actual,
    todayLocal: () => '2026-11-13',
  };
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  setLang('en');
});

const meOn = {
  user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

const ledger = { tripId: 't-led', ownerPid: 'p-me' };
const peopleSummary = { people: [], incomplete: false };

function ledgerView(): TripView {
  return tripView({
    trip: {
      id: 't-led',
      name: 'Quick expenses',
      currency: 'VND',
      fewestTransfers: true,
      archived: false,
      version: 1,
      total: 0,
    },
    me: { kind: 'member', participantId: 'p-me', participantPending: false, isOrganiser: true },
    people: [{ id: 'p-me', name: 'Me', status: 'active', isMember: true, bank: 'approved' }],
    expenses: [],
    payments: [],
  });
}

const cashWallet: WalletDetailView = {
  id: 'w-cash',
  name: 'Tiền mặt',
  currency: 'VND',
  balance: 10_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 10_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 10_000_000,
  icon: 'wallet',
  sortOrder: 0,
  archived: false,
  entryCount: 10,
  excludeFromReports: false,
};

const categories: CategoryView[] = [
  { id: 'cat-food', parentId: null, type: 'expense', name: 'Ăn uống', icon: 'utensils', hidden: false, sortOrder: 0 },
  { id: 'cat-stay', parentId: null, type: 'expense', name: 'Lưu trú', icon: 'hotel', hidden: false, sortOrder: 1 },
  { id: 'cat-refund', parentId: null, type: 'income', name: 'Hoàn tiền', icon: 'wallet', hidden: false, sortOrder: 2 },
];

const tags: TagView[] = [
  { id: 'tag-1', name: 'dalat-121126-141126', useCount: 2 },
  { id: 'tag-2', name: 'hue-181126-211126', useCount: 1 },
  { id: 'tag-3', name: 'hanoi-010326-030326', useCount: 1 },
];

const ev1: EventView = {
  id: 'ev-1',
  tagId: 'tag-1',
  tagName: 'dalat-121126-141126',
  name: 'Đà Lạt',
  start: '2026-11-12',
  end: '2026-11-14',
  stoppedAt: null,
  countsFrom: '2026-11-05',
  groupIds: ['g-friends'],
  budgetId: null,
  createdAt: '2026-11-05T00:00:00.000Z',
};

const ev2: EventView = {
  id: 'ev-2',
  tagId: 'tag-2',
  tagName: 'hue-181126-211126',
  name: 'Huế',
  start: '2026-11-18',
  end: '2026-11-21',
  stoppedAt: null,
  countsFrom: '2026-11-10',
  groupIds: [],
  budgetId: null,
  createdAt: '2026-11-10T00:00:00.000Z',
};

const ev3: EventView = {
  id: 'ev-3',
  tagId: 'tag-3',
  tagName: 'hanoi-010326-030326',
  name: 'Hà Nội',
  start: '2026-03-01',
  end: '2026-03-03',
  stoppedAt: null,
  countsFrom: '2026-03-01',
  groupIds: [],
  budgetId: null,
  createdAt: '2026-03-01T00:00:00.000Z',
};

function spendRow(
  id: string,
  date: string,
  amount: number,
  tagIds: string[],
  opts: Partial<CountedSpendRow> = {},
): CountedSpendRow {
  return {
    id,
    kind: 'entry',
    date,
    amount,
    currency: 'VND',
    walletId: 'w-cash',
    categoryId: 'cat-food',
    tagIds,
    ...opts,
  };
}

function makeReport(overrides?: Partial<ReportData>): ReportData {
  return {
    period: {
      mode: 'custom',
      from: '2026-11-12',
      to: '2026-11-13',
      effectiveTo: '2026-11-13',
      inProgress: true,
      granularity: 'day',
      previous: { from: '2026-11-10', to: '2026-11-11', effectiveTo: '2026-11-11' },
      baselines: [],
    },
    currency: 'VND',
    approximate: false,
    singleWallet: null,
    totals: { spent: 4_500_000, income: 600_000, net: -3_900_000 },
    perCurrency: [{ currency: 'VND', spent: 4_500_000, income: 600_000 }],
    previousDelta: {
      previousSpent: 0,
      previousIncome: 0,
      spentDiff: 4_500_000,
      incomeDiff: 600_000,
      spentPct: null,
      incomePct: null,
    },
    baseline3m: null,
    unratedWallets: [],
    countedCount: 7,
    hasAnyUnratedOnly: false,
    healthSeries: [],
    spendingByCategory: [
      {
        categoryId: 'cat-stay',
        name: 'Lưu trú (báo cáo)',
        icon: 'hotel',
        type: 'expense',
        amount: 4_500_000,
        percent: 100,
        subCategories: [],
      },
    ],
    incomeByCategory: [
      {
        categoryId: 'cat-refund',
        name: 'Hoàn tiền',
        icon: 'wallet',
        type: 'income',
        amount: 600_000,
        percent: 100,
        subCategories: [],
      },
    ],
    tags: {
      expense: [{ tagId: 'tag-1', name: 'dalat-121126-141126', amount: 4_500_000, percent: 100, entryCount: 6 }],
      income: [{ tagId: 'tag-1', name: 'dalat-121126-141126', amount: 600_000, percent: 100, entryCount: 1 }],
      hasMultiTagOverlap: false,
    },
    walletBalance: null,
    countedRows: [],
    ...overrides,
  };
}

function renderVi(route: string) {
  const utils = renderAt(<App />, { route, path: '*' });
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('Events data flow', () => {
  it('EventsScreen makes one batch /events/rows request for 3 events', async () => {
    const batchResponse: EventRowsBatchResponse = {
      rows: {
        'ev-1': [spendRow('r-1', '2026-11-12', 3_100_000, ['tag-1'])],
        'ev-2': [spendRow('r-2', '2026-11-11', 1_240_000, ['tag-2'])],
        'ev-3': [spendRow('r-3', '2026-03-02', 4_200_000, ['tag-3'])],
      },
    };

    const api = mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/events': { events: [ev1, ev2, ev3] },
      'GET /api/me/personal/events/rows': batchResponse,
      'GET /api/me/personal/budgets': { budgets: [] satisfies BudgetDef[] },
      'GET /api/me/personal/wallets': { wallets: [cashWallet] },
      'GET /api/me/personal/categories': { categories },
      'GET /api/me/personal/tags': { tags },
      'GET /api/me/personal/group-settings': {
        settings: { defaultGroupCategoryId: null, countLoans: false },
      },
      'GET /api/me/ledger': ledger,
      'GET /api/me/people': peopleSummary,
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/trips': [],
    });

    renderVi('/events');

    await waitFor(() => {
      expect(screen.getByTestId('event-row-ev-1')).toHaveTextContent('3.100.000₫');
      expect(screen.getByTestId('event-row-ev-2')).toHaveTextContent('1.240.000₫');
      expect(screen.getByTestId('event-row-ev-3')).toHaveTextContent('4.200.000₫');
    });

    const batchCalls = api.calls.filter(
      (c) => c.method === 'GET' && c.path === '/api/me/personal/events/rows',
    );
    const singleCalls = api.calls.filter(
      (c) => c.method === 'GET' && /^\/api\/me\/personal\/events\/[^/]+\/rows$/.test(c.path),
    );
    expect(batchCalls).toHaveLength(1);
    expect(singleCalls).toHaveLength(0);
  });

  it('EventDetailScreen totals card figures and category list come from the tag report, while own/group and by-day come from event summary', async () => {
    const summaryRows: CountedSpendRow[] = [
      spendRow('r-1', '2026-11-12', 1_100_000, ['tag-1'], { kind: 'entry', categoryId: 'cat-food' }),
      spendRow('r-2', '2026-11-13', 400_000, ['tag-1'], { kind: 'group', categoryId: 'cat-food' }),
    ];

    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/events': { events: [ev1] },
      'GET /api/me/personal/events/ev-1/rows': { rows: summaryRows },
      'GET /api/me/personal/report': makeReport(),
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/wallets': { wallets: [cashWallet] },
      'GET /api/me/personal/categories': { categories },
      'GET /api/me/personal/tags': { tags },
      'GET /api/me/personal/group-settings': {
        settings: { defaultGroupCategoryId: null, countLoans: false },
      },
      'GET /api/me/groups': {
        items: [{ id: 'g-friends', name: 'Nhóm Đà Lạt', preset: 'trip' }],
      },
      'GET /api/me/ledger': ledger,
      'GET /api/me/people': peopleSummary,
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/trips': [],
    });

    renderVi('/events/ev-1');

    // Totals card figures come strictly from report (4.5M spent, 600k income, -3.9M net, 7 count)
    const spentFig = await screen.findByTestId('event-spent-figure');
    expect(spentFig).toHaveTextContent('4.500.000₫');
    expect(screen.getByTestId('event-income-figure')).toHaveTextContent('600.000₫');
    expect(screen.getByTestId('event-net-figure')).toHaveTextContent('-3.900.000₫');
    expect(screen.getByTestId('event-see-tx')).toHaveTextContent('Xem 7 giao dịch');

    // Category breakdown comes from report (Lưu trú (báo cáo)), NOT eventSummary (Ăn uống)
    const catSection = screen.getByTestId('event-by-category');
    expect(catSection).toHaveTextContent('Lưu trú (báo cáo)');
    expect(catSection).not.toHaveTextContent('Ăn uống');

    // Own/group split and by-day come from event summary (1.1M own, 400k group)
    const card = screen.getByTestId('event-summary-card');
    expect(card).toHaveTextContent('Bạn tự chi');
    expect(card).toHaveTextContent('1.100.000₫');
    expect(card).toHaveTextContent('Phần của bạn trong nhóm');
    expect(card).toHaveTextContent('400.000₫');
    expect(screen.getByTestId('event-by-day')).toHaveTextContent('12/11');
  });

  it('Retry on EventDetailScreen refetches /events/:id/rows and report after a failure', async () => {
    const user = userEvent.setup();
    let rowsAttempts = 0;
    const summaryRows: CountedSpendRow[] = [
      spendRow('r-1', '2026-11-12', 1_200_000, ['tag-1'], { kind: 'entry', categoryId: 'cat-food' }),
    ];
    const otherBudget: BudgetDef = {
      id: 'b-other',
      name: 'Food',
      target: { kind: 'category', categoryId: 'cat-food' },
      currency: 'VND',
      periodKind: 'month',
      monthStartDay: null,
      from: '2026-11-01',
      to: null,
      excludedWalletIds: [],
      limits: [{ effectiveFrom: '2026-11-01', amount: 5_000_000 }],
      suggestionDismissedUntil: null,
      createdOn: '2026-11-01',
    };

    const api = mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/events': { events: [ev1] },
      'GET /api/me/personal/events/ev-1/rows': () => {
        rowsAttempts++;
        if (rowsAttempts === 1) {
          return Response.json({ error: { code: 'INTERNAL', message: 'Rows boom' } }, { status: 500 });
        }
        return Response.json({ rows: summaryRows });
      },
      'GET /api/me/personal/budgets': { budgets: [otherBudget] },
      'GET /api/me/personal/budgets/progress': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'Progress boom' } }, { status: 500 }),
      'GET /api/me/personal/report': makeReport({
        totals: { spent: 1_200_000, income: 0, net: -1_200_000 },
        countedCount: 1,
        incomeByCategory: [],
      }),
      'GET /api/me/personal/wallets': { wallets: [cashWallet] },
      'GET /api/me/personal/categories': { categories },
      'GET /api/me/personal/tags': { tags },
      'GET /api/me/personal/group-settings': {
        settings: { defaultGroupCategoryId: null, countLoans: false },
      },
      'GET /api/me/groups': {
        items: [{ id: 'g-friends', name: 'Nhóm Đà Lạt', preset: 'trip' }],
      },
      'GET /api/me/ledger': ledger,
      'GET /api/me/people': peopleSummary,
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/trips': [],
    });

    renderVi('/events/ev-1');

    const retryBtn = await screen.findByRole('button', { name: /thử lại/i });
    expect(rowsAttempts).toBe(1);

    await user.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByTestId('event-summary-card')).toHaveTextContent('1.200.000₫');
    });

    const rowsCalls = api.calls.filter(
      (c) => c.method === 'GET' && c.path === '/api/me/personal/events/ev-1/rows',
    );
    expect(rowsCalls.length).toBeGreaterThanOrEqual(2);
    expect(within(screen.getByTestId('event-summary-card')).getByText('Bạn tự chi')).toBeInTheDocument();
  });
});
