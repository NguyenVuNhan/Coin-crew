import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import type {
  AcceptRequest,
  AllocPlanInput,
  AllocPlanView,
  AllocWalletView,
  CategoryView,
  ContractLoanBase,
  ContractLoanFundInput,
  ContractLoanFundView,
  ContractLoanPlannerAdoptInput,
  ContractLoanPlannerResponse,
  SuggestResponse,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { WalletAllocSection } from '../../components/allocation/WalletAllocSection';
import { hideUndo } from '../../components/UndoSnackbarHost';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-full">{`${location.pathname}${location.search}`}</div>;
}

function renderVi(route: string, ui?: React.ReactElement) {
  const res = renderAt(
    ui ?? (
      <>
        <App />
        <LocationProbe />
      </>
    ),
    { route },
  );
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
    name: 'Quỹ nhà',
    currency: 'VND',
    balance: 310_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 310_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 310_000_000,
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
    balance: 20_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 20_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'piggy-bank',
    sortOrder: 2,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  {
    id: 'cat-sav',
    parentId: null,
    type: 'expense',
    name: 'Tiết kiệm',
    icon: 'piggy-bank',
    hidden: false,
    sortOrder: 0,
    starterKey: null,
    walletOverrides: [],
  },
];

const samplePlan: AllocPlanView = {
  id: 'p-1',
  name: 'Lương tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  priorityCapPct: 50,
  trigger: { ruleId: null, categoryId: null, walletId: null },
  fixed: [
    {
      id: 'fix-loan-extra',
      kindId: null,
      walletId: 'w-house',
      ruleId: null,
      amount: 8_000_000,
    },
  ],
  kinds: [
    {
      targetType: 'category',
      targetId: 'cat-sav',
      targetBps: 10_000,
      services: [{ walletId: 'w-sav', bps: 10_000 }],
    },
  ],
};

const mainLoanBase: ContractLoanBase = {
  id: 'loan-main',
  name: 'Techcombank – HĐ chính',
  lender: 'Techcombank',
  principal: 2_800_000_000,
  startDate: '2024-03-15',
  endDate: '2046-12-15',
  interest: { kind: 'yearly', mmdd: '12-25' },
  principalMode: 'free',
  graceEnd: null,
  shortenOnPrepay: false,
  dayCount: 'skip_first',
  feeFreePerYear: 0,
  minPrepay: 0,
  paidBy: 'owner',
  fundWalletId: 'w-house',
  archivedAt: null,
  rates: [{ id: 'r-1', fromDate: '2026-01-01', partAMicro: 70_000, partBMicro: 25_000 }],
  fees: [],
  figures: [],
  state: {
    principalLeft: 2_600_000_000,
    interestAccrued: 180_000_000,
    interestOverdue: 0,
    lastInterestDate: '2025-12-25',
    nextInterestDate: '2026-12-25',
    nextInterestEstimate: 247_000_000,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const defaultFund: ContractLoanFundView = {
  coverMonths: 12,
  stressMicro: 20_000,
  cover: 300_000_000,
  collected: 8_000_000,
  target: 308_000_000,
  have: 310_000_000,
};

const defaultPlanner: ContractLoanPlannerResponse = {
  spare: {
    amount: 18_000_000,
    basedOn: ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'],
    weak: false,
    months: [
      { month: '2026-06', income: 50_000_000, spending: 32_000_000 },
      { month: '2026-07', income: 50_000_000, spending: 33_000_000 },
      { month: '2026-08', income: 50_000_000, spending: 32_000_000 },
      { month: '2026-09', income: 50_000_000, spending: 31_000_000 },
      { month: '2026-10', income: 50_000_000, spending: 32_000_000 },
      { month: '2026-11', income: 50_000_000, spending: 30_000_000 },
    ],
  },
  margin: 2_000_000,
  available: 16_000_000,
  fundingMode: 'off_top',
  plans: [
    {
      key: 'contract',
      monthlyExtra: 0,
      endDate: '2046-12-15',
      totalInterest: 4_120_000_000,
      interestSaved: 0,
      monthsSooner: 0,
      finalLump: { date: '2046-12-15', amount: 2_600_000_000 },
      months: [
        { month: '2026-12', extra: 0, required: 247_000_000, coveredByFund: 247_000_000, short: 0 },
        { month: '2027-01', extra: 0, required: 0, coveredByFund: 0, short: 0 },
      ],
    },
    {
      key: 'comfortable',
      monthlyExtra: 8_000_000,
      endDate: '2039-03-15',
      totalInterest: 2_640_000_000,
      interestSaved: 1_480_000_000,
      monthsSooner: 93,
      finalLump: null,
      months: [
        { month: '2026-12', extra: 8_000_000, required: 247_000_000, coveredByFund: 247_000_000, short: 0 },
        { month: '2027-01', extra: 8_000_000, required: 0, coveredByFund: 0, short: 0 },
      ],
    },
    {
      key: 'fastest',
      monthlyExtra: 16_000_000,
      endDate: '2034-08-15',
      totalInterest: 1_790_000_000,
      interestSaved: 2_330_000_000,
      monthsSooner: 148,
      finalLump: null,
      months: [
        { month: '2026-12', extra: 16_000_000, required: 247_000_000, coveredByFund: 247_000_000, short: 0 },
        { month: '2027-01', extra: 16_000_000, required: 0, coveredByFund: 0, short: 0 },
      ],
    },
  ],
  adopted: null,
  settings: {
    spareOverride: null,
    margin: 2_000_000,
    excludedMonths: [],
    comfortablePct: 50,
    custom: null,
    payExtra: 'interest_dates',
  },
};

describe('Task 10: loan plans, house fund, day trigger, accept lineId', () => {
  it('three cards with monthly extra, end date, total interest', async () => {
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
    });

    renderVi('/loans/plans');

    const cards = await screen.findAllByTestId('loan-plan-card');
    expect(cards).toHaveLength(3);

    expect(cards[0]).toHaveTextContent('Chỉ theo hợp đồng');
    expect(cards[0]).toHaveTextContent('0₫');
    expect(cards[0]).toHaveTextContent('12/2046');
    expect(cards[0]).toHaveTextContent('4.120.000.000₫');

    expect(cards[1]).toHaveTextContent('Thoải mái');
    expect(cards[1]).toHaveTextContent('8.000.000₫');
    expect(cards[1]).toHaveTextContent('03/2039');
    expect(cards[1]).toHaveTextContent('2.640.000.000₫');

    expect(cards[2]).toHaveTextContent('Nhanh nhất');
    expect(cards[2]).toHaveTextContent('16.000.000₫');
    expect(cards[2]).toHaveTextContent('08/2034');
    expect(cards[2]).toHaveTextContent('1.790.000.000₫');
  });

  it('weak estimate disables Áp dụng and asks for a figure', async () => {
    const weakPlanner: ContractLoanPlannerResponse = {
      ...defaultPlanner,
      spare: {
        amount: null,
        basedOn: ['2026-10', '2026-11'],
        weak: true,
        months: [
          { month: '2026-10', income: 50_000_000, spending: 32_000_000 },
          { month: '2026-11', income: 50_000_000, spending: 30_000_000 },
        ],
      },
      available: 0,
    };

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(weakPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
    });

    renderVi('/loans/plans');

    expect(await screen.findByText('Ước tính còn yếu')).toBeInTheDocument();
    expect(screen.getByTestId('loan-spare-enter')).toHaveTextContent('Nhập số tiền');
    expect(screen.getByTestId('loan-plan-adopt')).toBeDisabled();
  });

  it('adopt confirms then calls useAdoptLoanPlan', async () => {
    const user = userEvent.setup();
    const adoptCalls: ContractLoanPlannerAdoptInput[] = [];
    let currentPlanner = defaultPlanner;

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(currentPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
      'POST /api/me/personal/loans/planner/adopt': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as ContractLoanPlannerAdoptInput;
        adoptCalls.push(body);
        currentPlanner = { ...currentPlanner, adopted: body.plan };
        return Response.json(currentPlanner);
      },
    });

    renderVi('/loans/plans');

    const cards = await screen.findAllByTestId('loan-plan-card');
    await user.click(cards[2]!); // Nhanh nhất

    const adoptBtn = screen.getByTestId('loan-plan-adopt');
    expect(adoptBtn).toHaveTextContent('Áp dụng “Nhanh nhất”');
    expect(adoptBtn).toBeEnabled();
    await user.click(adoptBtn);

    const modal = await screen.findByTestId('loan-adopt-modal');
    expect(screen.getByText('Áp dụng “Nhanh nhất”?')).toBeInTheDocument();
    expect(adoptCalls).toHaveLength(0);

    await user.click(within(modal).getByTestId('loan-adopt-confirm'));
    await waitFor(() => {
      expect(adoptCalls).toEqual([{ plan: 'fastest' }]);
    });
  });

  it('editing stress to 3% saves stressMicro 30000', async () => {
    const user = userEvent.setup();
    const saveCalls: ContractLoanFundInput[] = [];
    let currentFund = defaultFund;

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(currentFund),
      'PUT /api/me/personal/loans/funds/w-house': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as ContractLoanFundInput;
        saveCalls.push(body);
        currentFund = {
          ...currentFund,
          coverMonths: body.coverMonths ?? currentFund.coverMonths,
          stressMicro: body.stressMicro ?? currentFund.stressMicro,
        };
        return Response.json(currentFund);
      },
    });

    renderVi('/loans/funds/w-house');

    expect(await screen.findByTestId('loan-fund-months')).toHaveTextContent('12 tháng');
    const stressRow = screen.getByTestId('loan-fund-stress');
    expect(stressRow).toHaveTextContent('+2,0%');

    await user.click(stressRow);

    const sheet = await screen.findByTestId('loan-fund-sheet');
    const stressInput = within(sheet).getByTestId('loan-fund-stress-input');
    await user.clear(stressInput);
    await user.type(stressInput, '3');
    await user.click(within(sheet).getByTestId('loan-fund-save'));

    await waitFor(() => {
      expect(saveCalls).toHaveLength(1);
    });
    expect(saveCalls[0]).toMatchObject({ stressMicro: 30_000 });
  });

  it('loan-linked wallet shows the target read-only', async () => {
    const allocWallets: AllocWalletView[] = [
      {
        walletId: 'w-house',
        fund: { target: 300_000_000, targetCurrency: 'VND', dueMmdd: null, priority: true },
      },
    ];

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/allocation/wallets': () => Response.json({ wallets: allocWallets }),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
      'GET /api/me/personal/recurring/rules': () => Response.json({ rules: [] }),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
    });

    renderVi('/wallets/w-house', <WalletAllocSection walletId="w-house" />);

    expect(await screen.findByText('Tính từ khoản vay')).toBeInTheDocument();
    expect(screen.queryByTestId('wallet-alloc-target')).toBeNull();
  });

  it('plan trigger can be a fixed day', async () => {
    const user = userEvent.setup();
    const saveCalls: AllocPlanInput[] = [];

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/categories': () => Response.json({ categories, recentIds: [] }),
      'GET /api/me/personal/assets': () => Response.json({ assets: [] }),
      'GET /api/me/personal/holdings': () => Response.json({ holdings: [] }),
      'GET /api/me/personal/recurring/rules': () => Response.json({ rules: [] }),
      'GET /api/me/personal/loans': () => Response.json({ loans: [] }),
      'PUT /api/me/personal/allocation/plans/p-1': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as AllocPlanInput;
        saveCalls.push(body);
        return Response.json({
          plan: {
            ...samplePlan,
            trigger: {
              ruleId: body.trigger?.ruleId ?? null,
              categoryId: body.trigger?.categoryId ?? null,
              walletId: body.trigger?.walletId ?? null,
              dayOfMonth: body.trigger?.dayOfMonth ?? null,
            },
          },
        });
      },
    });

    renderVi('/allocation/plans');

    const triggerRow = await screen.findByTestId('alloc-adv-trigger');
    await user.click(triggerRow);

    const sheet = await screen.findByTestId('alloc-trigger-sheet');
    await user.click(within(sheet).getByTestId('alloc-trigger-mode-day'));

    const daySelect = within(sheet).getByTestId('alloc-trigger-day-select');
    await user.selectOptions(daySelect, '25');
    await user.click(within(sheet).getByTestId('alloc-sheet-done'));

    await user.click(screen.getByTestId('alloc-plan-save'));

    await waitFor(() => {
      expect(saveCalls).toHaveLength(1);
    });
    expect(saveCalls[0]!.trigger?.dayOfMonth).toBe(25);
  });

  it("accepting a suggestion with the loan's fixed line sends lineId and reason", async () => {
    const user = userEvent.setup();
    const acceptCalls: AcceptRequest[] = [];

    const suggestion: SuggestResponse = {
      total: 50_000_000,
      plan: samplePlan,
      billsWindowEnd: '2026-12-31',
      lines: [
        {
          key: 'priority:w-house',
          section: 'fixed',
          kindId: null,
          walletId: 'w-house',
          amount: 3_400_000,
          reason: 'priority_fund',
          locked: false,
        },
        {
          key: 'fixed:fix-loan-extra',
          section: 'fixed',
          kindId: null,
          walletId: 'w-house',
          amount: 8_000_000,
          reason: 'fixed',
          locked: false,
        },
        {
          key: 'split:category:cat-sav:w-sav',
          section: 'split',
          kindId: 'category:cat-sav',
          walletId: 'w-sav',
          amount: 38_600_000,
          reason: 'on_target',
          locked: false,
        },
      ],
      transfers: [
        { walletId: 'w-house', amount: 11_400_000, parts: [{ kindId: null, amount: 11_400_000 }] },
        {
          walletId: 'w-sav',
          amount: 38_600_000,
          parts: [{ kindId: 'category:cat-sav', amount: 38_600_000 }],
        },
      ],
      advice: [],
    };

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/categories': () => Response.json({ categories, recentIds: [] }),
      'GET /api/me/personal/assets': () => Response.json({ assets: [] }),
      'GET /api/me/personal/recurring/rules': () => Response.json({ rules: [] }),
      'GET /api/me/personal/planned': () => Response.json({ items: [] }),
      'POST /api/me/personal/allocation/suggest': () => Response.json(suggestion),
      'POST /api/me/personal/allocation/accept': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as AcceptRequest;
        acceptCalls.push(body);
        return Response.json({ items: [], created: body.lines.length });
      },
    });

    renderVi('/allocation/suggest?amount=50000000');

    const acceptBtn = await screen.findByTestId('alloc-accept-btn');
    await waitFor(() => expect(acceptBtn).toBeEnabled());
    await user.click(acceptBtn);

    await waitFor(() => {
      expect(acceptCalls).toHaveLength(1);
    });

    const houseLine = acceptCalls[0]!.lines.find((l) => l.walletId === 'w-house');
    expect(houseLine).toEqual({
      walletId: 'w-house',
      amount: 11_400_000,
      parts: [
        { kindId: null, amount: 3_400_000, reason: 'priority_fund' },
        { kindId: null, amount: 8_000_000, lineId: 'fix-loan-extra', reason: 'fixed' },
      ],
    });
  });

  it('keeps server transfer amounts when an edited line and a bill make sum(lines) differ from transfers, while preserving loan fixed lineId and reason', async () => {
    const user = userEvent.setup();
    const acceptCalls: AcceptRequest[] = [];

    const suggestion: SuggestResponse = {
      total: 50_000_000,
      plan: samplePlan,
      billsWindowEnd: '2026-12-31',
      lines: [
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
          key: 'priority:w-house',
          section: 'fixed',
          kindId: null,
          walletId: 'w-house',
          amount: 3_400_000,
          reason: 'priority_fund',
          locked: false,
        },
        {
          key: 'fixed:fix-loan-extra',
          section: 'fixed',
          kindId: null,
          walletId: 'w-house',
          amount: 8_000_000,
          reason: 'fixed',
          locked: false,
        },
        {
          key: 'split:category:cat-sav:w-sav',
          section: 'split',
          kindId: 'category:cat-sav',
          walletId: 'w-sav',
          amount: 36_200_000,
          reason: 'on_target',
          locked: true,
        },
      ],
      // Server transfers differ from sum(lines) on w-sav (e.g. rounding/edit/bill adjustment)
      transfers: [
        { walletId: 'w-house', amount: 11_400_000, parts: [{ kindId: null, amount: 11_400_000 }] },
        {
          walletId: 'w-sav',
          amount: 35_000_000,
          parts: [{ kindId: 'category:cat-sav', amount: 35_000_000 }],
        },
      ],
      advice: [],
    };

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/categories': () => Response.json({ categories, recentIds: [] }),
      'GET /api/me/personal/assets': () => Response.json({ assets: [] }),
      'GET /api/me/personal/recurring/rules': () => Response.json({ rules: [] }),
      'GET /api/me/personal/planned': () => Response.json({ items: [] }),
      'POST /api/me/personal/allocation/suggest': () => Response.json(suggestion),
      'POST /api/me/personal/allocation/accept': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as AcceptRequest;
        acceptCalls.push(body);
        return Response.json({ items: [], created: body.lines.length });
      },
    });

    renderVi('/allocation/suggest?amount=50000000');

    const acceptBtn = await screen.findByTestId('alloc-accept-btn');
    await waitFor(() => expect(acceptBtn).toBeEnabled());
    await user.click(acceptBtn);

    await waitFor(() => {
      expect(acceptCalls).toHaveLength(1);
    });

    const savLine = acceptCalls[0]!.lines.find((l) => l.walletId === 'w-sav');
    expect(savLine).toEqual({
      walletId: 'w-sav',
      amount: 35_000_000,
      parts: [{ kindId: 'category:cat-sav', amount: 35_000_000 }],
    });

    const houseLine = acceptCalls[0]!.lines.find((l) => l.walletId === 'w-house');
    expect(houseLine).toEqual({
      walletId: 'w-house',
      amount: 11_400_000,
      parts: [
        { kindId: null, amount: 3_400_000, reason: 'priority_fund' },
        { kindId: null, amount: 8_000_000, lineId: 'fix-loan-extra', reason: 'fixed' },
      ],
    });
  });

  it('lump row shown when finalLump is set', async () => {
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
    });

    renderVi('/loans/plans');

    const cards = await screen.findAllByTestId('loan-plan-card');
    const contractCard = cards[0]!;
    const lumpRow = within(contractCard).getByTestId('loan-plan-final-lump');
    expect(lumpRow).toHaveTextContent('Trả một lần cuối kỳ');
    expect(lumpRow).toHaveTextContent('2.600.000.000₫');

    // Plans with finalLump: null do not show the lump row
    expect(within(cards[1]!).queryByTestId('loan-plan-final-lump')).toBeNull();
  });

  it('fund-covered month shows "trả từ Quỹ nhà" not "thiếu"', async () => {
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
    });

    renderVi('/loans/plans');

    // Comfortable is selected by default; its 2026-12 month has coveredByFund === required === 247M and short === 0
    const monthsList = await screen.findByTestId('loan-plan-months');
    expect(monthsList).toHaveTextContent('trả từ Quỹ nhà');
    expect(monthsList).not.toHaveTextContent('thiếu');
  });

  it('adopted vs selected cards are distinguishable (adopted has check/pill, selected-only does not)', async () => {
    const user = userEvent.setup();
    const adoptedPlanner: ContractLoanPlannerResponse = {
      ...defaultPlanner,
      adopted: 'comfortable',
    };

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(adoptedPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
    });

    renderVi('/loans/plans');

    const cards = await screen.findAllByTestId('loan-plan-card');
    const comfyCard = cards[1]!;
    const fastestCard = cards[2]!;

    // Select fastest while comfortable remains adopted
    await user.click(within(fastestCard).getByRole('radio'));

    expect(comfyCard).toHaveAttribute('data-adopted', 'true');
    expect(within(comfyCard).getByText('Đang dùng')).toBeInTheDocument();
    expect(comfyCard.className).toContain('border-2');

    expect(fastestCard).not.toHaveAttribute('data-adopted');
    expect(fastestCard).toHaveAttribute('data-selected', 'true');
    expect(within(fastestCard).queryByText('Đang dùng')).toBeNull();
    expect(fastestCard.className).toContain('ring-1');
  });

  it('plan group exposes role=radiogroup with an accessible name and arrow keys move selection', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
    });

    renderVi('/loans/plans');

    const group = await screen.findByRole('radiogroup', { name: 'So sánh' });
    const radios = within(group).getAllByRole('radio');
    expect(radios).toHaveLength(3);
    // Comfortable (index 1) is selected by default
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');

    radios[1]!.focus();
    await user.keyboard('{ArrowDown}');
    expect(radios[2]).toHaveAttribute('aria-checked', 'true');
    expect(radios[2]).toHaveFocus();

    await user.keyboard('{ArrowUp}');
    expect(radios[1]).toHaveAttribute('aria-checked', 'true');
    expect(radios[1]).toHaveFocus();
  });

  it('adopt modal has aria-describedby pointing to its explanatory text', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
    });

    renderVi('/loans/plans');

    await user.click(await screen.findByTestId('loan-plan-adopt'));
    const dialog = await screen.findByRole('dialog');
    const describedById = dialog.getAttribute('aria-describedby');
    expect(describedById).toBeTruthy();
    const descEl = document.getElementById(describedById!);
    expect(descEl).not.toBeNull();
    expect(descEl).toHaveTextContent('Ứng dụng không tự trả');
  });

  it('Tự đặt card saves custom amount via useSaveLoanPlanner', async () => {
    const user = userEvent.setup();
    const saveBodies: Array<Record<string, unknown>> = [];
    let currentPlanner = defaultPlanner;

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(currentPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
      'PUT /api/me/personal/loans/planner': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        saveBodies.push(body);
        currentPlanner = {
          ...currentPlanner,
          settings: { ...currentPlanner.settings, custom: Number(body.custom ?? 0) },
        };
        return Response.json(currentPlanner);
      },
    });

    renderVi('/loans/plans');

    const input = await screen.findByTestId('loan-plan-custom-input');
    await user.clear(input);
    await user.type(input, '12000000');
    await user.click(screen.getByTestId('loan-plan-custom-save'));

    await waitFor(() => {
      expect(saveBodies).toEqual([{ custom: 12_000_000 }]);
    });
  });

  it('allows Cập nhật when adopted plan line amount differs from current monthlyExtra', async () => {
    const user = userEvent.setup();
    const adoptCalls: ContractLoanPlannerAdoptInput[] = [];
    const driftedPlanner: ContractLoanPlannerResponse = {
      ...defaultPlanner,
      adopted: 'comfortable',
      adoptedLineAmount: 6_000_000, // differs from comfortable.monthlyExtra = 8_000_000
    };

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(driftedPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [samplePlan] }),
      'POST /api/me/personal/loans/planner/adopt': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as ContractLoanPlannerAdoptInput;
        adoptCalls.push(body);
        return Response.json({ ...driftedPlanner, adoptedLineAmount: 8_000_000 });
      },
    });

    renderVi('/loans/plans');

    const btn = await screen.findByTestId('loan-plan-adopt');
    expect(btn).toBeEnabled();
    expect(btn).toHaveTextContent('Cập nhật “Thoải mái”');

    await user.click(btn);
    const modal = await screen.findByTestId('loan-adopt-modal');
    await user.click(within(modal).getByTestId('loan-adopt-confirm'));

    await waitFor(() => {
      expect(adoptCalls).toEqual([{ plan: 'comfortable' }]);
    });
  });

  it('adopt modal omits payday line when there is no current distribution plan', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/loans': () => Response.json({ loans: [mainLoanBase] }),
      'GET /api/me/personal/loans/planner': () => Response.json(defaultPlanner),
      'GET /api/me/personal/loans/funds/w-house': () => Response.json(defaultFund),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [] }),
    });

    renderVi('/loans/plans');

    await user.click(await screen.findByTestId('loan-plan-adopt'));
    const modal = await screen.findByTestId('loan-adopt-modal');
    expect(modal).not.toHaveTextContent('Ngày phân bổ');
    expect(modal).not.toHaveTextContent('Dòng “Quỹ nhà · trả thêm gốc”');
    expect(modal).toHaveTextContent('Quỹ nhà');
  });
});
