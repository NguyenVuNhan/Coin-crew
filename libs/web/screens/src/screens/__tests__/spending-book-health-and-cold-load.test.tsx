import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type {
  CategoryView,
  RecurringRuleView,
  ReportData,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';
import { BookBudgets } from '@cc/web-budgets/components/BookBudgets';
import { WalletVisibilitySheet } from '../../components/visibility/WalletVisibilitySheet';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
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

function makeWallet(
  overrides: Partial<WalletDetailView> & { id: string; name: string },
): WalletDetailView {
  return {
    currency: 'VND',
    balance: 2_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 2_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 2_000_000,
    icon: null,
    sortOrder: 0,
    archived: false,
    entryCount: 1,
    ...overrides,
  };
}

const cashWallet = makeWallet({
  id: 'w-cash',
  name: 'Tiền mặt',
  balance: 3_000_000,
  vndValue: 3_000_000,
  isDefault: true,
  sortOrder: 0,
});

const bankWallet = makeWallet({
  id: 'w-bank',
  name: 'Ngân hàng',
  balance: 1_000_000,
  vndValue: 1_000_000,
  sortOrder: 1,
});

const baseCategories: CategoryView[] = [
  {
    id: 'cat-food',
    parentId: null,
    type: 'expense',
    name: 'Ăn uống',
    icon: 'utensils',
    hidden: false,
    sortOrder: 0,
  },
];

const sampleRule: RecurringRuleView = {
  id: 'rule-1',
  draft: {
    type: 'expense',
    walletId: 'w-cash',
    amount: 500_000,
    categoryId: 'cat-food',
    note: 'Tiền mạng',
    tags: [],
  },
  schedule: {
    unit: 'month',
    every: 1,
    monthDay: 5,
    startDate: '2026-01-05',
    end: { kind: 'never' },
  },
  askMe: true,
  status: 'active',
  pausedReason: null,
  nextDueOn: '2026-12-05',
  lastConfirmedOn: '2026-11-05',
};

function makeReportData(totals: { spent: number; income: number; net: number }): ReportData {
  return {
    currency: 'VND',
    approximate: false,
    singleWallet: null,
    period: {
      mode: 'month',
      from: '2026-11-01',
      to: '2026-11-30',
      effectiveTo: '2026-11-30',
      inProgress: false,
      granularity: 'day',
      previous: { from: '2026-10-01', to: '2026-10-31', effectiveTo: '2026-10-31' },
      baselines: [],
    },
    totals,
    perCurrency: [{ currency: 'VND', spent: totals.spent, income: totals.income }],
    previousDelta: {
      previousSpent: 0,
      previousIncome: 0,
      spentDiff: totals.spent,
      incomeDiff: totals.income,
      spentPct: null,
      incomePct: null,
    },
    baseline3m: null,
    unratedWallets: [],
    countedCount: 1,
    hasAnyUnratedOnly: false,
    healthSeries: [],
    spendingByCategory: [],
    incomeByCategory: [],
    tags: { expense: [], income: [], hasMultiTagOverlap: false },
    walletBalance: null,
    countedRows: [],
  };
}

describe('SpendingBook health (PM-8) and cold-load / query gating (PM-11)', () => {
  it('PM-8: WalletPie on SpendingBook hides amounts (Quiet Overview)', async () => {
    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/ledger': ledger,
      'GET /api/me/people/summary': peopleSummary,
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/trips/t-led/version': { version: 1 },
      'GET /api/me/personal/wallets': { wallets: [cashWallet, bankWallet] },
      'GET /api/me/personal/summary': { totalVnd: 4_000_000, cashVnd: 4_000_000, approximate: false },
      'GET /api/me/personal/report': makeReportData({ spent: 1_200_000, income: 3_500_000, net: 2_300_000 }),
      'GET /api/me/personal/transactions': { rows: [], totals: [] },
      'GET /api/me/personal/categories': { categories: baseCategories, recentIds: [] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/recurring': { rules: [] },
      'GET /api/me/personal/planned': { items: [] },
      'GET /api/me/personal/events': { events: [] },
    });

    renderAt(<App />, { route: '/trips' });

    const pie = await screen.findByTestId('wallet-pie');
    expect(pie).toHaveTextContent('Tiền mặt');
    expect(pie).toHaveTextContent('Ngân hàng');
    expect(pie).toHaveTextContent('75%');
    expect(pie).toHaveTextContent('25%');
    expect(pie.querySelectorAll('.fsl-amount')).toHaveLength(0);
    expect(pie).not.toHaveTextContent('3.000.000₫');
    expect(pie).not.toHaveTextContent('1.000.000₫');
  });

  it('PM-8: book-month-totals links to /reports with Spent, Income, and signed Net, shows skeleton while loading, and hides cleanly on error', async () => {
    let resolveReport: ((res: Response) => void) | null = null;
    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/ledger': ledger,
      'GET /api/me/people/summary': peopleSummary,
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/trips/t-led/version': { version: 1 },
      'GET /api/me/personal/wallets': { wallets: [cashWallet] },
      'GET /api/me/personal/summary': { totalVnd: 3_000_000, cashVnd: 3_000_000, approximate: false },
      'GET /api/me/personal/report': () =>
        new Promise<Response>((resolve) => {
          resolveReport = resolve;
        }),
      'GET /api/me/personal/transactions': { rows: [], totals: [] },
      'GET /api/me/personal/categories': { categories: baseCategories, recentIds: [] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/recurring': { rules: [] },
      'GET /api/me/personal/planned': { items: [] },
      'GET /api/me/personal/events': { events: [] },
    });

    renderAt(<App />, { route: '/trips' });

    // Skeleton shows while the month report is pending
    expect(await screen.findByTestId('book-month-totals-skeleton')).toBeInTheDocument();
    expect(screen.queryByTestId('book-month-totals')).not.toBeInTheDocument();

    // Resolve with positive net (3.500.000 - 1.200.000 = +2.300.000)
    resolveReport!(Response.json(makeReportData({ spent: 1_200_000, income: 3_500_000, net: 2_300_000 })));

    const totalsLink = await screen.findByTestId('book-month-totals');
    expect(totalsLink.tagName).toBe('A');
    expect(totalsLink).toHaveAttribute('href', '/reports');
    expect(totalsLink).toHaveClass('text-sm', 'tabular-nums');
    expect(totalsLink).toHaveTextContent('Spent this month 1.200.000₫');
    expect(totalsLink).toHaveTextContent('Income 3.500.000₫');
    expect(totalsLink).toHaveTextContent('Net +2.300.000₫');
  });

  it('PM-8: book-month-totals renders nothing broken when month report errors', async () => {
    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/ledger': ledger,
      'GET /api/me/people/summary': peopleSummary,
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/trips/t-led/version': { version: 1 },
      'GET /api/me/personal/wallets': { wallets: [cashWallet] },
      'GET /api/me/personal/summary': { totalVnd: 3_000_000, cashVnd: 3_000_000, approximate: false },
      'GET /api/me/personal/report': () => new Response(null, { status: 500 }),
      'GET /api/me/personal/transactions': { rows: [], totals: [] },
      'GET /api/me/personal/categories': { categories: baseCategories, recentIds: [] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/recurring': { rules: [] },
      'GET /api/me/personal/planned': { items: [] },
      'GET /api/me/personal/events': { events: [] },
    });

    renderAt(<App />, { route: '/trips' });

    const totalCard = await screen.findByTestId('book-total');
    await waitFor(() => {
      expect(screen.queryByTestId('book-month-totals-skeleton')).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId('book-month-totals')).not.toBeInTheDocument();
    expect(within(totalCard).queryByRole('alert')).not.toBeInTheDocument();
    expect(totalCard).toHaveTextContent('3.000.000₫');
  });

  it('PM-11: summary and recent list requests start before wallet details resolve', async () => {
    let resolveWallets: ((res: Response) => void) | null = null;
    const seenUrls: string[] = [];
    const { calls } = mockApi({
      'GET /api/me': meOn,
      'GET /api/me/ledger': ledger,
      'GET /api/me/people/summary': peopleSummary,
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/trips/t-led/version': { version: 1 },
      'GET /api/me/personal/wallets': () =>
        new Promise<Response>((resolve) => {
          resolveWallets = resolve;
        }),
      'GET /api/me/personal/summary': { totalVnd: 3_000_000, cashVnd: 3_000_000, approximate: false },
      'GET /api/me/personal/transactions': (_init: RequestInit | undefined, url: string) => {
        seenUrls.push(url);
        return Response.json({ rows: [], totals: [] });
      },
      'GET /api/me/personal/categories': { categories: baseCategories, recentIds: [] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/recurring': { rules: [] },
      'GET /api/me/personal/planned': { items: [] },
      'GET /api/me/personal/events': { events: [] },
    });

    renderAt(<App />, { route: '/trips' });

    // Before wallets resolves, summary and recent transactions requests must already be in flight
    await waitFor(() => {
      expect(calls.some((c) => c.path.startsWith('/api/me/personal/wallets'))).toBe(true);
      expect(calls.some((c) => c.path.startsWith('/api/me/personal/summary'))).toBe(true);
      expect(seenUrls.some((u) => u.includes('/api/me/personal/transactions') && u.includes('recent=5'))).toBe(true);
    });

    // And budgets-progress must NOT have been called while wallets haven't resolved (show === false)
    expect(calls.some((c) => c.path.startsWith('/api/me/personal/budgets'))).toBe(false);

    // Clean up pending promise
    resolveWallets!(Response.json({ wallets: [cashWallet] }));
    expect(await screen.findByTestId('book-total')).toBeInTheDocument();
  });

  it('PM-11: no /api/me/personal/assets call when user has no investment wallets (Transactions, Recurring, RuleDetail, WalletVisibilitySheet)', async () => {
    const baseRoutes = {
      'GET /api/me': meOn,
      'GET /api/me/ledger': ledger,
      'GET /api/me/people/summary': peopleSummary,
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/trips/t-led/version': { version: 1 },
      'GET /api/me/personal/wallets': { wallets: [cashWallet, bankWallet] },
      'GET /api/me/personal/categories': { categories: baseCategories, recentIds: [] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/transactions': { rows: [], totals: [] },
      'GET /api/me/personal/recurring/rules': { rules: [sampleRule] },
      'GET /api/me/personal/planned': { items: [] },
      'GET /api/me/personal/assets': { assets: [] },
    };

    // 1. TransactionsScreen
    {
      const { calls } = mockApi(baseRoutes);
      const { unmount } = renderAt(<App />, { route: '/transactions' });
      await screen.findByTestId('tx-view-toggle');
      await waitFor(() => {
        expect(calls.some((c) => c.path === '/api/me/personal/wallets')).toBe(true);
      });
      expect(calls.some((c) => c.path.startsWith('/api/me/personal/assets'))).toBe(false);
      unmount();
    }

    // 2. RecurringScreen
    {
      const { calls } = mockApi(baseRoutes);
      const { unmount } = renderAt(<App />, { route: '/recurring' });
      await screen.findByTestId('rule-row-rule-1');
      expect(calls.some((c) => c.path.startsWith('/api/me/personal/assets'))).toBe(false);
      unmount();
    }

    // 3. RuleDetailScreen
    {
      const { calls } = mockApi(baseRoutes);
      const { unmount } = renderAt(<App />, { route: '/recurring/rule-1' });
      await screen.findAllByText('Tiền mạng');
      expect(calls.some((c) => c.path.startsWith('/api/me/personal/assets'))).toBe(false);
      unmount();
    }

    // 4. WalletVisibilitySheet on an everyday wallet (must load categories without calling /assets)
    {
      const { calls } = mockApi(baseRoutes);
      const { unmount } = renderAt(
        <WalletVisibilitySheet open onClose={() => {}} wallet={cashWallet} />,
      );
      expect(await screen.findByTestId('vis-cat-cat-food')).toBeInTheDocument();
      expect(calls.some((c) => c.path.startsWith('/api/me/personal/assets'))).toBe(false);
      unmount();
    }
  });

  it('PM-11: BookBudgets makes no budgets or budgets/progress calls while show is false', async () => {
    const { calls } = mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/budgets/progress': { rows: [] },
      'GET /api/me/personal/sync': { epoch: '1', entries: [], nextCursor: null, serverVersion: 1 },
    });

    renderAt(<BookBudgets show={false} />);

    // Give effects a tick to flush
    await new Promise((r) => setTimeout(r, 30));

    expect(screen.queryByTestId('book-budgets')).not.toBeInTheDocument();
    expect(calls.some((c) => c.path.startsWith('/api/me/personal/budgets'))).toBe(false);
    expect(calls.some((c) => c.path.startsWith('/api/me/personal/sync'))).toBe(false);
  });
});
