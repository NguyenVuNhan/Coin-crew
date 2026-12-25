import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import type { CategoryView, PlannedItemView, RecurringRuleView, TripView, WalletDetailView } from '@cc/core';
import type { AcceptRequest, AllocPlanView, SuggestRequest, SuggestResponse } from '@cc/core-allocation';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { PlannedItemCard } from '@cc/web-shared/components/PlannedItemCard';

// #194 took the waiting list off /recurring, so the card is rendered on its own.
function renderCard(item: PlannedItemView, assets: Array<{ id: string } & Record<string, unknown>> = []) {
  return renderVi(
    '/',
    <PlannedItemCard
      item={item}
      categoriesById={new Map(kindCategories.map((c) => [c.id, c]))}
      walletsById={new Map(wallets.map((w) => [w.id, w]))}
      assetsById={new Map(assets.map((a) => [a.id, a])) as never}
      onFeedback={() => {}}
    />,
  );
}

function FullLocationProbe() {
  const location = useLocation();
  return <div data-testid="location-full">{`${location.pathname}${location.search}`}</div>;
}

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
    kind: 'everyday',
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
  {
    id: 'w-binance',
    name: 'Binance',
    currency: 'VND',
    balance: 40_000_000,
    isDefault: false,
    kind: 'investment',
    startAmount: 40_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 40_000_000,
    icon: 'coins',
    sortOrder: 4,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
  {
    id: 'w-okx',
    name: 'OKX',
    currency: 'VND',
    balance: 9_000_000,
    isDefault: false,
    kind: 'investment',
    startAmount: 9_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 9_000_000,
    icon: 'coins',
    sortOrder: 5,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
];

// Kinds are Đầu tư sub-categories (spec §11b).
const kindCategories: CategoryView[] = [
  { id: 'u:invest', parentId: null, type: 'expense', name: 'Đầu tư', icon: 'trending-up', hidden: false, sortOrder: 0, systemKey: 'invest' },
  { id: 'k-sav', parentId: 'u:invest', type: 'expense', name: 'Tiết kiệm', icon: 'piggy-bank', hidden: false, sortOrder: 0 },
  { id: 'k-stk', parentId: 'u:invest', type: 'expense', name: 'Cổ phiếu', icon: 'candlestick-chart', hidden: false, sortOrder: 1 },
  { id: 'k-etf', parentId: 'u:invest', type: 'expense', name: 'ETF', icon: 'pie-chart', hidden: false, sortOrder: 2 },
  { id: 'k-cry', parentId: 'u:invest', type: 'expense', name: 'Crypto', icon: 'coins', hidden: false, sortOrder: 3 },
];

const monthlyPlan: AllocPlanView = {
  id: 'p-monthly',
  name: 'Hằng tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  priorityCapPct: 50,
  trigger: { ruleId: null, categoryId: null, walletId: 'w-bank' },
  fixed: [
    { id: 'fix-house', kindId: null, walletId: 'w-house', ruleId: 'rule-house', amount: 40_000_000 },
  ],
  kinds: [
    { targetType: 'category', targetId: 'k-sav', targetBps: 5000, services: [{ walletId: 'w-sav', bps: 10000 }] },
    { targetType: 'category', targetId: 'k-stk', targetBps: 1200, services: [{ walletId: 'w-ssi', bps: 10000 }] },
    { targetType: 'category', targetId: 'k-etf', targetBps: 800, services: [{ walletId: 'w-ssi', bps: 10000 }] },
    { targetType: 'category', targetId: 'k-cry', targetBps: 3000, services: [{ walletId: 'w-binance', bps: 10000 }] },
  ],
};

const cautiousPlan: AllocPlanView = {
  ...monthlyPlan,
  id: 'p-cautious',
  name: 'Thận trọng',
  isCurrent: false,
  sortOrder: 1,
  leanPreset: 'gentle',
};

const etfRule: RecurringRuleView = {
  id: 'rule-etf',
  draft: {
    type: 'buy',
    walletId: 'w-ssi',
    assetId: 'asset-etf',
    amount: 2_000_000,
    tags: [],
    note: 'ETF',
  },
  schedule: { unit: 'month', every: 1, monthDay: 5, startDate: '2026-01-05', end: { kind: 'never' } },
  askMe: true,
  status: 'active',
  pausedReason: null,
  nextDueOn: '2026-12-05',
  lastConfirmedOn: '2026-11-05',
};

const billRule: RecurringRuleView = {
  id: 'rule-bill',
  draft: {
    type: 'expense',
    walletId: 'w-bank',
    categoryId: 'cat-bill',
    amount: 2_400_000,
    tags: [],
    note: 'Điện, Internet, Netflix',
  },
  schedule: { unit: 'month', every: 1, monthDay: 15, startDate: '2026-01-15', end: { kind: 'never' } },
  askMe: false,
  status: 'active',
  pausedReason: null,
  nextDueOn: '2026-12-15',
  lastConfirmedOn: '2026-11-15',
};

function makeSuggestion(overrides: Partial<SuggestResponse> = {}): SuggestResponse {
  return {
    total: 50_000_000,
    unallocated: 0,
    plan: monthlyPlan,
    billsWindowEnd: '2026-12-31',
    lines: [
      {
        key: 'fixed:fix-house',
        section: 'fixed',
        kindId: null,
        walletId: 'w-house',
        amount: 40_000_000,
        reason: 'fixed_rule',
        locked: false,
      },
      {
        key: 'bill:rule-bill',
        section: 'bills',
        kindId: null,
        walletId: null,
        amount: 2_400_000,
        reason: 'bill',
        locked: false,
      },
      {
        key: 'split:k-sav:w-sav',
        section: 'split',
        kindId: 'category:k-sav',
        walletId: 'w-sav',
        amount: 5_010_000,
        reason: 'under',
        pctOff: 28,
        locked: false,
      },
      {
        key: 'split:k-etf:w-ssi',
        section: 'split',
        kindId: 'category:k-etf',
        walletId: 'w-ssi',
        amount: 1_200_000,
        reason: 'recurring',
        locked: false,
      },
      {
        key: 'split:k-stk:w-ssi',
        section: 'split',
        kindId: 'category:k-stk',
        walletId: 'w-ssi',
        amount: 800_000,
        reason: 'on_target',
        locked: false,
      },
      {
        key: 'split:k-cry:w-binance',
        section: 'split',
        kindId: 'category:k-cry',
        walletId: 'w-binance',
        amount: 590_000,
        reason: 'over',
        pctOff: 22,
        locked: false,
      },
      {
        key: 'split:k-cry:w-okx',
        section: 'split',
        kindId: 'category:k-cry',
        walletId: 'w-okx',
        amount: 0,
        reason: 'not_in_plan',
        locked: false,
      },
    ],
    transfers: [
      { walletId: 'w-house', amount: 40_000_000, parts: [{ kindId: null, amount: 40_000_000 }] },
      { walletId: 'w-sav', amount: 5_010_000, parts: [{ kindId: 'category:k-sav', amount: 5_010_000 }] },
      {
        walletId: 'w-ssi',
        amount: 2_000_000,
        parts: [
          { kindId: 'category:k-etf', amount: 1_200_000 },
          { kindId: 'category:k-stk', amount: 800_000 },
        ],
      },
      { walletId: 'w-binance', amount: 590_000, parts: [{ kindId: 'category:k-cry', amount: 590_000 }] },
    ],
    advice: [],
    ...overrides,
  };
}

const paydayPlannedItem: PlannedItemView = {
  id: 'pi-payday-1',
  kind: 'alloc_suggestion',
  ruleId: null,
  dueOn: '2026-11-30',
  draft: null,
  status: 'waiting',
  meta: {
    planId: 'p-monthly',
    amount: 50_000_000,
    sourceWalletId: 'w-bank',
    name: 'Lương',
  },
  createdOn: '2026-11-30',
};

const ssiTransferItem: PlannedItemView = {
  id: 'pi-transfer-ssi',
  kind: 'alloc_transfer',
  ruleId: null,
  dueOn: '2026-11-30',
  draft: {
    type: 'transfer',
    walletId: 'w-bank',
    toWalletId: 'w-ssi',
    amount: 2_000_000,
    tags: [],
    note: null,
    excludeFromReports: true,
  },
  status: 'waiting',
  meta: {
    planId: 'p-monthly',
    suggestionItemId: 'pi-payday-1',
    sourceWalletId: 'w-bank',
    parts: [
      { kindId: 'category:k-stk', amount: 800_000 },
      { kindId: 'category:k-etf', amount: 1_200_000 },
    ],
  },
  createdOn: '2026-11-30',
};

function baseHandlers(extra: Record<string, unknown> = {}) {
  return {
    'GET /api/me': meOn,
    'GET /api/me/ledger': ledger,
    'GET /api/trips/t-led': ledgerView(),
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': { categories: kindCategories, recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/recurring': { rules: [etfRule, billRule] },
    'GET /api/me/personal/planned': { items: [paydayPlannedItem] },
    'GET /api/me/personal/allocation/plans': { plans: [monthlyPlan, cautiousPlan] },
    ...extra,
  };
}

describe('AllocSuggestScreen', () => {
  it('renders sections in order fixed -> bills -> split, reason copy per ReasonCode, disclaimer once, and hides advice when empty', async () => {
    const allReasonsSuggestion = makeSuggestion({
      lines: [
        {
          key: 'fixed:f1',
          section: 'fixed',
          kindId: null,
          walletId: 'w-house',
          amount: 20_000_000,
          reason: 'fixed',
          locked: false,
        },
        {
          key: 'fixed:f2',
          section: 'fixed',
          kindId: null,
          walletId: 'w-house',
          amount: 10_000_000,
          reason: 'fixed_rule',
          locked: false,
        },
        {
          key: 'priority:w-sav',
          section: 'fixed',
          kindId: 'category:k-sav',
          walletId: 'w-sav',
          amount: 5_000_000,
          reason: 'priority_fund',
          locked: false,
        },
        {
          key: 'fixed:f3',
          section: 'fixed',
          kindId: null,
          walletId: 'w-sav',
          amount: 0,
          reason: 'short',
          locked: false,
        },
        {
          key: 'bill:rule-bill',
          section: 'bills',
          kindId: null,
          walletId: null,
          amount: 2_400_000,
          reason: 'bill',
          locked: false,
        },
        {
          key: 'split:k-sav:w-sav',
          section: 'split',
          kindId: 'category:k-sav',
          walletId: 'w-sav',
          amount: 5_010_000,
          reason: 'under',
          pctOff: 28,
          locked: false,
        },
        {
          key: 'split:k-etf:w-ssi',
          section: 'split',
          kindId: 'category:k-etf',
          walletId: 'w-ssi',
          amount: 1_200_000,
          reason: 'recurring',
          locked: false,
        },
        {
          key: 'split:k-stk:w-ssi',
          section: 'split',
          kindId: 'category:k-stk',
          walletId: 'w-ssi',
          amount: 800_000,
          reason: 'on_target',
          locked: false,
        },
        {
          key: 'split:k-cry:w-binance',
          section: 'split',
          kindId: 'category:k-cry',
          walletId: 'w-binance',
          amount: 590_000,
          reason: 'over',
          pctOff: 22,
          locked: false,
        },
        {
          key: 'split:k-cry:w-okx',
          section: 'split',
          kindId: 'category:k-cry',
          walletId: 'w-okx',
          amount: 0,
          reason: 'not_in_plan',
          locked: false,
        },
      ],
      advice: [],
    });

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': allReasonsSuggestion,
      }),
    );

    renderVi('/allocation/suggest?amount=50000000');

    const fixedSec = await screen.findByTestId('alloc-section-fixed');
    const billsSec = screen.getByTestId('alloc-section-bills');
    const splitSec = screen.getByTestId('alloc-section-split');

    expect(
      fixedSec.compareDocumentPosition(billsSec) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      billsSec.compareDocumentPosition(splitSec) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Every ReasonCode copy
    expect(within(fixedSec).getByText('Cố định')).toBeInTheDocument();
    expect(within(fixedSec).getByText('Cố định · đã có lệnh định kỳ')).toBeInTheDocument();
    expect(within(fixedSec).getByText('Ưu tiên lấp đầy')).toBeInTheDocument();
    expect(within(fixedSec).getByText('Không đủ')).toBeInTheDocument();
    expect(within(billsSec).getByText(/Hóa đơn đến 31\/12/)).toBeInTheDocument();
    expect(
      within(splitSec).getByText('Đang dưới mục tiêu 28% nên được nhiều hơn'),
    ).toBeInTheDocument();
    expect(
      within(splitSec).getByText('Đang vượt mục tiêu 22% nên được ít hơn lần này'),
    ).toBeInTheDocument();
    expect(within(splitSec).getByText(/Gần đúng mục tiêu/)).toBeInTheDocument();
    expect(within(splitSec).getByText(/Lệnh mua định kỳ/)).toBeInTheDocument();
    expect(within(splitSec).getByText(/Không có trong kế hoạch/)).toBeInTheDocument();

    // Disclaimer rendered once
    expect(screen.getAllByTestId('alloc-disclaimer')).toHaveLength(1);
    expect(screen.getByTestId('alloc-disclaimer')).toHaveTextContent(
      'Đây là phép tính trên mục tiêu của chính bạn, không phải lời khuyên tài chính. CoinCrew không chuyển tiền.',
    );

    // Advice card absent when advice is empty
    expect(screen.queryByTestId('alloc-advice-card')).not.toBeInTheDocument();
  });

  it('editing Crypto locks it (alloc-lock-<key>), re-queries with locks, and keeps footer count accurate', async () => {
    const user = userEvent.setup();
    const suggestCalls: SuggestRequest[] = [];

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': (init: RequestInit | undefined) => {
          const req = JSON.parse(String(init?.body ?? '{}')) as SuggestRequest;
          suggestCalls.push(req);
          const lockedCry = req.locks?.['split:k-cry:w-binance'];
          if (lockedCry !== undefined) {
            const base = makeSuggestion();
            const lines = base.lines.map((l) => {
              if (l.key === 'split:k-cry:w-binance') {
                return { ...l, amount: lockedCry, locked: true };
              }
              if (l.key === 'split:k-sav:w-sav') {
                return { ...l, amount: 5_010_000 - (lockedCry - 590_000) };
              }
              return l;
            });
            return Response.json({
              ...base,
              lines,
              transfers: [
                { walletId: 'w-house', amount: 40_000_000, parts: [{ kindId: null, amount: 40_000_000 }] },
                {
                  walletId: 'w-sav',
                  amount: 5_010_000 - (lockedCry - 590_000),
                  parts: [{ kindId: 'category:k-sav', amount: 5_010_000 - (lockedCry - 590_000) }],
                },
                {
                  walletId: 'w-ssi',
                  amount: 2_000_000,
                  parts: [
                    { kindId: 'category:k-etf', amount: 1_200_000 },
                    { kindId: 'category:k-stk', amount: 800_000 },
                  ],
                },
                { walletId: 'w-binance', amount: lockedCry, parts: [{ kindId: 'category:k-cry', amount: lockedCry }] },
              ],
            });
          }
          return Response.json(makeSuggestion());
        },
      }),
    );

    renderVi('/allocation/suggest?amount=50000000');

    const cryptoInput = await screen.findByTestId('alloc-input-split:k-cry:w-binance');
    expect(screen.getByTestId('alloc-transfers-count')).toHaveTextContent(
      '4 lệnh chuyển sẽ vào Chờ xác nhận',
    );

    await user.clear(cryptoInput);
    await user.type(cryptoInput, '1000000{Enter}');

    await waitFor(() => {
      expect(
        suggestCalls.some((c) => c.locks?.['split:k-cry:w-binance'] === 1_000_000),
      ).toBe(true);
    });

    expect(await screen.findByTestId('alloc-lock-split:k-cry:w-binance')).toBeInTheDocument();
    expect(screen.getByTestId('alloc-transfers-count')).toHaveTextContent(
      '4 lệnh chuyển sẽ vào Chờ xác nhận',
    );
  });

  it('shows lockMismatch and disables primary button when suggest returns 409 { diff }', async () => {
    const user = userEvent.setup();

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': (init: RequestInit | undefined) => {
          const req = JSON.parse(String(init?.body ?? '{}')) as SuggestRequest;
          if (req.locks && Object.keys(req.locks).length > 0) {
            return Response.json(
              {
                error: { code: 'CONFLICT', message: 'Locked lines differ from total by 500000' },
                diff: 500_000,
              },
              { status: 409 },
            );
          }
          return Response.json(makeSuggestion());
        },
      }),
    );

    renderVi('/allocation/suggest?amount=50000000');

    const cryptoInput = await screen.findByTestId('alloc-input-split:k-cry:w-binance');
    await user.clear(cryptoInput);
    await user.type(cryptoInput, '20000000{Enter}');

    const mismatch = await screen.findByTestId('alloc-lock-mismatch');
    expect(mismatch).toHaveTextContent('còn lệch +500.000₫');
    expect(screen.getByTestId('alloc-accept-btn')).toBeDisabled();
  });

  it('shows advice card only when advice.length > 0 with link to rule', async () => {
    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion({
          advice: [
            {
              ruleId: 'rule-etf',
              kindId: 'category:k-etf',
              current: 2_000_000,
              suggested: 1_200_000,
            },
          ],
        }),
      }),
    );

    renderVi('/allocation/suggest?amount=50000000');

    const adviceCard = await screen.findByTestId('alloc-advice-card');
    expect(adviceCard).toHaveTextContent('2.000.000₫');
    expect(adviceCard).toHaveTextContent('1.200.000₫');
    const editLink = within(adviceCard).getByRole('link', { name: 'Sửa lệnh' });
    expect(editLink).toHaveAttribute('href', '/recurring/rule-etf');
  });

  it('Accept calls accept endpoint with merged wallets and navigates to /recurring with snackbar', async () => {
    const user = userEvent.setup();
    const acceptCalls: AcceptRequest[] = [];

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion(),
        'POST /api/me/personal/allocation/accept': (init: RequestInit | undefined) => {
          const body = JSON.parse(String(init?.body ?? '{}')) as AcceptRequest;
          acceptCalls.push(body);
          return Response.json({ items: [], created: body.lines.length });
        },
      }),
    );

    renderVi(
      '/allocation/suggest?itemId=pi-payday-1',
      <>
        <App />
        <FullLocationProbe />
      </>,
    );

    const acceptBtn = await screen.findByTestId('alloc-accept-btn');
    await waitFor(() => expect(acceptBtn).toBeEnabled());
    await user.click(acceptBtn);

    await waitFor(() => {
      expect(acceptCalls).toHaveLength(1);
    });

    expect(acceptCalls[0]).toMatchObject({
      suggestionItemId: 'pi-payday-1',
      amount: 50_000_000,
      planId: 'p-monthly',
      sourceWalletId: 'w-bank',
    });
    const ssiLine = acceptCalls[0]!.lines.find((l) => l.walletId === 'w-ssi');
    expect(ssiLine).toEqual({
      walletId: 'w-ssi',
      amount: 2_000_000,
      parts: [
        { kindId: 'category:k-etf', amount: 1_200_000 },
        { kindId: 'category:k-stk', amount: 800_000 },
      ],
    });

    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent('/recurring');
    });
    expect(screen.getByText('Đã đưa 4 lệnh chuyển vào Chờ xác nhận')).toBeInTheDocument();
  });

  it('switching plan re-queries suggestion with the chosen planId', async () => {
    const user = userEvent.setup();
    const suggestCalls: SuggestRequest[] = [];

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': (init: RequestInit | undefined) => {
          const req = JSON.parse(String(init?.body ?? '{}')) as SuggestRequest;
          suggestCalls.push(req);
          const plan = req.planId === 'p-cautious' ? cautiousPlan : monthlyPlan;
          return Response.json(makeSuggestion({ plan }));
        },
      }),
    );

    renderVi('/allocation/suggest?amount=50000000');

    const planSwitch = await screen.findByTestId('alloc-plan-switch');
    expect(planSwitch).toHaveTextContent('Hằng tháng');

    await user.click(planSwitch);
    const cautiousOption = await screen.findByRole('button', { name: /Thận trọng/ });
    await user.click(cautiousOption);

    await waitFor(() => {
      expect(suggestCalls.some((c) => c.planId === 'p-cautious')).toBe(true);
    });
    expect(screen.getByTestId('alloc-plan-switch')).toHaveTextContent('Thận trọng');
  });

  it('labels split lines and transfer parts from the key type: asset name, wallet name, category name', async () => {
    const btc = { id: 'a-btc', name: 'BTC', unit: 'BTC', groupName: 'Crypto', decimals: 8, icon: null, hidden: false, sortOrder: 0, entryCount: 1 };
    const typedSuggestion = makeSuggestion({
      total: 3_000_000,
      lines: [
        { key: 'split:asset:a-btc:w-binance', section: 'split', kindId: 'asset:a-btc', walletId: 'w-binance', amount: 1_000_000, reason: 'on_target', locked: false },
        { key: 'split:wallet:w-sav:w-sav', section: 'split', kindId: 'wallet:w-sav', walletId: 'w-sav', amount: 1_000_000, reason: 'on_target', locked: false },
        { key: 'split:category:k-cry:w-okx', section: 'split', kindId: 'category:k-cry', walletId: 'w-okx', amount: 1_000_000, reason: 'on_target', locked: false },
      ],
      transfers: [],
      advice: [],
    });
    const btcTransferItem: PlannedItemView = {
      ...ssiTransferItem,
      id: 'pi-transfer-binance',
      draft: { ...ssiTransferItem.draft!, toWalletId: 'w-binance', amount: 1_000_000 },
      meta: { ...ssiTransferItem.meta, parts: [{ kindId: 'asset:a-btc', amount: 1_000_000 }] },
    };
    mockApi(
      baseHandlers({
        'GET /api/me/personal/assets': { assets: [btc] },
        'GET /api/me/personal/planned': { items: [paydayPlannedItem, btcTransferItem] },
        'POST /api/me/personal/allocation/suggest': typedSuggestion,
      }),
    );

    renderVi('/allocation/suggest?amount=3000000');

    const split = await screen.findByTestId('alloc-section-split');
    await waitFor(() => {
      expect(within(split).getByTestId('alloc-line-split:asset:a-btc:w-binance')).toHaveTextContent('BTC');
    });
    expect(within(split).getByTestId('alloc-line-split:wallet:w-sav:w-sav')).toHaveTextContent(
      wallets.find((w) => w.id === 'w-sav')!.name,
    );
    expect(within(split).getByTestId('alloc-line-split:category:k-cry:w-okx')).toHaveTextContent('Crypto');
    expect(split).not.toHaveTextContent('asset:a-btc');
    expect(split).not.toHaveTextContent('wallet:w-sav');
  });

  it('PlannedItemCard labels an asset part of an alloc_transfer by the asset name', async () => {
    const btc = { id: 'a-btc', name: 'BTC', unit: 'BTC', groupName: 'Crypto', decimals: 8, icon: null, hidden: false, sortOrder: 0, entryCount: 1 };
    const btcTransferItem: PlannedItemView = {
      ...ssiTransferItem,
      id: 'pi-transfer-binance',
      draft: { ...ssiTransferItem.draft!, toWalletId: 'w-binance', amount: 1_000_000 },
      meta: { ...ssiTransferItem.meta, parts: [{ kindId: 'asset:a-btc', amount: 1_000_000 }] },
    };
    mockApi(
      baseHandlers({
        'GET /api/me/personal/assets': { assets: [btc] },
        'GET /api/me/personal/planned': { items: [btcTransferItem] },
      }),
    );

    renderCard(btcTransferItem, [btc]);

    const card = await screen.findByTestId('planned-item-pi-transfer-binance');
    await waitFor(() => expect(card).toHaveTextContent('BTC'));
    expect(card).not.toHaveTextContent('asset:a-btc');
  });

  it('PlannedItemCard renders alloc_suggestion as link to /allocation/suggest?itemId=... and alloc_transfer with wallet and kinds', async () => {
    mockApi(
      baseHandlers({
        'GET /api/me/personal/planned': { items: [paydayPlannedItem, ssiTransferItem] },
      }),
    );

    renderCard(paydayPlannedItem);

    const suggestionCard = await screen.findByTestId('planned-item-pi-payday-1');
    const suggestLink = within(suggestionCard).getByRole('link', { name: /50\.000\.000₫/ });
    expect(suggestLink).toHaveAttribute('href', '/allocation/suggest?itemId=pi-payday-1');

    renderCard(ssiTransferItem);
    const transferCard = await screen.findByTestId('planned-item-pi-transfer-ssi');
    expect(transferCard).toHaveTextContent('Chuyển 2.000.000₫ → SSI');
    await waitFor(() => {
      expect(transferCard).toHaveTextContent('Cổ phiếu');
      expect(transferCard).toHaveTextContent('ETF');
    });
  });
});
