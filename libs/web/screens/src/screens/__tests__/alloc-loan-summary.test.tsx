import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import type {
  AllocLoanSummary,
  AllocPlanView,
  CategoryView,
  ContractLoanBase,
  ContractLoanPlannerResponse,
  PlannedItemView,
  SuggestRequest,
  SuggestResponse,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { tripView } from '../../test/fixtures';
import { App } from '../../App';
import { hideUndo } from '../../components/UndoSnackbarHost';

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

const samplePlannerResponse: ContractLoanPlannerResponse = {
  incomeEstimate: {
    amount: 58_400_000,
    months: ['2026-09', '2026-10', '2026-11'],
  },
  paydayDay: 26,
  loans: [],
};

const sampleLoan: ContractLoanBase = {
  id: 'loan-main',
  name: 'Techcombank – HĐ chính',
  lender: 'Techcombank',
  principal: 2_600_000_000,
  startDate: '2024-03-25',
  endDate: '2046-03-25',
  interest: { kind: 'yearly', mmdd: '12-25', every: 1 },
  principalMode: 'free',
  graceEnd: null,
  shortenOnPrepay: false,
  dayCount: 'skip_first',
  feeFreePerYear: 0,
  minPrepay: 0,
  minPrincipalPerYear: 0,
  paidBy: 'owner',
  fundWalletId: 'w-house',
  archivedAt: null,
  rates: [
    {
      id: 'rate-1',
      fromDate: '2024-03-25',
      partAMicro: 95_000,
      partBMicro: 0,
    },
  ],
  fees: [],
  figures: [],
  state: {
    principalLeft: 2_400_000_000,
    interestAccrued: 180_000_000,
    interestOverdue: 0,
    lastInterestDate: '2025-12-25',
    nextInterestDate: '2027-12-25',
    nextInterestEstimate: 238_500_000,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2024-03-25T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

function makeSuggestion(loanSummary: AllocLoanSummary | null | undefined): SuggestResponse {
  return {
    total: 60_000_000,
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
    ...(loanSummary !== undefined ? { loanSummary } : {}),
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
    'GET /api/me/personal/loans': { loans: [sampleLoan] },
    'GET /api/me/personal/loans/planner': samplePlannerResponse,
    ...extra,
  };
}

describe('AllocSuggestScreen loanSummary', () => {
  it('renders payday basis bullets in display order (income, interest + depositBefore, principal, cover, assets) and sends basis=payday', async () => {
    const suggestCalls: SuggestRequest[] = [];
    const paydaySummary: AllocLoanSummary = {
      basis: 'payday',
      income: 60_000_000,
      incomeSource: 'actual',
      // API returns items in funding order: interest -> cover -> principal -> assets
      items: [
        {
          kind: 'interest',
          loanId: 'loan-main',
          loanName: 'Techcombank – HĐ chính',
          amount: 19_900_000,
          short: 0,
          depositBefore: '2027-12-20',
        },
        {
          kind: 'cover',
          walletId: 'w-house',
          walletName: 'Quỹ nhà',
          amount: 3_200_000,
          short: 0,
          coverMonths: 12,
          stressMicro: 20_000,
          rateMicro: 110_000,
        },
        {
          kind: 'principal',
          loanId: 'loan-main',
          loanName: 'Techcombank – HĐ chính',
          amount: 15_100_000,
          short: 0,
        },
        {
          kind: 'assets',
          amount: 21_800_000,
        },
      ],
    };

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': (init?: RequestInit) => {
          suggestCalls.push(JSON.parse(String(init?.body ?? '{}')) as SuggestRequest);
          return Response.json(makeSuggestion(paydaySummary));
        },
      }),
    );

    renderVi('/allocation/suggest?itemId=pi-payday-1');

    const card = await screen.findByTestId('alloc-loan-summary');
    const items = within(card).getAllByRole('listitem');
    expect(items).toHaveLength(5);

    expect(items[0]).toHaveTextContent('Thu nhập kỳ này: 60.000.000₫');
    expect(items[1]).toHaveTextContent(
      'Phân bổ 19.900.000₫ để dành lãi Techcombank – HĐ chính → gửi kỳ hạn đáo hạn trước 20/12/2027',
    );
    expect(items[2]).toHaveTextContent('Phân bổ 15.100.000₫ trả gốc Techcombank – HĐ chính');
    expect(items[3]).toHaveTextContent(
      'Quỹ nhà · thêm 3.200.000₫ để giữ đủ 12 tháng lãi (lãi suất 11,0% +2%)',
    );
    expect(items[4]).toHaveTextContent('Phân bổ 21.800.000₫ vào tài sản');

    await waitFor(() => {
      expect(suggestCalls.some((c) => c.basis === 'payday' && c.amount === 60_000_000)).toBe(true);
    });
  });

  it('uses planner incomeEstimate.amount before payday, sends basis=estimate, and renders estimate bullets', async () => {
    const suggestCalls: SuggestRequest[] = [];
    const estimateSummary: AllocLoanSummary = {
      basis: 'estimate',
      income: 58_400_000,
      incomeSource: 'average',
      items: [
        {
          kind: 'interest',
          loanId: 'loan-main',
          loanName: 'Techcombank – HĐ chính',
          amount: 19_900_000,
          short: 0,
          depositBefore: '2027-12-20',
        },
        {
          kind: 'cover',
          walletId: 'w-house',
          walletName: 'Quỹ nhà',
          amount: 0,
          short: 0,
          coverMonths: 12,
          stressMicro: 20_000,
          rateMicro: 95_000,
        },
        {
          kind: 'principal',
          loanId: 'loan-main',
          loanName: 'Techcombank – HĐ chính',
          amount: 15_100_000,
          short: 0,
        },
        {
          kind: 'assets',
          amount: 23_400_000,
        },
      ],
    };

    mockApi(
      baseHandlers({
        'GET /api/me/personal/planned': { items: [] },
        'POST /api/me/personal/allocation/suggest': (init?: RequestInit) => {
          suggestCalls.push(JSON.parse(String(init?.body ?? '{}')) as SuggestRequest);
          return Response.json(makeSuggestion(estimateSummary));
        },
      }),
    );

    renderVi('/allocation/suggest');

    const card = await screen.findByTestId('alloc-loan-summary');
    const items = within(card).getAllByRole('listitem');
    expect(items).toHaveLength(5);

    expect(items[0]).toHaveTextContent('Thu nhập ước tính mỗi kỳ: 58.400.000₫ (TB 3 tháng)');
    expect(items[1]).toHaveTextContent(
      'Có thể phân bổ 19.900.000₫ để dành lãi Techcombank – HĐ chính',
    );
    expect(items[1]).not.toHaveTextContent('→ gửi kỳ hạn đáo hạn trước');
    expect(items[2]).toHaveTextContent('Có thể phân bổ 15.100.000₫ trả gốc Techcombank – HĐ chính');
    expect(items[3]).toHaveTextContent(
      'Quỹ nhà đã đủ phần dự phòng 12 tháng lãi (lãi +2%) · không cần bổ sung dự phòng',
    );
    expect(items[4]).toHaveTextContent('Có thể phân bổ 23.400.000₫ vào tài sản');

    await waitFor(() => {
      expect(suggestCalls.some((c) => c.basis === 'estimate' && c.amount === 58_400_000)).toBe(true);
    });
    expect(screen.getByTestId('alloc-suggest-amount')).toHaveTextContent('58.400.000₫');
  });

  it('shows shortfall suffix "· thiếu" when interest saving is short', async () => {
    const shortSummary: AllocLoanSummary = {
      basis: 'payday',
      income: 15_000_000,
      incomeSource: 'actual',
      items: [
        {
          kind: 'interest',
          loanId: 'loan-main',
          loanName: 'Techcombank – HĐ chính',
          amount: 15_000_000,
          short: 4_900_000,
          depositBefore: '2027-12-20',
        },
        {
          kind: 'assets',
          amount: 0,
        },
      ],
    };

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion(shortSummary),
      }),
    );

    renderVi('/allocation/suggest?itemId=pi-payday-1');

    const card = await screen.findByTestId('alloc-loan-summary');
    const items = within(card).getAllByRole('listitem');
    expect(items[1]).toHaveTextContent('· thiếu 4.900.000₫');
  });

  it('renders no loanSummary card when loanSummary is null', async () => {
    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion(null),
      }),
    );

    renderVi('/allocation/suggest?amount=50000000');

    await screen.findByTestId('alloc-section-split');
    expect(screen.queryByTestId('alloc-loan-summary')).not.toBeInTheDocument();
  });

  it('renders warning link to /loans/<loanId> when interest/principal item has noFund: true', async () => {
    const noFundSummary: AllocLoanSummary = {
      basis: 'payday',
      income: 60_000_000,
      incomeSource: 'actual',
      items: [
        {
          kind: 'interest',
          loanId: 'loan-main',
          loanName: 'Techcombank – HĐ chính',
          amount: 0,
          short: 0,
          depositBefore: '2027-12-20',
          noFund: true,
        },
        {
          kind: 'principal',
          loanId: 'loan-main',
          loanName: 'Techcombank – HĐ chính',
          amount: 0,
          short: 0,
          noFund: true,
        },
        {
          kind: 'assets',
          amount: 60_000_000,
        },
      ],
    };

    mockApi(
      baseHandlers({
        'POST /api/me/personal/allocation/suggest': makeSuggestion(noFundSummary),
      }),
    );

    renderVi('/allocation/suggest?itemId=pi-payday-1');

    const card = await screen.findByTestId('alloc-loan-summary');
    const items = within(card).getAllByRole('listitem');
    // income + 1 deduplicated noFund warning + assets
    expect(items).toHaveLength(3);

    const warningLink = within(items[1]!).getByRole('link', {
      name: 'Chưa chọn ví tiết kiệm cho khoản vay này — chọn ở trang khoản vay',
    });
    expect(warningLink).toHaveAttribute('href', '/loans/loan-main');
    expect(card).not.toHaveTextContent('để dành lãi');
    expect(card).not.toHaveTextContent('trả gốc');
  });

  it('uses the actual fund wallet name in coverOk, names fixed loan lines with shortfall, and hides 0₫ assets bullet when nothing is short', async () => {
    const customCoverSummary: AllocLoanSummary = {
      basis: 'estimate',
      income: 35_000_000,
      incomeSource: 'average',
      items: [
        {
          kind: 'interest',
          loanId: 'loan-main',
          loanName: 'Techcombank – HĐ chính',
          amount: 20_000_000,
          short: 0,
          depositBefore: '2027-12-20',
        },
        {
          kind: 'cover',
          walletId: 'w-house',
          walletName: 'Quỹ dự phòng riêng',
          amount: 0,
          short: 0,
          coverMonths: 12,
          stressMicro: 20_000,
          rateMicro: 95_000,
        },
        {
          kind: 'principal',
          loanId: 'loan-main',
          loanName: 'Techcombank – HĐ chính',
          amount: 15_000_000,
          short: 0,
        },
        {
          kind: 'assets',
          amount: 0,
        },
      ],
    };

    const sug: SuggestResponse = {
      ...makeSuggestion(customCoverSummary),
      lines: [
        {
          key: 'fixed:loan-int:loan-main',
          section: 'fixed',
          kindId: null,
          walletId: 'w-house',
          amount: 20_000_000,
          reason: 'fixed',
          locked: false,
        },
        {
          key: 'fixed:loan-prin:loan-main',
          section: 'fixed',
          kindId: null,
          walletId: 'w-house',
          amount: 15_000_000,
          reason: 'fixed',
          locked: false,
        },
      ],
    };

    mockApi(
      baseHandlers({
        'GET /api/me/personal/planned': { items: [] },
        'POST /api/me/personal/allocation/suggest': sug,
      }),
    );

    renderVi('/allocation/suggest');

    const card = await screen.findByTestId('alloc-loan-summary');
    expect(card).toHaveTextContent(
      'Quỹ dự phòng riêng đã đủ phần dự phòng 12 tháng lãi (lãi +2%) · không cần bổ sung dự phòng',
    );
    expect(card).not.toHaveTextContent('Quỹ nhà đã đủ');
    expect(card).not.toHaveTextContent('vào tài sản');

    const intLine = screen.getByTestId('alloc-line-fixed:loan-int:loan-main');
    expect(intLine).toHaveTextContent('Để dành lãi');
    expect(intLine).toHaveTextContent('Techcombank – HĐ chính → Quỹ nhà');

    const prinLine = screen.getByTestId('alloc-line-fixed:loan-prin:loan-main');
    expect(prinLine).toHaveTextContent('Trả gốc');
    expect(prinLine).toHaveTextContent('Techcombank – HĐ chính → Quỹ nhà');
  });
});

describe('AllocPlansScreen loan funding UI cleanup', () => {
  it('keeps the loans section and fixed-day trigger while omitting loan funding mode and adopted-line controls', async () => {
    mockApi(baseHandlers());

    renderVi('/allocation/plans');

    expect(await screen.findByTestId('loans-section')).toBeInTheDocument();
    expect(await screen.findByTestId('loan-row')).toHaveTextContent('Techcombank – HĐ chính');
    expect(screen.getByTestId('alloc-adv-trigger')).toHaveTextContent('Ngày 26 hằng tháng');

    // No loan-specific off-the-top vs share or adopted-line sync controls
    expect(screen.queryByText(/Cập nhật dòng lương/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Đang áp dụng/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('loan-funding-mode')).not.toBeInTheDocument();
  });
});
