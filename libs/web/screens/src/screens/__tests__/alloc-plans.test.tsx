import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import type {
  AllocKindView,
  AllocPlanInput,
  AllocPlanView,
  AllocWalletView,
  CategoryView,
  RecurringRuleView,
  ReportData,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { WalletForm } from '../../components/WalletForm';
import { PersonalSettingsMenu } from '../../components/PersonalSettingsMenu';
import { hideUndo } from '../../components/UndoSnackbarHost';

function LocationProbe() {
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
    balance: 440_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 440_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 440_000_000,
    icon: 'house',
    sortOrder: 1,
    archived: false,
    entryCount: 2,
    excludeFromReports: false,
  },
  {
    id: 'w-emergency',
    name: 'Quỹ khẩn cấp',
    currency: 'VND',
    balance: 30_000_000,
    isDefault: false,
    kind: 'everyday',
    startAmount: 30_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 30_000_000,
    icon: 'piggy-bank',
    sortOrder: 2,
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
    sortOrder: 3,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
  {
    id: 'w-okx',
    name: 'OKX',
    currency: 'VND',
    balance: 10_000_000,
    isDefault: false,
    kind: 'investment',
    startAmount: 10_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 10_000_000,
    icon: 'coins',
    sortOrder: 4,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
  {
    id: 'w-ssi',
    name: 'SSI',
    currency: 'VND',
    balance: 20_000_000,
    isDefault: false,
    kind: 'investment',
    startAmount: 20_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'trending-up',
    sortOrder: 5,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
];

const kinds: AllocKindView[] = [
  { id: 'k-sav', name: 'Tiết kiệm', assetGroupName: null },
  { id: 'k-cry', name: 'Crypto', assetGroupName: 'Crypto' },
  { id: 'k-stk', name: 'Cổ phiếu', assetGroupName: 'Cổ phiếu' },
  { id: 'k-gold', name: 'Vàng', assetGroupName: 'Vàng' },
];

const categories: CategoryView[] = [
  {
    id: 'cat-salary',
    name: 'Lương',
    type: 'income',
    icon: 'wallet',
    parentId: null,
    sortOrder: 0,
    hidden: false,
  },
];

const rules: RecurringRuleView[] = [
  {
    id: 'rule-salary',
    draft: {
      type: 'income',
      walletId: 'w-bank',
      categoryId: 'cat-salary',
      amount: 50_000_000,
      tags: [],
      note: 'Lương',
    },
    schedule: { unit: 'month', every: 1, monthDay: 1, startDate: '2026-01-01', end: { kind: 'never' } },
    askMe: false,
    status: 'active',
    pausedReason: null,
    nextDueOn: '2026-12-01',
    lastConfirmedOn: '2026-11-01',
  },
];

const monthlyPlan: AllocPlanView = {
  id: 'p-monthly',
  name: 'Hằng tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  priorityCapPct: 50,
  trigger: { ruleId: null, categoryId: 'cat-salary', walletId: 'w-bank' },
  fixed: [
    { id: 'fix-house', kindId: null, walletId: 'w-house', ruleId: null, amount: 40_000_000 },
  ],
  kinds: [
    { kindId: 'k-sav', targetBps: 5000, services: [] },
    {
      kindId: 'k-cry',
      targetBps: 3000,
      services: [
        { walletId: 'w-binance', bps: 8000 },
        { walletId: 'w-okx', bps: 2000 },
      ],
    },
    { kindId: 'k-stk', targetBps: 2000, services: [{ walletId: 'w-ssi', bps: 10000 }] },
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

const allocWallets: AllocWalletView[] = [
  {
    walletId: 'w-house',
    kindId: 'k-sav',
    fund: {
      target: 480_000_000,
      targetCurrency: 'VND',
      dueMmdd: '12-20',
      priority: false,
    },
  },
  {
    walletId: 'w-emergency',
    kindId: 'k-sav',
    fund: null,
  },
];

function makeMonthlyReport(avgMonthlySpent: number): ReportData {
  return {
    period: {
      mode: 'month',
      from: '2026-11-01',
      to: '2026-11-30',
      effectiveTo: '2026-11-30',
      inProgress: false,
      granularity: 'day',
      previous: { from: '2026-10-01', to: '2026-10-31', effectiveTo: '2026-10-31' },
      baselines: [
        { from: '2026-10-01', to: '2026-10-31', effectiveTo: '2026-10-31' },
        { from: '2026-09-01', to: '2026-09-30', effectiveTo: '2026-09-30' },
        { from: '2026-08-01', to: '2026-08-31', effectiveTo: '2026-08-31' },
      ],
    },
    currency: 'VND',
    approximate: false,
    singleWallet: null,
    totals: { spent: avgMonthlySpent, income: 50_000_000, net: 50_000_000 - avgMonthlySpent },
    perCurrency: [{ currency: 'VND', spent: avgMonthlySpent, income: 50_000_000 }],
    previousDelta: {
      previousSpent: avgMonthlySpent,
      previousIncome: 50_000_000,
      spentDiff: 0,
      incomeDiff: 0,
      spentPct: 0,
      incomePct: 0,
    },
    baseline3m: {
      previousSpent: avgMonthlySpent,
      previousIncome: 50_000_000,
      spentDiff: 0,
      incomeDiff: 0,
      spentPct: 0,
      incomePct: 0,
      historyCount: 3,
    },
    unratedWallets: [],
    countedCount: 10,
    hasAnyUnratedOnly: false,
    healthSeries: [],
    spendingByCategory: [],
    incomeByCategory: [],
    tags: { expense: [], income: [], hasMultiTagOverlap: false },
    walletBalance: null,
    countedRows: [],
  };
}

function setupPlansApi(overrides?: {
  plans?: AllocPlanView[];
  categories?: CategoryView[];
  onSavePlan?: (body: AllocPlanInput) => void;
}) {
  const plans = overrides?.plans ?? [monthlyPlan, cautiousPlan];
  const planCategories = overrides?.categories ?? categories;
  return mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/allocation/plans': () => Response.json({ plans }),
    'GET /api/me/personal/allocation/kinds': () => Response.json({ kinds }),
    'GET /api/me/personal/allocation/wallets': () => Response.json({ wallets: allocWallets }),
    'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    'GET /api/me/personal/categories': () =>
      Response.json({ categories: planCategories, recentIds: [] }),
    'GET /api/me/personal/recurring/rules': () => Response.json({ rules }),
    'PUT /api/me/personal/allocation/plans/p-monthly': (init?: RequestInit) => {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as AllocPlanInput) : undefined;
      if (parsed) overrides?.onSavePlan?.(parsed);
      return Response.json({ plan: monthlyPlan });
    },
    'POST /api/me/personal/allocation/plans': (init?: RequestInit) => {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as AllocPlanInput) : undefined;
      if (parsed) overrides?.onSavePlan?.(parsed);
      return Response.json(
        { plan: { ...monthlyPlan, id: 'p-new', name: parsed?.name ?? 'Kế hoạch mới' } },
        { status: 201 },
      );
    },
  });
}

describe('AllocPlansScreen (/allocation/plans)', () => {
  it('shows "100% ✓" only at exactly 100, "còn 5%" / "thừa 5%" otherwise, and disables Save until 100', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupPlansApi({ onSavePlan: (b) => { savedBody = b; } });

    renderVi('/allocation/plans');

    const total = await screen.findByTestId('alloc-plan-total');
    expect(total).toHaveTextContent('100% ✓');
    expect(total.className).toContain('text-success');

    const saveBtn = screen.getByTestId('alloc-plan-save');
    expect(saveBtn).toBeEnabled();

    // Change Tiết kiệm from 50% to 45% → total 95% ("còn 5%"), Save disabled
    const savInput = screen.getByTestId('alloc-plan-kind-pct-k-sav');
    await user.clear(savInput);
    await user.type(savInput, '45');

    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('còn 5%');
    expect(screen.getByTestId('alloc-plan-total').className).not.toContain('text-success');
    expect(saveBtn).toBeDisabled();

    // Change Tiết kiệm to 55% → total 105% ("thừa 5%"), Save disabled
    await user.clear(savInput);
    await user.type(savInput, '55');

    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('thừa 5%');
    expect(saveBtn).toBeDisabled();

    // Back to 50% → 100% ✓, Save enabled and submits
    await user.clear(savInput);
    await user.type(savInput, '50');
    expect(screen.getByTestId('alloc-plan-total')).toHaveTextContent('100% ✓');
    expect(saveBtn).toBeEnabled();

    await user.click(saveBtn);
    await waitFor(() => {
      expect(savedBody).not.toBeNull();
    });
  });

  it('enforces 100% in the per-kind service editor', async () => {
    const user = userEvent.setup();
    setupPlansApi();

    renderVi('/allocation/plans');

    const cryptoServicesBtn = await screen.findByTestId('alloc-plan-kind-services-k-cry');
    await user.click(cryptoServicesBtn);

    const sheet = await screen.findByTestId('alloc-service-sheet');
    expect(within(sheet).getByTestId('alloc-service-total')).toHaveTextContent('100% ✓');
    const doneBtn = within(sheet).getByTestId('alloc-service-done');
    expect(doneBtn).toBeEnabled();

    const binanceInput = within(sheet).getByTestId('alloc-service-pct-w-binance');
    await user.clear(binanceInput);
    await user.type(binanceInput, '75');

    expect(within(sheet).getByTestId('alloc-service-total')).toHaveTextContent('còn 5%');
    expect(doneBtn).toBeDisabled();

    await user.clear(binanceInput);
    await user.type(binanceInput, '85');
    expect(within(sheet).getByTestId('alloc-service-total')).toHaveTextContent('thừa 5%');
    expect(doneBtn).toBeDisabled();

    await user.clear(binanceInput);
    await user.type(binanceInput, '80');
    expect(within(sheet).getByTestId('alloc-service-total')).toHaveTextContent('100% ✓');
    expect(doneBtn).toBeEnabled();
  });

  it('opens "Nâng cao" editors and shows the one-sentence explanation on the lean row', async () => {
    const user = userEvent.setup();
    setupPlansApi();

    renderVi('/allocation/plans');

    const leanRow = await screen.findByTestId('alloc-adv-lean');
    expect(leanRow).toHaveTextContent('loại nào dưới mục tiêu được nhiều hơn, nhưng loại nào cũng có phần');

    // Open fixed lines editor
    await user.click(screen.getByTestId('alloc-adv-fixed'));
    expect(await screen.findByTestId('alloc-fixed-sheet')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('alloc-fixed-sheet')).getByTestId('alloc-sheet-done'));

    // Open lean editor
    await user.click(screen.getByTestId('alloc-adv-lean'));
    expect(await screen.findByTestId('alloc-lean-sheet')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('alloc-lean-sheet')).getByTestId('alloc-lean-option-strong'));

    // Open trigger editor
    await user.click(screen.getByTestId('alloc-adv-trigger'));
    expect(await screen.findByTestId('alloc-trigger-sheet')).toBeInTheDocument();
    await user.click(within(screen.getByTestId('alloc-trigger-sheet')).getByTestId('alloc-sheet-done'));

    // Open rounding editor
    await user.click(screen.getByTestId('alloc-adv-rounding'));
    expect(await screen.findByTestId('alloc-rounding-sheet')).toBeInTheDocument();
  });

  it('shows excluded held kinds note below the kinds list', async () => {
    setupPlansApi();
    renderVi('/allocation/plans');

    const note = await screen.findByTestId('alloc-plan-excluded-note');
    expect(note).toHaveTextContent('Vàng');
  });
});

// Bonus income is hidden in Binance through a per-wallet override.
const categoriesWithHidden: CategoryView[] = [
  ...categories,
  {
    id: 'cat-bonus',
    name: 'Thưởng',
    type: 'income',
    icon: 'gift',
    parentId: null,
    sortOrder: 1,
    hidden: false,
    walletOverrides: [{ walletId: 'w-binance', visible: false }],
  },
];

describe('AllocPlansScreen pickers (reused wallet / category / amount components)', () => {
  it('picks the trigger wallet through WalletPickerSheet', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupPlansApi({ onSavePlan: (b) => { savedBody = b; } });
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-adv-trigger'));
    const sheet = await screen.findByTestId('alloc-trigger-sheet');
    expect(within(sheet).getByTestId('alloc-trigger-wallet')).toHaveTextContent('Ví ngân hàng');
    await user.click(within(sheet).getByTestId('alloc-trigger-wallet'));
    await user.click(await screen.findByTestId('wallet-option-w-okx'));
    await waitFor(() => {
      expect(screen.getByTestId('alloc-trigger-wallet')).toHaveTextContent('OKX');
    });
    // Income categories stay visible in an investment wallet, so Lương is kept.
    expect(screen.getByTestId('alloc-trigger-category')).toHaveTextContent('Lương');

    await user.click(screen.getByTestId('alloc-sheet-done'));
    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody!.trigger).toEqual({ ruleId: null, categoryId: 'cat-salary', walletId: 'w-okx' });
  });

  it('disables "Danh mục" with "Chọn ví trước" until a wallet is chosen', async () => {
    const user = userEvent.setup();
    setupPlansApi({ plans: [] });
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-adv-trigger'));
    const sheet = await screen.findByTestId('alloc-trigger-sheet');
    expect(within(sheet).getByTestId('alloc-trigger-category')).toBeDisabled();
    expect(within(sheet).getByTestId('alloc-trigger-category-hint')).toHaveTextContent('Chọn ví trước');

    await user.click(within(sheet).getByTestId('alloc-trigger-wallet'));
    await user.click(await screen.findByTestId('wallet-option-w-bank'));
    await waitFor(() => {
      expect(screen.getByTestId('alloc-trigger-category')).toBeEnabled();
    });
    expect(screen.queryByTestId('alloc-trigger-category-hint')).toBeNull();
  });

  it('only offers income categories visible in the chosen wallet', async () => {
    const user = userEvent.setup();
    setupPlansApi({ categories: categoriesWithHidden });
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-adv-trigger'));
    await user.click(await screen.findByTestId('alloc-trigger-category'));
    let picker = await screen.findByTestId('category-picker');
    expect(within(picker).getByTestId('category-tile-cat-salary')).toBeInTheDocument();
    expect(within(picker).getByTestId('category-tile-cat-bonus')).toBeInTheDocument();
    await user.click(within(picker).getByTestId('category-tile-cat-salary'));

    await user.click(await screen.findByTestId('alloc-trigger-wallet'));
    await user.click(await screen.findByTestId('wallet-option-w-binance'));
    await user.click(await screen.findByTestId('alloc-trigger-category'));
    picker = await screen.findByTestId('category-picker');
    expect(within(picker).getByTestId('category-tile-cat-salary')).toBeInTheDocument();
    expect(within(picker).queryByTestId('category-tile-cat-bonus')).toBeNull();
  });

  it('clears the trigger category when the new wallet hides it', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    const bonusPlan: AllocPlanView = {
      ...monthlyPlan,
      trigger: { ruleId: null, categoryId: 'cat-bonus', walletId: 'w-bank' },
    };
    setupPlansApi({
      plans: [bonusPlan],
      categories: categoriesWithHidden,
      onSavePlan: (b) => { savedBody = b; },
    });
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-adv-trigger'));
    expect(await screen.findByTestId('alloc-trigger-category')).toHaveTextContent('Thưởng');
    await user.click(screen.getByTestId('alloc-trigger-wallet'));
    await user.click(await screen.findByTestId('wallet-option-w-binance'));
    await waitFor(() => {
      expect(screen.getByTestId('alloc-trigger-category')).not.toHaveTextContent('Thưởng');
    });

    await user.click(screen.getByTestId('alloc-sheet-done'));
    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody!.trigger).toEqual({ ruleId: null, categoryId: null, walletId: 'w-binance' });
  });

  it('adds a fixed line with the wallet picker and AmountField', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupPlansApi({ onSavePlan: (b) => { savedBody = b; } });
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-adv-fixed'));
    const sheet = await screen.findByTestId('alloc-fixed-sheet');
    const addBtn = within(sheet).getByTestId('alloc-fixed-add');
    expect(addBtn).toHaveTextContent('Thêm số cố định');
    expect(addBtn).toBeDisabled();

    await user.click(within(sheet).getByTestId('alloc-fixed-wallet'));
    await user.click(await screen.findByTestId('wallet-option-w-emergency'));
    await waitFor(() => {
      expect(screen.getByTestId('alloc-fixed-wallet')).toHaveTextContent('Quỹ khẩn cấp');
    });
    await user.type(screen.getByTestId('alloc-fixed-amount-input'), '2000000');
    expect(screen.getByTestId('alloc-fixed-add')).toBeEnabled();
    await user.click(screen.getByTestId('alloc-fixed-add'));

    await user.click(screen.getByTestId('alloc-sheet-done'));
    expect(screen.getByTestId('alloc-adv-fixed')).toHaveTextContent('Quỹ khẩn cấp 2.000.000₫');
    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody!.fixed).toEqual([
      { kindId: null, walletId: 'w-house', ruleId: null, amount: 40_000_000 },
      { kindId: null, walletId: 'w-emergency', ruleId: null, amount: 2_000_000 },
    ]);
  });

  it('adds a service wallet through "Thêm ví", listing only wallets not yet in the split', async () => {
    const user = userEvent.setup();
    setupPlansApi();
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-plan-kind-services-k-cry'));
    const sheet = await screen.findByTestId('alloc-service-sheet');
    const addRow = within(sheet).getByTestId('alloc-service-add-wallet');
    expect(addRow).toHaveTextContent('Thêm ví');
    await user.click(addRow);

    const list = await screen.findByTestId('wallet-picker-list');
    expect(within(list).queryByTestId('wallet-option-w-binance')).toBeNull();
    expect(within(list).queryByTestId('wallet-option-w-okx')).toBeNull();
    await user.click(within(list).getByTestId('wallet-option-w-ssi'));

    expect(await screen.findByTestId('alloc-service-pct-w-ssi')).toHaveValue('0');
  });
});

describe('WalletAllocSection inside WalletForm', () => {
  it('toggles fund block, offers "6 tháng chi tiêu" (6 × avg monthly spending rounded to step) for emergency fund without a date, and reveals day row + payday line on "Hạn mỗi năm"', async () => {
    const user = userEvent.setup();
    const emergencyWallet = wallets.find((w) => w.id === 'w-emergency')!;
    const avgMonthly = 12_345_678; // 6 × 12_345_678 = 74_074_068 → rounded to 10_000 = 74_070_000
    const savedBodies: unknown[] = [];

    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/allocation/kinds': () => Response.json({ kinds }),
      'GET /api/me/personal/allocation/wallets': () => Response.json({ wallets: allocWallets }),
      'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [monthlyPlan] }),
      'GET /api/me/personal/wallets': () => Response.json({ wallets }),
      'GET /api/me/personal/categories': () => Response.json({ categories }),
      'GET /api/me/personal/tags': () => Response.json({ tags: [] }),
      'GET /api/me/personal/group-settings': () =>
        Response.json({ settings: { defaultGroupCategoryId: null, countLoans: false } }),
      'GET /api/me/personal/recurring/rules': () => Response.json({ rules }),
      'GET /api/me/personal/report': () => Response.json(makeMonthlyReport(avgMonthly)),
      'PUT /api/me/personal/allocation/wallets/w-emergency': (init?: RequestInit) => {
        const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        savedBodies.push(parsed);
        return Response.json({
          wallet: { walletId: 'w-emergency', ...parsed },
        });
      },
    });

    renderVi('/wallets', <WalletForm open onClose={() => {}} wallet={emergencyWallet} />);

    expect(await screen.findByTestId('wallet-alloc-section')).toBeInTheDocument();
    expect(screen.queryByTestId('wallet-alloc-fund-block')).not.toBeInTheDocument();

    // Toggle "Là một quỹ" ON
    const fundSwitch = screen.getByTestId('wallet-alloc-is-fund');
    await user.click(fundSwitch);
    expect(await screen.findByTestId('wallet-alloc-fund-block')).toBeInTheDocument();

    // Emergency fund without a date offers "6 tháng chi tiêu" rounded to 10.000₫ (74.070.000₫)
    const offerBtn = await screen.findByTestId('wallet-alloc-six-months');
    expect(offerBtn).toHaveTextContent('6 tháng chi tiêu');
    expect(offerBtn).toHaveTextContent('74.070.000₫');

    await user.click(offerBtn);
    expect(screen.getByTestId('wallet-alloc-target')).toHaveValue('74070000');

    // Switch to "Hạn mỗi năm" → reveals day row and "cần … lần này" line
    await user.click(screen.getByTestId('wallet-alloc-due-yearly'));
    expect(await screen.findByTestId('wallet-alloc-due-row')).toBeInTheDocument();
    const paydayLine = await screen.findByTestId('wallet-alloc-payday-line');
    expect(paydayLine).toHaveTextContent('cần');
    expect(paydayLine).toHaveTextContent('lần này');
  });

  it('does not render WalletAllocSection when creating a new wallet', () => {
    mockApi({
      'GET /api/me': () => Response.json(meOn),
    });

    renderVi('/wallets', <WalletForm open onClose={() => {}} />);
    expect(screen.queryByTestId('wallet-alloc-section')).not.toBeInTheDocument();
  });
});

describe('PersonalSettingsMenu link to /allocation/plans', () => {
  it('renders "Kế hoạch phân bổ" row and navigates to /allocation/plans', async () => {
    const user = userEvent.setup();
    mockApi({
      'GET /api/me': () => Response.json(meOn),
      'GET /api/me/personal/group-settings': () =>
        Response.json({ settings: { defaultGroupCategoryId: null, countLoans: false } }),
      'GET /api/me/personal/categories': () => Response.json({ categories }),
      'GET /api/me/personal/budgets': () => Response.json({ budgets: [] }),
    });

    renderVi(
      '/trips',
      <>
        <PersonalSettingsMenu />
        <LocationProbe />
      </>,
    );

    await user.click(screen.getByTestId('personal-settings-btn'));
    const plansRow = await screen.findByTestId('personal-settings-alloc-plans');
    expect(plansRow).toHaveTextContent('Kế hoạch phân bổ');

    await user.click(plansRow);
    await waitFor(() => {
      expect(screen.getByTestId('location-full')).toHaveTextContent('/allocation/plans');
    });
  });
});
