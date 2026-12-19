import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  AllocPlanInput,
  AllocPlanView,
  CategoryView,
  ContractLoanBase,
  ContractLoanPlannerResponse,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { hideUndo } from '../../components/UndoSnackbarHost';

function renderVi(route: string) {
  const res = renderAt(<App />, { route });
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
    balance: 100_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 100_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 100_000_000,
    icon: 'house',
    sortOrder: 1,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  {
    id: 'k-sav',
    parentId: null,
    type: 'expense',
    name: 'Tiết kiệm',
    icon: 'piggy-bank',
    hidden: false,
    sortOrder: 0,
  },
  {
    id: 'k-inv',
    parentId: null,
    type: 'expense',
    name: 'Đầu tư',
    icon: 'trending-up',
    hidden: false,
    sortOrder: 1,
  },
];

function makeLoan(overrides: Partial<ContractLoanBase> & { id: string; name: string }): ContractLoanBase {
  return {
    lender: 'Techcombank',
    principal: 1_000_000_000,
    totalDisbursed: 1_000_000_000,
    startDate: '2025-01-01',
    endDate: '2035-01-01',
    interest: { kind: 'yearly', mmdd: '03-15', every: 1 },
    principalMode: 'free',
    graceEnd: null,
    shortenOnPrepay: true,
    dayCount: 'skip_first',
    feeFreePerYear: 0,
    minPrepay: 0,
    minPrincipalPerYear: 0,
    paidBy: 'owner',
    fundWalletId: 'w-house',
    archivedAt: null,
    rates: [{ id: 'r1', fromDate: '2025-01-01', partAMicro: 80_000, partBMicro: 0 }],
    fees: [],
    figures: [],
    state: {
      principalLeft: 900_000_000,
      interestAccrued: 0,
      interestOverdue: 0,
      lastInterestDate: null,
      nextInterestDate: '2027-03-15',
      nextInterestEstimate: 72_000_000,
      figureDiff: null,
      paidOff: false,
    },
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const sampleLoans: ContractLoanBase[] = [
  makeLoan({ id: 'loan-house', name: 'Vay mua nhà' }),
  makeLoan({ id: 'loan-car', name: 'Vay mua xe' }),
  makeLoan({ id: 'loan-wife', name: 'Vay của vợ', paidBy: 'other' }),
  makeLoan({
    id: 'loan-paid',
    name: 'Vay đã xong',
    state: {
      principalLeft: 0,
      interestAccrued: 0,
      interestOverdue: 0,
      lastInterestDate: null,
      nextInterestDate: null,
      nextInterestEstimate: 0,
      figureDiff: null,
      paidOff: true,
    },
  }),
  makeLoan({ id: 'loan-archived', name: 'Vay đã lưu trữ', archivedAt: '2026-01-01T00:00:00.000Z' }),
];

const emptyPlanner: ContractLoanPlannerResponse = {
  incomeEstimate: { amount: 40_000_000, months: ['2026-09', '2026-10', '2026-11'] },
  paydayDay: 5,
  loans: [],
};

const basePlanNoFixed: AllocPlanView = {
  id: 'p-1',
  name: 'Lương tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  priorityCapPct: 50,
  trigger: { ruleId: null, categoryId: null, walletId: 'w-bank' },
  fixed: [],
  kinds: [
    { targetType: 'category', targetId: 'k-sav', targetBps: 6000, services: [] },
    { targetType: 'category', targetId: 'k-inv', targetBps: 4000, services: [] },
  ],
  loans: [],
};

function setupApi(opts?: {
  plans?: AllocPlanView[];
  loans?: ContractLoanBase[];
  planner?: ContractLoanPlannerResponse;
  onSavePlan?: (body: AllocPlanInput) => void;
}) {
  const plans = opts?.plans ?? [basePlanNoFixed];
  const loans = opts?.loans ?? sampleLoans;
  const planner = opts?.planner ?? emptyPlanner;

  return mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/allocation/plans': () => Response.json({ plans }),
    'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    'GET /api/me/personal/categories': () => Response.json({ categories, recentIds: [] }),
    'GET /api/me/personal/recurring/rules': () => Response.json({ rules: [] }),
    'GET /api/me/personal/assets': () => Response.json({ assets: [] }),
    'GET /api/me/personal/holdings': () => Response.json({ holdings: [] }),
    'GET /api/me/personal/loans': () => Response.json({ loans }),
    'GET /api/me/personal/loans/planner': () => Response.json(planner),
    'PUT /api/me/personal/allocation/plans/p-1': (init?: RequestInit) => {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as AllocPlanInput) : undefined;
      if (parsed) opts?.onSavePlan?.(parsed);
      return Response.json({
        plan: {
          ...plans[0]!,
          kinds: parsed?.kinds ?? plans[0]!.kinds,
          loans: (parsed?.loans ?? []).map((l) => ({
            loanId: l.loanId,
            mode: l.mode,
            amount: l.amount ?? null,
            bps: l.bps ?? null,
          })),
        },
      });
    },
  });
}

describe('AllocPlansScreen loan lines', () => {
  it('fixed section hidden with no fixed lines; alloc-adv-fixed row shows under percent list', async () => {
    setupApi({ plans: [basePlanNoFixed] });
    renderVi('/allocation/plans');

    const total = await screen.findByTestId('alloc-plan-total');
    expect(total).toHaveTextContent('100% ✓');

    expect(screen.queryByTestId('alloc-fixed-section')).toBeNull();
    expect(screen.queryByText('Số cố định mong muốn')).toBeNull();

    const fixedRow = screen.getByTestId('alloc-adv-fixed');
    expect(fixedRow).toHaveTextContent('Thêm số cố định');
    expect(fixedRow).not.toHaveTextContent('—');

    // alloc-adv-fixed sits after the percent list and before Nâng cao
    const addKindBtn = screen.getByTestId('alloc-plan-add-kind');
    const leanRow = screen.getByTestId('alloc-adv-lean');
    expect(
      addKindBtn.compareDocumentPosition(fixedRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      fixedRow.compareDocumentPosition(leanRow) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('adding a loan from the fixed sheet adds it as fixed and saves loans:[{loanId, mode:"fixed", amount}]', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupApi({
      plans: [basePlanNoFixed],
      onSavePlan: (body) => {
        savedBody = body;
      },
    });
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-adv-fixed'));
    const sheet = await screen.findByTestId('alloc-fixed-sheet');

    const loanList = within(sheet).getByTestId('alloc-fixed-loans');
    expect(loanList).toHaveTextContent('Khoản vay');

    // Only own, unpaid, unarchived loans are offered
    expect(within(loanList).getByTestId('alloc-fixed-loan-loan-house')).toHaveTextContent('Vay mua nhà');
    expect(within(loanList).getByTestId('alloc-fixed-loan-loan-car')).toHaveTextContent('Vay mua xe');
    expect(within(loanList).queryByTestId('alloc-fixed-loan-loan-wife')).toBeNull();
    expect(within(loanList).queryByTestId('alloc-fixed-loan-loan-paid')).toBeNull();
    expect(within(loanList).queryByTestId('alloc-fixed-loan-loan-archived')).toBeNull();

    await user.click(within(loanList).getByTestId('alloc-fixed-loan-loan-house'));
    await waitFor(() => expect(screen.queryByTestId('alloc-fixed-sheet')).toBeNull());

    // Fixed section now appears above percent list
    const fixedSection = await screen.findByTestId('alloc-fixed-section');
    expect(screen.getByRole('heading', { name: 'Số cố định mong muốn' })).toBeInTheDocument();
    const loanRow = within(fixedSection).getByTestId('alloc-plan-loan-loan-house');
    expect(loanRow).toHaveTextContent('Vay mua nhà');
    expect(loanRow).toHaveTextContent('Lãi + gốc');

    const amountInput = within(loanRow).getByTestId('alloc-plan-loan-amount-loan-house');
    expect(amountInput).toHaveValue('');
    expect(amountInput).toHaveAttribute('aria-invalid', 'true');
    expect(amountInput).toHaveAccessibleDescription(/Vay mua nhà/);
    expect(amountInput).toHaveAttribute('aria-label', 'Vay mua nhà · Mỗi kỳ');
    expect(within(loanRow).getByTestId('alloc-plan-loan-remove-loan-house')).toHaveAttribute(
      'aria-label',
      'Xóa Vay mua nhà',
    );
    await waitFor(() => expect(amountInput).toHaveFocus());

    await user.type(amountInput, '35000000');
    expect(amountInput).toHaveValue('35.000.000');
    expect(screen.getByTestId('alloc-fixed-total')).toHaveTextContent('35.000.000₫ / kỳ');

    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody!.loans).toEqual([
      { loanId: 'loan-house', mode: 'fixed', amount: 35_000_000, bps: null },
    ]);
  });

  it('shows "Mọi khoản vay đã có trong kế hoạch" when all eligible loans are already percent lines', async () => {
    const user = userEvent.setup();
    setupApi({
      plans: [
        {
          ...basePlanNoFixed,
          kinds: [
            { targetType: 'category', targetId: 'k-sav', targetBps: 4500, services: [] },
            { targetType: 'category', targetId: 'k-inv', targetBps: 4000, services: [] },
          ],
          loans: [
            { loanId: 'loan-house', mode: 'percent', amount: null, bps: 500 },
            { loanId: 'loan-car', mode: 'percent', amount: null, bps: 1000 },
          ],
        },
      ],
    });
    renderVi('/allocation/plans');

    expect(await screen.findByTestId('alloc-plan-loan-pct-loan-house')).toHaveValue('5');

    await user.click(screen.getByTestId('alloc-plan-add-kind'));
    const sheet = await screen.findByTestId('alloc-add-kind-sheet');
    await user.click(within(sheet).getByTestId('alloc-add-tab-loan'));
    expect(within(sheet).getByText('Mọi khoản vay đã có trong kế hoạch')).toBeInTheDocument();
  });

  it('percent loan counts toward 100% total', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupApi({
      plans: [basePlanNoFixed],
      onSavePlan: (body) => {
        savedBody = body;
      },
    });
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-plan-add-kind'));
    const sheet = await screen.findByTestId('alloc-add-kind-sheet');
    await user.click(within(sheet).getByTestId('alloc-add-tab-loan'));
    await user.click(within(sheet).getByTestId('alloc-add-loan-loan-car'));
    // No fixed/percent toggle: the percent list adds percent (spec §18.6)
    expect(within(sheet).queryByTestId('alloc-add-loan-mode-fixed')).toBeNull();
    expect(within(sheet).queryByTestId('alloc-add-loan-mode-percent')).toBeNull();
    await user.click(within(sheet).getByTestId('alloc-add-kind-confirm'));

    const loanRow = await screen.findByTestId('alloc-plan-loan-loan-car');
    expect(loanRow).toHaveTextContent('Vay mua xe');
    expect(loanRow).toHaveTextContent('% thu nhập');
    expect(loanRow).not.toHaveTextContent('không tính vào 100%');

    const pctInput = within(loanRow).getByTestId('alloc-plan-loan-pct-loan-car');
    expect(pctInput).toHaveValue('');
    await waitFor(() => expect(pctInput).toHaveFocus());

    await user.type(pctInput, '30');

    // 60 + 40 + 30 = 130% ("thừa 30%"), Save disabled
    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('thừa 30%');
    expect(screen.getByTestId('alloc-plan-save')).toBeDisabled();

    // Lower Tiết kiệm from 60 to 30 -> 30 + 40 + 30 = 100% ✓, Save enabled
    const savInput = screen.getByTestId('alloc-plan-kind-pct-category:k-sav');
    await user.clear(savInput);
    await user.type(savInput, '30');
    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('100% ✓');
    expect(screen.getByTestId('alloc-plan-save')).toBeEnabled();

    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody!.kinds?.map((k) => k.targetBps)).toEqual([3000, 4000]);
    expect(savedBody!.loans).toEqual([
      { loanId: 'loan-car', mode: 'percent', amount: null, bps: 3000 },
    ]);

    // Removing the loan row drops total to "còn 30%" and disables Save
    await user.click(screen.getByTestId('alloc-plan-loan-remove-loan-car'));
    expect(screen.queryByTestId('alloc-plan-loan-loan-car')).toBeNull();
    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('còn 30%');
    expect(screen.getByTestId('alloc-plan-save')).toBeDisabled();
  });

  it('40% + 35% + 5% + 20% loan reaches 100% and saves; 100% loan-only saves and >100% text shows invalid', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupApi({
      plans: [
        {
          ...basePlanNoFixed,
          kinds: [
            { targetType: 'category', targetId: 'k-sav', targetBps: 4000, services: [] },
            { targetType: 'category', targetId: 'k-inv', targetBps: 3500, services: [] },
            { targetType: 'wallet', targetId: 'w-bank', targetBps: 500, services: [] },
          ],
          loans: [],
        },
      ],
      onSavePlan: (body) => {
        savedBody = body;
      },
    });
    renderVi('/allocation/plans');

    expect(await screen.findByTestId('alloc-plan-total')).toHaveTextContent('còn 20%');
    expect(screen.getByTestId('alloc-plan-save')).toBeDisabled();

    await user.click(screen.getByTestId('alloc-plan-add-kind'));
    const sheet = await screen.findByTestId('alloc-add-kind-sheet');
    await user.click(within(sheet).getByTestId('alloc-add-tab-loan'));
    await user.click(within(sheet).getByTestId('alloc-add-loan-loan-house'));
    await user.click(within(sheet).getByTestId('alloc-add-kind-confirm'));

    const pctInput = await screen.findByTestId('alloc-plan-loan-pct-loan-house');
    await user.type(pctInput, '20');

    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('100% ✓');
    expect(screen.getByTestId('alloc-plan-save')).toBeEnabled();

    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody!.loans).toEqual([
      { loanId: 'loan-house', mode: 'percent', amount: null, bps: 2000 },
    ]);
  });

  it('allows a 100% loan-only plan with no kinds and shows invalid pct when loan exceeds 100%', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupApi({
      plans: [
        {
          ...basePlanNoFixed,
          kinds: [],
          loans: [{ loanId: 'loan-house', mode: 'percent', amount: null, bps: 10000 }],
        },
      ],
      onSavePlan: (body) => {
        savedBody = body;
      },
    });
    renderVi('/allocation/plans');

    expect(await screen.findByTestId('alloc-plan-total')).toHaveTextContent('100% ✓');
    const saveBtn = screen.getByTestId('alloc-plan-save');
    expect(saveBtn).toBeEnabled();

    const pctInput = screen.getByTestId('alloc-plan-loan-pct-loan-house');
    await user.clear(pctInput);
    await user.type(pctInput, '101');
    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent(
      'Nhập từ 0 đến 100%, tối đa hai chữ số thập phân',
    );
    expect(saveBtn).toBeDisabled();

    await user.clear(pctInput);
    await user.type(pctInput, '100');
    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('100% ✓');
    expect(saveBtn).toBeEnabled();

    await user.click(saveBtn);
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody!.kinds).toEqual([]);
    expect(savedBody!.loans).toEqual([
      { loanId: 'loan-house', mode: 'percent', amount: null, bps: 10000 },
    ]);
  });

  it('plan fixture without loans key renders', async () => {
    const legacyPlan: AllocPlanView = {
      id: 'p-1',
      name: 'Kế hoạch cũ',
      isCurrent: true,
      sortOrder: 0,
      leanPreset: 'normal',
      roundStep: 10_000,
      priorityCapPct: 50,
      trigger: { ruleId: null, categoryId: null, walletId: 'w-bank' },
      fixed: [],
      kinds: [
        { targetType: 'category', targetId: 'k-sav', targetBps: 10000, services: [] },
      ],
    };
    setupApi({ plans: [legacyPlan] });
    renderVi('/allocation/plans');

    expect(await screen.findByTestId('alloc-plan-total')).toHaveTextContent('100% ✓');
    expect(screen.getByTestId('alloc-plan-kind-category:k-sav')).toHaveTextContent('Tiết kiệm');
  });

  it('drops ineligible plan.loans lines (other-paid, archived, unknown) on load so saving never sends them', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupApi({
      plans: [
        {
          ...basePlanNoFixed,
          loans: [
            { loanId: 'loan-house', mode: 'fixed', amount: 35_000_000, bps: null },
            { loanId: 'loan-wife', mode: 'fixed', amount: 10_000_000, bps: null },
            { loanId: 'loan-archived', mode: 'percent', amount: null, bps: 1000 },
            { loanId: 'loan-missing', mode: 'fixed', amount: 5_000_000, bps: null },
          ],
        },
      ],
      onSavePlan: (body) => {
        savedBody = body;
      },
    });
    renderVi('/allocation/plans');

    expect(await screen.findByTestId('alloc-plan-loan-loan-house')).toHaveTextContent('Vay mua nhà');
    await waitFor(() => {
      expect(screen.queryByTestId('alloc-plan-loan-loan-wife')).toBeNull();
      expect(screen.queryByTestId('alloc-plan-loan-loan-archived')).toBeNull();
      expect(screen.queryByTestId('alloc-plan-loan-loan-missing')).toBeNull();
    });

    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody!.loans).toEqual([
      { loanId: 'loan-house', mode: 'fixed', amount: 35_000_000, bps: null },
    ]);
  });

  it('a fixed loan is offered in the percent add sheet as "Chuyển sang %" and moves when picked', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupApi({
      plans: [
        {
          ...basePlanNoFixed,
          loans: [{ loanId: 'loan-house', mode: 'fixed', amount: 35_000_000, bps: null }],
        },
      ],
      onSavePlan: (body) => {
        savedBody = body;
      },
    });
    renderVi(`/allocation/plans?plan=${basePlanNoFixed.id}&loan=loan-house`);
    await waitFor(() => expect(screen.getByTestId('alloc-plan-loan-amount-loan-house')).toHaveFocus());
    expect(await screen.findByTestId('alloc-plan-loan-amount-loan-house')).toHaveValue('35.000.000');

    await user.click(screen.getByTestId('alloc-plan-add-kind'));
    const sheet = await screen.findByTestId('alloc-add-kind-sheet');
    await user.click(within(sheet).getByTestId('alloc-add-tab-loan'));
    const houseOption = within(sheet).getByTestId('alloc-add-loan-loan-house');
    expect(houseOption).toHaveTextContent('Chuyển sang %');
    expect(within(sheet).getByTestId('alloc-add-loan-loan-car')).not.toHaveTextContent('Chuyển sang');

    await user.click(houseOption);
    await user.click(within(sheet).getByTestId('alloc-add-kind-confirm'));

    const pctInput = await screen.findByTestId('alloc-plan-loan-pct-loan-house');
    expect(screen.queryByTestId('alloc-plan-loan-amount-loan-house')).toBeNull();
    expect(screen.queryByTestId('alloc-fixed-section')).toBeNull();
    await user.type(pctInput, '20');

    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('thừa 20%');
    expect(screen.getByTestId('alloc-plan-save')).toBeDisabled();

    const savInput = screen.getByTestId('alloc-plan-kind-pct-category:k-sav');
    await user.clear(savInput);
    await user.type(savInput, '40');
    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('100% ✓');

    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody!.kinds?.map((k) => k.targetBps)).toEqual([4000, 4000]);
    expect(savedBody!.loans).toEqual([
      { loanId: 'loan-house', mode: 'percent', amount: null, bps: 2000 },
    ]);
  });

  it('a percent loan is offered in the fixed sheet as "Chuyển sang số cố định" and moves when picked', async () => {
    const user = userEvent.setup();
    setupApi({
      plans: [
        {
          ...basePlanNoFixed,
          kinds: [
            { targetType: 'category', targetId: 'k-sav', targetBps: 5000, services: [] },
            { targetType: 'category', targetId: 'k-inv', targetBps: 4000, services: [] },
          ],
          loans: [{ loanId: 'loan-car', mode: 'percent', amount: null, bps: 1000 }],
        },
      ],
    });
    renderVi('/allocation/plans');

    expect(await screen.findByTestId('alloc-plan-loan-pct-loan-car')).toHaveValue('10');
    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('100% ✓');

    await user.click(screen.getByTestId('alloc-adv-fixed'));
    const sheet = await screen.findByTestId('alloc-fixed-sheet');
    const carOption = within(sheet).getByTestId('alloc-fixed-loan-loan-car');
    expect(carOption).toHaveTextContent('Chuyển sang số cố định');
    await user.click(carOption);

    const fixedSection = await screen.findByTestId('alloc-fixed-section');
    expect(within(fixedSection).getByTestId('alloc-plan-loan-amount-loan-car')).toHaveValue('');
    expect(screen.queryByTestId('alloc-plan-loan-pct-loan-car')).toBeNull();
    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('còn 10%');
  });

  it('the row meta shows the yearly minimum principal when set', async () => {
    setupApi({
      loans: [
        makeLoan({ id: 'loan-house', name: 'Vay mua nhà', minPrincipalPerYear: 120_000_000 }),
        makeLoan({ id: 'loan-car', name: 'Vay mua xe' }),
      ],
      plans: [
        {
          ...basePlanNoFixed,
          kinds: [
            { targetType: 'category', targetId: 'k-sav', targetBps: 5000, services: [] },
            { targetType: 'category', targetId: 'k-inv', targetBps: 4000, services: [] },
          ],
          loans: [
            { loanId: 'loan-house', mode: 'fixed', amount: 35_000_000, bps: null },
            { loanId: 'loan-car', mode: 'percent', amount: null, bps: 1000 },
          ],
        },
      ],
    });
    renderVi('/allocation/plans');

    const house = await screen.findByTestId('alloc-plan-loan-loan-house');
    const minLine = within(house).getByTestId('alloc-plan-loan-min-loan-house');
    expect(minLine).toHaveTextContent('Gốc tối thiểu 120.000.000₫/năm');
    expect(minLine.className).not.toContain('truncate');
    expect(screen.getByTestId('alloc-plan-loan-loan-car')).not.toHaveTextContent('Gốc tối thiểu');
  });
});
