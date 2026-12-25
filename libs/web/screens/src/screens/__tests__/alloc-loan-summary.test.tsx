import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { AllocPlanView, SuggestRequest, SuggestResponse } from '@cc/core-allocation';
import type { CategoryView, PlannedItemView, TripView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

function renderVi(route: string, ui = <App />) {
  const res = renderAt(ui, { route });
  act(() => {
    setLang('vi');
  });
  return res;
}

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

const meOn = {
  user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

const quickBook = { tripId: 't-led', ownerPid: 'p-me' };

function quickBookView(): TripView {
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

const wallets: WalletDetailView[] = [
  {
    id: 'w-bank',
    name: 'Ví ngân hàng',
    currency: 'VND',
    balance: 60_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 60_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 60_000_000,
    icon: 'wallet',
    sortOrder: 0,
    archived: false,
    entryCount: 5,
    excludeFromReports: false,
  },
  {
    id: 'w-house',
    name: 'Quỹ nhà',
    currency: 'VND',
    balance: 250_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 250_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 250_000_000,
    icon: 'house',
    sortOrder: 1,
    archived: false,
    entryCount: 2,
    excludeFromReports: false,
  },
  {
    id: 'w-ssi',
    name: 'SSI',
    currency: 'VND',
    balance: 14_000_000,
    isDefault: false,
    kind: 'investment',
    startAmount: 14_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 14_000_000,
    icon: 'trending-up',
    sortOrder: 2,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  { id: 'u:invest', parentId: null, type: 'expense', name: 'Đầu tư', icon: 'trending-up', hidden: false, sortOrder: 0, systemKey: 'invest' },
  { id: 'k-etf', parentId: 'u:invest', type: 'expense', name: 'ETF', icon: 'pie-chart', hidden: false, sortOrder: 0 },
];

const monthlyPlan: AllocPlanView = {
  id: 'p-monthly',
  name: 'Lương tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  priorityCapPct: 50,
  trigger: { ruleId: null, categoryId: null, walletId: 'w-bank', dayOfMonth: 26 },
  fixed: [],
  kinds: [
    { targetType: 'category', targetId: 'k-etf', targetBps: 10_000, services: [{ walletId: 'w-ssi', bps: 10_000 }] },
  ],
};

const paydayPlannedItem: PlannedItemView = {
  id: 'pi-payday-1',
  kind: 'alloc_suggestion',
  ruleId: null,
  dueOn: '2026-12-26',
  draft: null,
  status: 'waiting',
  meta: {
    planId: 'p-monthly',
    amount: 60_000_000,
    sourceWalletId: 'w-bank',
    name: 'Lương tháng',
  },
  createdOn: '2026-12-26',
};

function makeSuggestion(): SuggestResponse {
  return {
    total: 60_000_000,
    unallocated: 0,
    plan: monthlyPlan,
    billsWindowEnd: '2027-01-26',
    lines: [
      {
        key: 'split:k-etf:w-ssi',
        section: 'split',
        kindId: 'category:k-etf',
        walletId: 'w-ssi',
        amount: 21_800_000,
        reason: 'on_target',
        locked: false,
      },
    ],
    transfers: [
      { walletId: 'w-ssi', amount: 21_800_000, parts: [{ kindId: 'category:k-etf', amount: 21_800_000 }] },
    ],
    advice: [],
    loanSummary: null,
  };
}

function baseHandlers(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/me': meOn,
    'GET /api/me/ledger': quickBook,
    'GET /api/trips/t-led': quickBookView(),
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': { categories, recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/holdings': { holdings: [] },
    'GET /api/me/personal/recurring': { rules: [] },
    'GET /api/me/personal/planned': { items: [paydayPlannedItem] },
    'GET /api/me/personal/allocation/plans': { plans: [monthlyPlan] },
    'GET /api/me/personal/allocation/income-estimate': { amount: 58_400_000, months: ['2026-09', '2026-10', '2026-11'] },
    ...extra,
  };
}

describe('allocation suggestions after loan cutover', () => {
  it('keeps the income estimate and links affected plans for review', async () => {
    const affectedPlan: AllocPlanView = {
      ...monthlyPlan,
      loans: [{ loanId: 'legacy', mode: 'fixed', amount: 2_000_000, bps: null }],
    };
    const calls: SuggestRequest[] = [];
    mockApi(baseHandlers({
      'GET /api/me/personal/allocation/plans': { plans: [affectedPlan] },
      'POST /api/me/personal/allocation/suggest': (init?: RequestInit) => {
        calls.push(JSON.parse(String(init?.body ?? '{}')) as SuggestRequest);
        return Response.json({ ...makeSuggestion(), plan: affectedPlan });
      },
    }));
    renderVi('/allocation/suggest');

    const review = await screen.findByTestId('alloc-plan-loan-review');
    expect(within(review).getByRole('link')).toHaveAttribute('href', `/allocation/plans?plan=${affectedPlan.id}`);
    expect(calls).toContainEqual(expect.objectContaining({ basis: 'estimate', amount: 58_400_000 }));
  });

  it('keeps the fixed-day trigger, shows no loans section (moved to Recurring, B5) and omits loan funding mode and adopted-line controls', async () => {
    mockApi(baseHandlers());

    renderVi('/allocation/plans');

    expect(await screen.findByTestId('alloc-adv-trigger')).toHaveTextContent('Ngày 26 hằng tháng');
    expect(screen.queryByTestId('loans-section')).not.toBeInTheDocument();

    // No loan-specific off-the-top vs share or adopted-line sync controls
    expect(screen.queryByText(/Cập nhật dòng lương/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Đang áp dụng/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('loan-funding-mode')).not.toBeInTheDocument();
  });
});
