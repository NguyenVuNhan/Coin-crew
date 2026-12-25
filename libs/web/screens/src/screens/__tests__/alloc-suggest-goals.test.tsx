import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CategoryView, PlannedItemView, RecurringRuleView, TripView, WalletDetailView } from '@cc/core';
import type { AcceptRequest, AllocPlanView, SuggestResponse } from '@cc/core-allocation';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

function renderEn(route: string, ui = <App />) {
  const res = renderAt(ui, { route });
  act(() => {
    setLang('en');
  });
  return res;
}

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('en');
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

const ledger = { tripId: 't-led', ownerPid: 'p-me' };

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

const wallets: WalletDetailView[] = [
  {
    id: 'w-bank',
    name: 'Ví ngân hàng',
    currency: 'VND',
    balance: 50_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 50_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 50_000_000,
    icon: 'wallet',
    sortOrder: 0,
    archived: false,
    entryCount: 5,
    excludeFromReports: false,
  },
  {
    id: 'w-house',
    name: 'Quỹ trả nợ nhà',
    currency: 'VND',
    balance: 400_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 400_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 400_000_000,
    icon: 'house',
    sortOrder: 1,
    archived: false,
    entryCount: 2,
    excludeFromReports: false,
  },
  {
    id: 'w-sav',
    name: 'Tiết kiệm',
    currency: 'VND',
    balance: 22_000_000,
    isDefault: false,
    kind: 'saving',
    startAmount: 22_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 22_000_000,
    icon: 'piggy-bank',
    sortOrder: 2,
    archived: false,
    entryCount: 1,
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
    sortOrder: 3,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
];

const kindCategories: CategoryView[] = [
  { id: 'u:invest', parentId: null, type: 'expense', name: 'Đầu tư', icon: 'trending-up', hidden: false, sortOrder: 0, systemKey: 'invest' },
  { id: 'k-sav', parentId: 'u:invest', type: 'expense', name: 'Tiết kiệm', icon: 'piggy-bank', hidden: false, sortOrder: 0 },
  { id: 'k-stk', parentId: 'u:invest', type: 'expense', name: 'Cổ phiếu', icon: 'candlestick-chart', hidden: false, sortOrder: 1 },
];

const monthlyPlan: AllocPlanView = {
  id: 'p-monthly',
  name: 'Hằng tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  trigger: { ruleId: null, categoryId: null, walletId: 'w-bank' },
  fixed: [
    { id: 'fix-house', kindId: null, walletId: 'w-house', ruleId: 'rule-house', amount: 10_000_000 },
  ],
  kinds: [
    { targetType: 'category', targetId: 'k-sav', targetBps: 5000, services: [{ walletId: 'w-sav', bps: 10000 }] },
    { targetType: 'category', targetId: 'k-stk', targetBps: 5000, services: [{ walletId: 'w-ssi', bps: 10000 }] },
  ],
};

const billRule: RecurringRuleView = {
  id: 'rule-bill',
  draft: {
    type: 'expense',
    walletId: 'w-bank',
    categoryId: 'cat-bill',
    amount: 2_000_000,
    tags: [],
    note: 'Internet',
  },
  schedule: { unit: 'month', every: 1, monthDay: 15, startDate: '2026-01-15', end: { kind: 'never' } },
  askMe: false,
  status: 'active',
  pausedReason: null,
  nextDueOn: '2026-12-15',
  lastConfirmedOn: '2026-11-15',
};

const paydayPlannedItem: PlannedItemView = {
  id: 'pi-payday-1',
  kind: 'alloc_suggestion',
  ruleId: null,
  dueOn: '2026-11-30',
  draft: null,
  status: 'waiting',
  meta: {
    planId: 'p-monthly',
    amount: 20_000_000,
    sourceWalletId: 'w-bank',
    name: 'Salary',
  },
  createdOn: '2026-11-30',
};

function makeSuggestion(overrides: Partial<SuggestResponse> = {}): SuggestResponse {
  return {
    total: 20_000_000,
    unallocated: 0,
    plan: monthlyPlan,
    billsWindowEnd: '2026-12-31',
    lines: [
      {
        key: 'goal:w-sav',
        section: 'fixed',
        kindId: 'category:k-sav',
        walletId: 'w-sav',
        amount: 2_000_000,
        reason: 'goal',
        locked: false,
      },
      {
        key: 'split:k-stk:w-ssi',
        section: 'split',
        kindId: 'category:k-stk',
        walletId: 'w-ssi',
        amount: 18_000_000,
        reason: 'on_target',
        locked: false,
      },
    ],
    transfers: [
      { walletId: 'w-sav', amount: 2_000_000, parts: [{ kindId: 'category:k-sav', amount: 2_000_000 }] },
      { walletId: 'w-ssi', amount: 18_000_000, parts: [{ kindId: 'category:k-stk', amount: 18_000_000 }] },
    ],
    advice: [],
    ...overrides,
  };
}

function baseHandlers(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/me': meOn,
    'GET /api/me/ledger': ledger,
    'GET /api/trips/t-led': ledgerView(),
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': { categories: kindCategories, recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/recurring': { rules: [billRule] },
    'GET /api/me/personal/planned': { items: [paydayPlannedItem] },
    'GET /api/me/personal/allocation/plans': { plans: [monthlyPlan] },
    ...extra,
  };
}

describe('AllocSuggestScreen saving goals and leftover money', () => {
  it('a goal line shows the wallet name, "Saving goal" and the piggy bank icon in the set aside first section', async () => {
    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion(),
      }),
    );

    renderEn('/allocation/suggest?amount=20000000');

    const fixedSec = await screen.findByTestId('alloc-section-fixed');
    const goalRow = within(fixedSec).getByTestId('alloc-line-goal:w-sav');

    expect(goalRow).toHaveTextContent('Tiết kiệm');
    expect(goalRow).toHaveTextContent('Saving goal');
    expect(goalRow).toHaveTextContent('2.000.000₫');
    expect(goalRow.querySelector('svg.lucide-piggy-bank')).toBeInTheDocument();
  });

  it('a goal line cut short keeps the piggy bank icon', async () => {
    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion({
          total: 1_000_000,
          lines: [
            {
              key: 'goal:w-sav',
              section: 'fixed',
              kindId: 'category:k-sav',
              walletId: 'w-sav',
              amount: 1_000_000,
              reason: 'short',
              locked: false,
            },
          ],
          transfers: [
            { walletId: 'w-sav', amount: 1_000_000, parts: [{ kindId: 'category:k-sav', amount: 1_000_000 }] },
          ],
        }),
      }),
    );

    renderEn('/allocation/suggest?amount=1000000');

    const fixedSec = await screen.findByTestId('alloc-section-fixed');
    const goalRow = within(fixedSec).getByTestId('alloc-line-goal:w-sav');

    expect(goalRow).toHaveTextContent('Tiết kiệm');
    expect(goalRow).toHaveTextContent('Not enough left');
    expect(goalRow).toHaveTextContent('1.000.000₫');
    expect(goalRow.querySelector('svg.lucide-piggy-bank')).toBeInTheDocument();
  });

  it('leftover money shows "Stays in {wallet}" with the amount, and hides the row when it is 0', async () => {
    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion({
          total: 16_000_000,
          unallocated: 4_000_000,
          lines: [
            {
              key: 'goal:w-sav',
              section: 'fixed',
              kindId: 'category:k-sav',
              walletId: 'w-sav',
              amount: 2_000_000,
              reason: 'goal',
              locked: false,
            },
            {
              key: 'split:k-stk:w-ssi',
              section: 'split',
              kindId: 'category:k-stk',
              walletId: 'w-ssi',
              amount: 14_000_000,
              reason: 'on_target',
              locked: false,
            },
          ],
          transfers: [
            { walletId: 'w-sav', amount: 2_000_000, parts: [{ kindId: 'category:k-sav', amount: 2_000_000 }] },
            { walletId: 'w-ssi', amount: 14_000_000, parts: [{ kindId: 'category:k-stk', amount: 14_000_000 }] },
          ],
        }),
      }),
    );

    const { unmount } = renderEn('/allocation/suggest?amount=20000000');

    const leftoverRow = await screen.findByTestId('alloc-unallocated');
    expect(leftoverRow).toHaveTextContent('Stays in Ví ngân hàng');
    expect(leftoverRow).toHaveTextContent('4.000.000₫');

    const splitSec = screen.getByTestId('alloc-section-split');
    expect(
      splitSec.compareDocumentPosition(leftoverRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    unmount();

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion({ unallocated: 0 }),
      }),
    );

    renderEn('/allocation/suggest?amount=20000000');

    await screen.findByTestId('alloc-section-fixed');
    expect(screen.queryByTestId('alloc-unallocated')).not.toBeInTheDocument();
  });

  it('accept sends reason goal and leaves out the leftover', async () => {
    const user = userEvent.setup();
    const acceptCalls: AcceptRequest[] = [];

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion({
          total: 16_000_000,
          unallocated: 4_000_000,
          lines: [
            {
              key: 'goal:w-sav',
              section: 'fixed',
              kindId: 'category:k-sav',
              walletId: 'w-sav',
              amount: 2_000_000,
              reason: 'goal',
              locked: false,
            },
            {
              key: 'split:k-stk:w-ssi',
              section: 'split',
              kindId: 'category:k-stk',
              walletId: 'w-ssi',
              amount: 14_000_000,
              reason: 'on_target',
              locked: false,
            },
          ],
          transfers: [
            { walletId: 'w-sav', amount: 2_000_000, parts: [{ kindId: 'category:k-sav', amount: 2_000_000 }] },
            { walletId: 'w-ssi', amount: 14_000_000, parts: [{ kindId: 'category:k-stk', amount: 14_000_000 }] },
          ],
        }),
        'POST /api/me/personal/allocation/accept': (init: RequestInit | undefined) => {
          const body = JSON.parse(String(init?.body ?? '{}')) as AcceptRequest;
          acceptCalls.push(body);
          return Response.json({ items: [], created: body.lines.length });
        },
      }),
    );

    renderEn('/allocation/suggest?itemId=pi-payday-1');

    const acceptBtn = await screen.findByTestId('alloc-accept-btn');
    await waitFor(() => expect(acceptBtn).toBeEnabled());
    await user.click(acceptBtn);

    await waitFor(() => {
      expect(acceptCalls).toHaveLength(1);
    });

    expect(acceptCalls[0]).toMatchObject({
      suggestionItemId: 'pi-payday-1',
      amount: 20_000_000,
      planId: 'p-monthly',
      sourceWalletId: 'w-bank',
    });

    expect(acceptCalls[0]!.lines).toHaveLength(2);
    expect(acceptCalls[0]!.lines.find((l) => l.walletId === 'w-bank')).toBeUndefined();
    expect(acceptCalls[0]!.lines.find((l) => l.walletId === 'w-sav')).toEqual({
      walletId: 'w-sav',
      amount: 2_000_000,
      parts: [{ kindId: 'category:k-sav', amount: 2_000_000, reason: 'goal' }],
    });
    expect(acceptCalls[0]!.lines.find((l) => l.walletId === 'w-ssi')).toEqual({
      walletId: 'w-ssi',
      amount: 14_000_000,
      parts: [{ kindId: 'category:k-stk', amount: 14_000_000 }],
    });
  });

  it('accept is disabled when nothing would move for a typed amount', async () => {
    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion({
          total: 0,
          unallocated: 10_000_000,
          lines: [],
          transfers: [],
        }),
      }),
    );

    renderEn('/allocation/suggest?amount=10000000');

    const leftoverRow = await screen.findByTestId('alloc-unallocated');
    expect(leftoverRow).toHaveTextContent('Stays in Ví ngân hàng');
    expect(leftoverRow).toHaveTextContent('10.000.000₫');
    expect(screen.getByTestId('alloc-transfers-count')).toHaveTextContent(
      '0 transfers will go to To confirm',
    );
    expect(screen.getByTestId('alloc-accept-btn')).toBeDisabled();
  });

  it('a queued payday can be accepted when nothing would move', async () => {
    const user = userEvent.setup();
    const bodies: AcceptRequest[] = [];
    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion({
          total: 0,
          unallocated: 20_000_000,
          lines: [],
          transfers: [],
        }),
        'POST /api/me/personal/allocation/accept': (init: RequestInit | undefined) => {
          bodies.push(JSON.parse(String(init?.body ?? '{}')) as AcceptRequest);
          return Response.json({ items: [], created: 0 });
        },
      }),
    );

    renderEn('/allocation/suggest?itemId=pi-payday-1');

    const acceptBtn = await screen.findByTestId('alloc-accept-btn');
    await waitFor(() => expect(acceptBtn).toBeEnabled());
    await user.click(acceptBtn);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ suggestionItemId: 'pi-payday-1', lines: [] });
  });
});
