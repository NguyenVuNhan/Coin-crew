import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  AllocPlanView,
  CategoryView,
  ContractLoanBase,
  PlannedItemView,
  RecurringRuleView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { PersonalSettingsMenu } from '../../components/PersonalSettingsMenu';

vi.mock('@cc/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/core')>();
  return {
    ...actual,
    vnDate: () => '2026-11-28',
  };
});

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

const wallets: WalletDetailView[] = [
  {
    id: 'w-bank',
    name: 'Ví ngân hàng',
    currency: 'VND',
    balance: 20_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 20_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'bank',
    sortOrder: 0,
    archived: false,
    entryCount: 5,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  { id: 'cat-rent', parentId: null, type: 'expense', name: 'Tiền nhà', icon: 'home', hidden: false, sortOrder: 0 },
  { id: 'cat-salary', parentId: null, type: 'income', name: 'Lương', icon: 'briefcase', hidden: false, sortOrder: 1 },
];

const rentRule: RecurringRuleView = {
  id: 'r-rent',
  draft: {
    type: 'expense',
    walletId: 'w-bank',
    categoryId: 'cat-rent',
    amount: 6_000_000,
    tags: [],
    note: null,
  },
  schedule: {
    unit: 'month',
    every: 1,
    monthDay: 4,
    startDate: '2026-01-04',
    end: { kind: 'never' },
  },
  askMe: false,
  status: 'active',
  pausedReason: null,
  nextDueOn: '2026-12-04',
  lastConfirmedOn: '2026-11-04',
};

const paydayPlan: AllocPlanView = {
  id: 'plan-1',
  name: 'Chia lương tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  priorityCapPct: 50,
  trigger: {
    ruleId: null,
    categoryId: 'cat-salary',
    walletId: 'w-bank',
    dayOfMonth: null,
  },
  fixed: [],
  kinds: [
    {
      targetType: 'category',
      targetId: 'cat-rent',
      targetBps: 10_000,
      services: [],
    },
  ],
  loans: [],
};

const sampleLoan: ContractLoanBase = {
  id: 'loan-1',
  name: 'Vay mua nhà',
  lender: 'VCB',
  principal: 1_000_000_000,
  startDate: '2025-01-01',
  endDate: '2035-01-01',
  interest: { kind: 'monthly', day: 5 },
  principalMode: 'equal',
  graceEnd: null,
  shortenOnPrepay: true,
  dayCount: 'skip_first',
  feeFreePerYear: 0,
  minPrepay: 0,
  minPrincipalPerYear: 0,
  paidBy: 'owner',
  fundWalletId: null,
  archivedAt: null,
  rates: [
    {
      id: 'rate-1',
      fromDate: '2025-01-01',
      partAMicro: 8_500_000,
      partBMicro: 0,
    },
  ],
  fees: [],
  figures: [],
  state: {
    principalLeft: 800_000_000,
    interestAccrued: 0,
    interestOverdue: 0,
    lastInterestDate: null,
    nextInterestDate: '2026-12-05',
    nextInterestEstimate: 5_000_000,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
};

function stubApis(opts: {
  rules?: RecurringRuleView[];
  planned?: PlannedItemView[];
  plans?: AllocPlanView[];
  loans?: ContractLoanBase[];
}) {
  return mockApi({
    'GET /api/me': meOn,
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': { categories, recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/holdings': { holdings: [] },
    'GET /api/me/personal/recurring/rules': { rules: opts.rules ?? [] },
    'GET /api/me/personal/planned': { items: opts.planned ?? [] },
    'GET /api/me/personal/allocation/plans': { plans: opts.plans ?? [] },
    'GET /api/me/personal/loans': { loans: opts.loans ?? [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
  });
}

function renderAppVi(route: string) {
  const utils = renderAt(<App />, { route, path: '*' });
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('Recurring plan hub (B5)', () => {
  it('renders upcoming summary, rules, payday plans with Nâng cao, and loans sections in order', async () => {
    stubApis({
      rules: [rentRule],
      plans: [paydayPlan],
      loans: [sampleLoan],
    });
    renderAppVi('/recurring');

    const upcoming = await screen.findByTestId('recurring-upcoming');
    const rules = screen.getByTestId('recurring-rules');
    const plans = screen.getByTestId('recurring-plans');
    const loans = screen.getByTestId('recurring-loans');

    // DOM order: upcoming -> rules -> plans -> loans
    expect(upcoming.compareDocumentPosition(rules) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rules.compareDocumentPosition(plans) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(plans.compareDocumentPosition(loans) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Rules section
    expect(within(rules).getByText('Quy tắc')).toBeInTheDocument();
    expect(within(rules).getByTestId('rule-row-r-rent')).toBeInTheDocument();

    // Payday plans section with Nâng cao badge and link to plan screen
    expect(within(plans).getByText('Kế hoạch ngày lương')).toBeInTheDocument();
    expect(within(plans).getByText('Nâng cao')).toBeInTheDocument();
    const planRow = await within(plans).findByTestId('recurring-plan-row-plan-1');
    expect(planRow).toHaveAttribute('href', '/allocation/plans?plan=plan-1');
    expect(planRow).toHaveTextContent('Chia lương tháng');

    // Loans section keeps loans-section testid and links to loan detail
    const loansSection = within(loans).getByTestId('loans-section');
    expect(within(loansSection).getByText('Khoản vay')).toBeInTheDocument();
    const loanRow = await within(loansSection).findByTestId('loan-row');
    expect(loanRow).toHaveAttribute('href', '/loans/loan-1');
    expect(loanRow).toHaveTextContent('Vay mua nhà');
  });

  it('shows empty state with create link when there are no payday plans', async () => {
    stubApis({
      rules: [rentRule],
      plans: [],
      loans: [],
    });
    renderAppVi('/recurring');

    const plans = await screen.findByTestId('recurring-plans');
    expect(within(plans).getByText('Chưa có kế hoạch ngày lương.')).toBeInTheDocument();
    const createLink = within(plans).getByTestId('recurring-plans-create');
    expect(createLink).toHaveTextContent('Tạo kế hoạch');
    expect(createLink).toHaveAttribute('href', '/allocation/plans?plan=new');
  });

  it('opens the header + menu with three choices and the right destinations', async () => {
    const user = userEvent.setup();
    stubApis({ rules: [rentRule], plans: [paydayPlan], loans: [sampleLoan] });
    renderAppVi('/recurring');

    const addBtn = await screen.findByTestId('recurring-add');
    await user.click(addBtn);

    const ruleItem = await screen.findByTestId('recurring-add-rule');
    const planItem = screen.getByTestId('recurring-add-plan');
    const loanItem = screen.getByTestId('recurring-add-loan');

    expect(ruleItem).toHaveAttribute('href', '/entries/new?repeat=1');
    expect(ruleItem).toHaveTextContent('Quy tắc mới');
    expect(ruleItem).toHaveTextContent('Khoản thu chi lặp lại theo lịch');

    expect(planItem).toHaveAttribute('href', '/allocation/plans?plan=new');
    expect(planItem).toHaveTextContent('Kế hoạch ngày lương');
    expect(planItem).toHaveTextContent('Chia lương vào các ví');

    expect(loanItem).toHaveAttribute('href', '/loans/new');
    expect(loanItem).toHaveTextContent('Khoản vay');
    expect(loanItem).toHaveTextContent('Theo dõi khoản vay và tiền lãi');
  });

  it('keeps the waiting section for actions /inbox cannot do, and counts captures like the review row', async () => {
    const waitingItems: PlannedItemView[] = [
      {
        id: 'p-cap-1',
        kind: 'capture',
        ruleId: null,
        dueOn: '2026-11-28',
        draft: null,
        status: 'waiting',
        meta: null,
        createdOn: '2026-11-28',
      },
      {
        id: 'p-cap-not-payment',
        kind: 'capture',
        ruleId: null,
        dueOn: '2026-11-28',
        draft: null,
        status: 'waiting',
        meta: { notPayment: true },
        createdOn: '2026-11-28',
      },
      {
        id: 'p-alloc-1',
        kind: 'alloc_transfer',
        ruleId: null,
        dueOn: '2026-11-28',
        draft: null,
        status: 'waiting',
        meta: { groupKey: 'g1' },
        createdOn: '2026-11-28',
      },
      {
        id: 'p-alloc-2',
        kind: 'alloc_transfer',
        ruleId: null,
        dueOn: '2026-11-28',
        draft: null,
        status: 'waiting',
        meta: { groupKey: 'g1' },
        createdOn: '2026-11-28',
      },
    ];

    stubApis({
      rules: [rentRule],
      planned: waitingItems,
      plans: [],
      loans: [],
    });
    renderAppVi('/recurring');

    // The payday batch keeps its confirm screen, and the captures link counts like the review row (not-a-payment excluded).
    await screen.findByTestId('recurring-waiting');
    expect(screen.getByTestId('alloc-confirm-group')).toHaveAttribute('href', '/allocation/confirm/none~2026-11-28');
    expect(screen.getByTestId('recurring-open-inbox')).toHaveAttribute('href', '/inbox');
    expect(screen.getByTestId('recurring-open-inbox')).toHaveTextContent('1');
  });

  it('AllocPlansScreen no longer renders loans-section and keeps its Reports back link', async () => {
    stubApis({
      rules: [rentRule],
      plans: [paydayPlan],
      loans: [sampleLoan],
    });
    renderAppVi('/allocation/plans');

    await screen.findByTestId('alloc-plan-chips');
    expect(screen.queryByTestId('loans-section')).not.toBeInTheDocument();
    const backLink = screen.getByRole('link', { name: 'Quay lại' });
    expect(backLink).toHaveAttribute('href', '/reports?view=alloc');
  });

  it('PersonalSettingsMenu removes Recurring and Allocation plans while keeping the other items', async () => {
    const user = userEvent.setup();
    stubApis({ rules: [rentRule], plans: [paydayPlan], loans: [sampleLoan] });
    renderAt(<PersonalSettingsMenu />, { route: '/trips', path: '*' });
    act(() => {
      setLang('vi', false);
    });

    await user.click(screen.getByTestId('personal-settings-btn'));

    expect(await screen.findByTestId('personal-settings-wallets')).toBeInTheDocument();
    expect(screen.getByTestId('personal-settings-categories')).toBeInTheDocument();
    expect(screen.getByTestId('personal-settings-assets')).toBeInTheDocument();
    expect(screen.getByTestId('personal-settings-tags')).toBeInTheDocument();
    expect(screen.getByTestId('personal-settings-budgets')).toBeInTheDocument();
    expect(screen.getByTestId('personal-settings-capture')).toBeInTheDocument();
    expect(screen.getByTestId('personal-settings-import')).toBeInTheDocument();
    expect(screen.getByTestId('personal-settings-group-category')).toBeInTheDocument();

    expect(screen.queryByTestId('personal-settings-recurring')).not.toBeInTheDocument();
    expect(screen.queryByTestId('personal-settings-alloc-plans')).not.toBeInTheDocument();
  });
});
