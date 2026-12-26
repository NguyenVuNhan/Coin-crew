import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import type { BreakdownResponse, DistributionResponse } from '@cc/core-allocation';
import type { PlannedItemView, ReportData, TripView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';

// Route modules can be cold in Vitest. Load them before starting the interaction tests.
import '@cc/web-reports/screens/ReportsScreen';
import '@cc/web-allocation/components/DistributionTab';

class FakeResizeObserver {
  private callback: ResizeObserverCallback;
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }
  observe(target: Element) {
    this.callback(
      [
        {
          target,
          contentRect: {
            x: 0,
            y: 0,
            width: 400,
            height: 300,
            top: 0,
            right: 400,
            bottom: 300,
            left: 0,
            toJSON: () => ({}),
          },
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        } as unknown as ResizeObserverEntry,
      ],
      this as unknown as ResizeObserver,
    );
  }
  unobserve() {}
  disconnect() {}
}

function FullLocationProbe() {
  const location = useLocation();
  return <div data-testid="location-full">{`${location.pathname}${location.search}`}</div>;
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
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

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Ví ngân hàng',
  currency: 'VND',
  balance: 22_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 22_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 22_000_000,
  icon: 'wallet',
  sortOrder: 0,
  archived: false,
  entryCount: 5,
  excludeFromReports: false,
};

const binanceWallet: WalletDetailView = {
  id: 'w-binance',
  name: 'Binance',
  currency: 'USDT',
  balance: 125_000, // 1.250 USDT (2 decimals)
  isDefault: false,
  kind: 'investment',
  startAmount: 125_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: null,
  icon: 'coins',
  sortOrder: 1,
  archived: false,
  entryCount: 1,
  excludeFromReports: false,
};

function createMockReportData(): ReportData {
  return {
    period: {
      mode: 'month',
      from: '2026-11-01',
      to: '2026-11-30',
      effectiveTo: '2026-11-25',
      inProgress: true,
      granularity: 'day',
      previous: { from: '2026-10-01', to: '2026-10-31', effectiveTo: '2026-10-31' },
      baselines: [{ from: '2026-10-01', to: '2026-10-31', effectiveTo: '2026-10-31' }],
    },
    currency: 'VND',
    approximate: false,
    singleWallet: null,
    totals: { spent: 1_200_000, income: 3_500_000, net: 2_300_000 },
    perCurrency: [{ currency: 'VND', spent: 1_200_000, income: 3_500_000 }],
    previousDelta: {
      previousSpent: 1_000_000,
      previousIncome: 3_000_000,
      spentDiff: 200_000,
      incomeDiff: 500_000,
      spentPct: 20,
      incomePct: 17,
    },
    baseline3m: {
      previousSpent: 1_000_000,
      previousIncome: 3_000_000,
      spentDiff: 200_000,
      incomeDiff: 500_000,
      spentPct: 20,
      incomePct: 17,
      historyCount: 3,
    },
    unratedWallets: [],
    countedCount: 2,
    hasAnyUnratedOnly: false,
    healthSeries: [
      { index: 1, date: '2026-11-01', label: '1', income: 3_500_000, expense: 1_200_000, avgIncome: 3_000_000, avgExpense: 1_000_000 },
    ],
    spendingByCategory: [
      {
        categoryId: 'cat-food',
        name: 'Ăn uống',
        icon: 'utensils',
        type: 'expense',
        amount: 1_200_000,
        percent: 100,
        subCategories: [],
      },
    ],
    incomeByCategory: [],
    tags: {
      expense: [{ tagId: 'tag-work', name: 'Công việc', amount: 350_000, percent: 29, entryCount: 1 }],
      income: [],
      hasMultiTagOverlap: false,
    },
    walletBalance: null,
    countedRows: [],
  };
}

function createDistribution(overrides: Partial<DistributionResponse> = {}): DistributionResponse {
  return {
    rows: [
      { id: 'k-sav', name: 'Tiết kiệm', vnd: 22_000_000, pending: 0, pct: 22, targetPct: 50, gap: -28_000_000 },
      { id: 'k-cry', name: 'Crypto', vnd: 52_000_000, pending: 0, pct: 52, targetPct: 30, gap: 22_000_000 },
      { id: 'k-stk', name: 'Cổ phiếu', vnd: 14_000_000, pending: 0, pct: 14, targetPct: 12, gap: 2_000_000 },
      { id: 'k-etf', name: 'ETF', vnd: 8_000_000, pending: 3_000_000, pct: 8, targetPct: 8, gap: 0 },
      { id: 'k-gold', name: 'Vàng', vnd: 4_000_000, pending: 0, pct: 4, targetPct: null, gap: null },
    ],
    waitingToInvest: 0,
    unrated: [{ walletId: 'w-binance', name: 'Binance', currency: 'USDT' }],
    plan: { id: 'p-monthly', name: 'Hằng tháng' },
    waitingSuggestionId: null,
    ...overrides,
  };
}

const sampleBreakdown: BreakdownResponse = {
  byWallet: [
    { walletId: 'w-binance', name: 'Binance', vnd: 40_000_000, pending: 0, kindId: 'k-cry', kindName: 'Crypto' },
    { walletId: 'w-okx', name: 'OKX', vnd: 9_000_000, pending: 0, kindId: 'k-cry', kindName: 'Crypto' },
    { walletId: 'w-sav', name: 'Tiết kiệm chờ đổi USDT', vnd: 3_000_000, pending: 3_000_000, kindId: 'k-cry', kindName: 'Crypto' },
  ],
  byAsset: [
    { assetId: 'a-btc', name: 'BTC', walletId: 'w-binance', walletName: 'Binance', kindId: 'k-cry', kindName: 'Crypto', vnd: 31_000_000, pending: 0 },
    { assetId: 'a-eth', name: 'ETH', walletId: 'w-binance', walletName: 'Binance', kindId: 'k-cry', kindName: 'Crypto', vnd: 9_000_000, pending: 0 },
  ],
};

const samplePlannedSuggestion: PlannedItemView = {
  id: 'pi-payday-1',
  kind: 'alloc_suggestion',
  ruleId: null,
  dueOn: '2026-12-01',
  draft: null,
  status: 'waiting',
  meta: {
    planId: 'p-monthly',
    amount: 50_000_000,
    sourceWalletId: 'w-bank',
    name: 'Lương tháng 12',
  },
  createdOn: '2026-12-01',
};

function mockAllocApp({
  distribution = createDistribution(),
  walletDistribution,
  breakdown = sampleBreakdown,
  plannedItems = [],
  wallets = [bankWallet, binanceWallet],
  rateResponse = { rate: { walletId: 'w-binance', forAmount: 125_000, vndAmount: 32_500_000, setOn: '2026-11-30' } },
}: {
  distribution?: DistributionResponse;
  walletDistribution?: DistributionResponse;
  breakdown?: BreakdownResponse;
  plannedItems?: PlannedItemView[];
  wallets?: WalletDetailView[];
  rateResponse?: unknown;
} = {}) {
  return mockApi({
    'GET /api/me': meOn,
    'GET /api/me/ledger': ledger,
    'GET /api/me/people/summary': peopleSummary,
    'GET /api/trips/t-led': ledgerView(),
    'GET /api/trips/t-led/version': { version: 1 },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': { categories: [] },
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
    'GET /api/me/personal/report': createMockReportData(),
    'GET /api/me/personal/planned': { items: plannedItems },
    'GET /api/me/personal/allocation/distribution': (_init: RequestInit | undefined, url: string) => {
      const by = new URL(url, 'http://localhost').searchParams.get('by');
      if (by === 'wallet' && walletDistribution) {
        return Response.json(walletDistribution);
      }
      return Response.json(distribution);
    },
    'GET /api/me/personal/allocation/breakdown': breakdown,
    'PUT /api/me/personal/wallets/w-binance/rate': rateResponse,
  });
}

function renderReportsVi(route = '/reports?view=alloc') {
  const result = renderAt(
    <>
      <App />
      <FullLocationProbe />
    </>,
    { route },
  );
  act(() => {
    setLang('vi');
  });
  return result;
}

describe('Báo cáo → Phân bổ tab, breakdown sheet, rate sheet', () => {
  it('tab switch keeps the existing report test ids under "Thu chi" and switches via ?view=alloc', async () => {
    const user = userEvent.setup();
    mockAllocApp();
    renderReportsVi('/reports');

    // Existing report test ids remain under "Thu chi"
    expect(await screen.findByTestId('reports-category-section')).toBeInTheDocument();
    expect(screen.getByTestId('reports-tags-section')).toBeInTheDocument();

    // Switch to Phân bổ
    const allocTab = screen.getByTestId('alloc-tab');
    await user.click(allocTab);

    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent('/reports?view=alloc');
    });
    expect(await screen.findByTestId('alloc-bar-k-sav')).toBeInTheDocument();
    expect(screen.queryByTestId('reports-category-section')).not.toBeInTheDocument();

    // Switch back to Thu chi
    await user.click(screen.getByRole('tab', { name: 'Thu chi' }));
    expect(await screen.findByTestId('reports-category-section')).toBeInTheDocument();
  });

  it('shows payday card only when waitingSuggestionId is present', async () => {
    // Without waitingSuggestionId
    mockAllocApp({ distribution: createDistribution({ waitingSuggestionId: null }) });
    const { unmount } = renderReportsVi('/reports?view=alloc');

    expect(await screen.findByTestId('alloc-bar-k-sav')).toBeInTheDocument();
    expect(screen.queryByTestId('alloc-payday-card')).not.toBeInTheDocument();
    unmount();

    // With waitingSuggestionId
    mockAllocApp({
      distribution: createDistribution({ waitingSuggestionId: 'pi-payday-1' }),
      plannedItems: [samplePlannedSuggestion],
    });
    renderReportsVi('/reports?view=alloc');

    const paydayCard = await screen.findByTestId('alloc-payday-card');
    expect(paydayCard).toBeInTheDocument();
    await waitFor(() => {
      expect(paydayCard).toHaveTextContent('Lương tháng 12 đã về');
      expect(paydayCard).toHaveTextContent('Xem gợi ý 50.000.000₫');
    });
  });

  it('gap text "thiếu 28.000.000₫" has no money colour classes and kind without target has no tick', async () => {
    mockAllocApp();
    renderReportsVi('/reports?view=alloc');

    const gap = await screen.findByTestId('alloc-gap-k-sav');
    expect(gap).toHaveTextContent('thiếu 28.000.000₫');
    expect(gap).not.toHaveClass('text-danger');
    expect(gap).not.toHaveClass('text-success');
    expect(gap).not.toHaveClass('text-warning');

    // Over target also uses no money colour
    const overGap = screen.getByTestId('alloc-gap-k-cry');
    expect(overGap).toHaveTextContent('vượt 22.000.000₫');
    expect(overGap).not.toHaveClass('text-danger');
    expect(overGap).not.toHaveClass('text-success');
    expect(overGap).not.toHaveClass('text-warning');

    // Kind without target shows "không có mục tiêu" and has no tick
    const goldBar = screen.getByTestId('alloc-bar-k-gold');
    expect(goldBar).toHaveTextContent('không có mục tiêu');
    expect(within(goldBar).queryByTestId('alloc-tick-k-gold')).not.toBeInTheDocument();

    // Kind with target has a tick
    const savBar = screen.getByTestId('alloc-bar-k-sav');
    expect(within(savBar).getByTestId('alloc-tick-k-sav')).toBeInTheDocument();
  });

  it('no plan shows EmptyState with "Đặt tỷ lệ mong muốn" and hides the free-amount box', async () => {
    mockAllocApp({
      distribution: createDistribution({
        plan: null,
        rows: [
          { id: 'k-sav', name: 'Tiết kiệm', vnd: 22_000_000, pending: 0, pct: 100, targetPct: null, gap: null },
        ],
      }),
    });
    renderReportsVi('/reports?view=alloc');

    expect(await screen.findByText('Đặt tỷ lệ mong muốn')).toBeInTheDocument();
    expect(screen.queryByTestId('alloc-free-amount')).not.toBeInTheDocument();
    // Bars without ticks still show
    expect(screen.getByTestId('alloc-bar-k-sav')).toBeInTheDocument();
    expect(screen.queryByTestId('alloc-tick-k-sav')).not.toBeInTheDocument();
  });

  it('tapping a bar opens the breakdown sheet with wallets and assets', async () => {
    const user = userEvent.setup();
    mockAllocApp();
    renderReportsVi('/reports?view=alloc');

    const cryptoBar = await screen.findByTestId('alloc-bar-k-cry');
    await user.click(cryptoBar);

    const sheet = await screen.findByTestId('alloc-breakdown-sheet');
    expect(sheet).toBeInTheDocument();
    expect(await within(sheet).findByText('BTC')).toBeInTheDocument();
    expect(within(sheet).getAllByText('Binance').length).toBeGreaterThanOrEqual(1);
    expect(within(sheet).getByText('OKX')).toBeInTheDocument();
    expect(within(sheet).getByText('đang chờ mua')).toBeInTheDocument();
  });

  it('rate sheet shows "≈ 1 USDT = 26.000₫" for 32.500.000₫ / 1.250 and saves', async () => {
    const user = userEvent.setup();
    const { calls } = mockAllocApp();
    renderReportsVi('/reports?view=alloc');

    const unratedRow = await screen.findByTestId('alloc-unrated-row');
    await user.click(within(unratedRow).getByRole('button', { name: 'Đặt' }));

    const rateSheet = await screen.findByTestId('rate-sheet');
    expect(rateSheet).toBeInTheDocument();

    const input = within(rateSheet).getByRole('textbox');
    await user.type(input, '32.500.000');

    expect(rateSheet).toHaveTextContent('≈ 1 USDT = 26.000₫');

    await user.click(within(rateSheet).getByRole('button', { name: 'Lưu tỷ giá' }));

    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'PUT' &&
            c.path === '/api/me/personal/wallets/w-binance/rate' &&
            (c.body as { vndAmount?: number })?.vndAmount === 32_500_000,
        ),
      ).toBe(true);
    });
  });

  it('"Chia" navigates to /allocation/suggest?amount=', async () => {
    const user = userEvent.setup();
    mockAllocApp();
    renderReportsVi('/reports?view=alloc');

    const freeInput = await screen.findByTestId('alloc-free-amount');
    await user.type(freeInput, '10.000.000');

    await user.click(screen.getByRole('button', { name: 'Chia' }));

    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent(
        '/allocation/suggest?amount=10000000',
      );
    });
  });
});
