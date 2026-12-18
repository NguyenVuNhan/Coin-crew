import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router';
import type {
  AllocPlanInput,
  AllocPlanView,
  AllocWalletView,
  AssetView,
  CategoryView,
  HoldingView,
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

// Plan lines are categories, assets or whole wallets (spec §11c); a category's wallets are where it is turned on.
const on = (...walletIds: string[]) => walletIds.map((walletId) => ({ walletId, visible: true }));
const off = (...walletIds: string[]) => walletIds.map((walletId) => ({ walletId, visible: false }));
const investCategories: CategoryView[] = [
  { id: 'u:invest', parentId: null, type: 'expense', name: 'Đầu tư', icon: 'trending-up', hidden: false, sortOrder: 50, systemKey: 'invest' },
  { id: 'k-sav', parentId: 'u:invest', type: 'expense', name: 'Tiết kiệm', icon: 'piggy-bank', hidden: false, sortOrder: 0, walletOverrides: on('w-house', 'w-emergency') },
  { id: 'k-cry', parentId: 'u:invest', type: 'expense', name: 'Crypto', icon: 'coins', hidden: false, sortOrder: 1, walletOverrides: on('w-binance', 'w-okx') },
  { id: 'k-stk', parentId: 'u:invest', type: 'expense', name: 'Cổ phiếu', icon: 'candlestick-chart', hidden: false, sortOrder: 2, walletOverrides: on('w-ssi') },
  { id: 'k-gold', parentId: 'u:invest', type: 'expense', name: 'Vàng', icon: 'gem', hidden: false, sortOrder: 3, walletOverrides: on('w-ssi') },
  // Hidden in one wallet only: still on in the everyday wallets by default.
  { id: 'k-etf', parentId: 'u:invest', type: 'expense', name: 'ETF', icon: 'pie-chart', hidden: false, sortOrder: 4, walletOverrides: [{ walletId: 'w-ssi', visible: false }] },
  // Turned off in every everyday wallet and off by default in investment wallets: never offered.
  { id: 'k-off', parentId: null, type: 'expense', name: 'Tắt hết', icon: 'receipt', hidden: false, sortOrder: 60, walletOverrides: off('w-bank', 'w-house', 'w-emergency') },
];

const assets: AssetView[] = [
  { id: 'a-btc', name: 'BTC', unit: 'BTC', groupName: 'Crypto', decimals: 8, icon: null, hidden: false, sortOrder: 0, entryCount: 2 },
  { id: 'a-e1v', name: 'E1VFVN30', unit: 'CCQ', groupName: 'ETF', decimals: 0, icon: null, hidden: false, sortOrder: 1, entryCount: 1 },
  { id: 'a-sjc', name: 'Vàng SJC', unit: 'chỉ', groupName: 'Vàng', decimals: 0, icon: null, hidden: false, sortOrder: 2, entryCount: 0 },
];

// BTC is held in Binance, E1VFVN30 in SSI (a whole-wallet line); Vàng SJC is held nowhere.
const holdings: HoldingView[] = [
  { walletId: 'w-binance', assetId: 'a-btc', quantity: 0.5, cost: 30_000_000, costVnd: 30_000_000 },
  { walletId: 'w-ssi', assetId: 'a-e1v', quantity: 100, cost: 2_500_000, costVnd: 2_500_000 },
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
  ...investCategories,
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
    { targetType: 'category', targetId: 'k-sav', targetBps: 5000, services: [] },
    {
      targetType: 'category',
      targetId: 'k-cry',
      targetBps: 3000,
      services: [
        { walletId: 'w-binance', bps: 8000 },
        { walletId: 'w-okx', bps: 2000 },
      ],
    },
    { targetType: 'wallet', targetId: 'w-ssi', targetBps: 2000, services: [{ walletId: 'w-ssi', bps: 10000 }] },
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
    fund: {
      target: 480_000_000,
      targetCurrency: 'VND',
      dueMmdd: '12-20',
      priority: false,
    },
  },
  {
    walletId: 'w-emergency',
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
  saveDelay?: Promise<void>;
  onSavePlan?: (body: AllocPlanInput) => void;
  onCreateCategory?: (body: Pick<CategoryView, 'type' | 'name' | 'icon' | 'parentId'>) => void;
}) {
  const plans = overrides?.plans ?? [monthlyPlan, cautiousPlan];
  const planCategories = [...(overrides?.categories ?? categories)];
  return mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/allocation/plans': () => Response.json({ plans }),
    'GET /api/me/personal/allocation/wallets': () => Response.json({ wallets: allocWallets }),
    'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    'GET /api/me/personal/categories': () =>
      Response.json({ categories: planCategories, recentIds: [] }),
    'POST /api/me/personal/categories': (init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Pick<CategoryView, 'type' | 'name' | 'icon' | 'parentId'>;
      overrides?.onCreateCategory?.(body);
      const category: CategoryView = { ...body, id: 'k-new', hidden: false, sortOrder: 9 };
      planCategories.push(category);
      return Response.json({ category }, { status: 201 });
    },
    'GET /api/me/personal/recurring/rules': () => Response.json({ rules }),
    'GET /api/me/personal/assets': () => Response.json({ assets }),
    'GET /api/me/personal/holdings': () => Response.json({ holdings }),
    'PUT /api/me/personal/allocation/plans/p-monthly': async (init?: RequestInit) => {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as AllocPlanInput) : undefined;
      if (parsed) overrides?.onSavePlan?.(parsed);
      await overrides?.saveDelay;
      return Response.json({ plan: { ...monthlyPlan, kinds: parsed?.kinds ?? monthlyPlan.kinds } });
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

const CANCEL = 'Hủy';

describe('AllocPlansScreen (/allocation/plans)', () => {
  it('keeps edits made during a save and submits them on the next save', async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    const saved = vi.fn();
    setupPlansApi({
      plans: [{ ...monthlyPlan, isCurrent: false }, { ...cautiousPlan, isCurrent: true }],
      onSavePlan: saved,
      saveDelay: new Promise<void>((resolve) => { finish = resolve; }),
    });
    renderVi('/allocation/plans?plan=p-monthly');
    const savings = await screen.findByTestId('alloc-plan-kind-pct-category:k-sav', {}, { timeout: 10000 });
    const crypto = screen.getByTestId('alloc-plan-kind-pct-category:k-cry');
    const save = screen.getByTestId('alloc-plan-save');
    await user.clear(savings);
    await user.type(savings, '45');
    await user.clear(crypto);
    await user.type(crypto, '35');
    await user.click(save);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    await user.clear(savings);
    await user.type(savings, '42');
    await user.clear(crypto);
    await user.type(crypto, '38');
    finish();
    await waitFor(() => expect(save).toBeEnabled());
    expect(savings).toHaveValue('42');
    expect(crypto).toHaveValue('38');
    await user.click(screen.getByTestId('alloc-plan-edit-meta'));
    expect(screen.getByRole('button', { name: 'Dùng làm kế hoạch hiện tại' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.click(save);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    expect(saved.mock.calls[1]![0].kinds.map((kind: { targetBps: number }) => kind.targetBps)).toEqual([4200, 3800, 2000]);
  });

  it('requires saving edits before activation and keeps a fixed amount on its original wallet', async () => {
    const user = userEvent.setup();
    const saved = vi.fn();
    setupPlansApi({ plans: [{ ...monthlyPlan, isCurrent: false }, { ...cautiousPlan, isCurrent: true }], onSavePlan: saved });
    renderVi('/allocation/plans?plan=p-monthly');
    await user.click(await screen.findByTestId('alloc-adv-fixed', {}, { timeout: 10000 }));
    const amount = screen.getByRole('textbox', { name: /Số tiền cố định/ });
    await user.clear(amount);
    await user.type(amount, '123456');
    await user.click(screen.getByTestId('alloc-sheet-done'));
    await user.click(screen.getByTestId('alloc-plan-edit-meta'));
    expect(screen.getByRole('button', { name: 'Dùng làm kế hoạch hiện tại' })).toBeDisabled();
    await user.click(within(screen.getByTestId('alloc-meta-sheet')).getByRole('button', { name: 'Xong' }));
    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(saved).toHaveBeenCalledWith(expect.objectContaining({
      fixed: [{ kindId: null, walletId: 'w-house', ruleId: null, amount: 123456 }],
    })));
  });

  it('requires a valid percentage even when the remaining targets total 100%', async () => {
    setupPlansApi();
    const user = userEvent.setup();
    renderVi('/allocation/plans');
    const input = await screen.findByTestId('alloc-plan-kind-pct-category:k-sav', {}, { timeout: 10000 });
    const other = screen.getByTestId('alloc-plan-kind-pct-category:k-cry');
    await user.clear(other);
    await user.type(other, '80');
    for (const invalid of ['abc', '-5', '0.001']) {
      await user.clear(input);
      await user.type(input, invalid);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByTestId('alloc-plan-save')).toBeDisabled();
    }
    await user.clear(input);
    await user.type(input, '0');
    expect(screen.getByTestId('alloc-plan-save')).toBeEnabled();
  });

  it('names the active plan and its successor before deletion and allows cancellation', async () => {
    const user = userEvent.setup();
    setupPlansApi();
    renderVi('/allocation/plans');
    await user.click(await screen.findByTestId('alloc-plan-edit-meta'));
    await user.click(screen.getByTestId('alloc-plan-delete'));
    const confirmBtn = await screen.findByTestId('alloc-plan-delete-confirm');
    const dialog = confirmBtn.closest('[role="dialog"]') as HTMLElement;
    expect(dialog).toHaveTextContent(monthlyPlan.name);
    expect(dialog).toHaveTextContent(cautiousPlan.name);
    await user.click(within(dialog).getByRole('button', { name: CANCEL }));
    await waitFor(() => expect(screen.queryByTestId('alloc-plan-delete-confirm')).toBeNull());
    expect(screen.getByTestId('alloc-meta-sheet')).toBeVisible();
  });

  it('keeps edits on reselection and asks before switching or creating a plan', async () => {
    const user = userEvent.setup();
    setupPlansApi();
    renderVi('/allocation/plans');
    const current = await screen.findByTestId('alloc-plan-chip-p-monthly', {}, { timeout: 5000 });
    const input = screen.getByTestId('alloc-plan-kind-pct-category:k-sav');
    await user.clear(input);
    await user.type(input, '45');
    await user.click(current);
    expect(screen.queryByTestId('alloc-discard-confirm')).toBeNull();
    await user.click(screen.getByTestId('alloc-plan-add'));
    const first = await screen.findByTestId('alloc-discard-confirm');
    await user.click(within(first.closest('[role="dialog"]') as HTMLElement).getByRole('button', { name: CANCEL }));
    await waitFor(() => expect(screen.queryByTestId('alloc-discard-confirm')).toBeNull());
    expect(input).toHaveValue('45');
    await user.click(screen.getByTestId('alloc-plan-chip-p-cautious'));
    await user.click(await screen.findByTestId('alloc-discard-confirm'));
    await waitFor(() => expect(screen.getByTestId('alloc-plan-kind-pct-category:k-sav')).toHaveValue('50'));
    expect(current).toHaveTextContent('Đang dùng');
    expect(current).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByTestId('alloc-plan-edit-meta'));
    expect(screen.getByRole('button', { name: 'Dùng làm kế hoạch hiện tại' })).toBeVisible();
  });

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
    const savInput = screen.getByTestId('alloc-plan-kind-pct-category:k-sav');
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

    const cryptoServicesBtn = await screen.findByTestId('alloc-plan-kind-services-category:k-cry');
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
    expect(leanRow).toHaveTextContent('danh mục nào dưới mục tiêu được nhiều hơn, nhưng danh mục nào cũng có phần');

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

  it('shows each line with its name from the key type (category, wallet)', async () => {
    setupPlansApi();
    renderVi('/allocation/plans');

    expect(await screen.findByTestId('alloc-plan-kind-category:k-sav')).toHaveTextContent('Tiết kiệm');
    expect(screen.getByTestId('alloc-plan-kind-category:k-cry')).toHaveTextContent('Crypto');
    expect(screen.getByTestId('alloc-plan-kind-wallet:w-ssi')).toHaveTextContent('SSI');
  });

  it('"+" opens the new-category form with no preset parent, then selects the new category', async () => {
    const user = userEvent.setup();
    let created: { name: string; parentId: string | null; type: string } | null = null;
    setupPlansApi({ onCreateCategory: (b) => { created = b; } });
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-plan-add-kind'));
    const sheet = await screen.findByTestId('alloc-add-kind-sheet');
    await user.click(within(sheet).getByTestId('alloc-new-kind-category'));

    expect(await screen.findByTestId('category-parent-trigger')).not.toHaveTextContent('Đầu tư');
    await user.type(screen.getByTestId('category-name-input'), 'Trái phiếu');
    await user.click(screen.getByTestId('category-save-btn'));

    await waitFor(() => expect(created).not.toBeNull());
    expect(created).toMatchObject({ name: 'Trái phiếu', parentId: null, type: 'expense' });

    const addSheet = await screen.findByTestId('alloc-add-kind-sheet');
    const tile = await within(addSheet).findByTestId('category-tile-k-new');
    expect(tile).toHaveAttribute('aria-pressed', 'true');
    // On in the everyday wallets by default, so no "turn it on" hint.
    expect(within(addSheet).queryByTestId('alloc-new-kind-not-on')).toBeNull();
    expect(within(addSheet).getByTestId('alloc-add-kind-confirm')).toBeEnabled();
  });

  it('names held assets the plan leaves out, not ones inside a wallet line or held nowhere', async () => {
    setupPlansApi();
    renderVi('/allocation/plans');

    const note = await screen.findByTestId('alloc-plan-excluded-note');
    await waitFor(() => expect(note).toHaveTextContent('BTC'));
    expect(note).not.toHaveTextContent('E1VFVN30');
    expect(note).not.toHaveTextContent('Vàng SJC');
  });

  it('"Thêm vào kế hoạch" → Danh mục offers categories on in a wallet and not in the plan', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupPlansApi({ onSavePlan: (b) => { savedBody = b; } });
    renderVi('/allocation/plans');

    const addBtn = await screen.findByTestId('alloc-plan-add-kind');
    expect(addBtn).toHaveTextContent('Thêm vào kế hoạch');
    await user.click(addBtn);

    const sheet = await screen.findByTestId('alloc-add-kind-sheet');
    expect(within(sheet).getByTestId('alloc-add-tab-category')).toHaveTextContent('Danh mục');
    expect(within(sheet).getByTestId('alloc-add-tab-asset')).toHaveTextContent('Tài sản');
    expect(within(sheet).getByTestId('alloc-add-tab-wallet')).toHaveTextContent('Ví');

    const picker = within(sheet).getByTestId('category-picker');
    expect(within(picker).getByTestId('category-tile-k-gold')).toHaveTextContent('Vàng');
    expect(within(picker).getByTestId('category-tile-k-etf')).toHaveTextContent('ETF');
    // In the plan already
    expect(within(picker).queryByTestId('category-tile-k-sav')).toBeNull();
    expect(within(picker).queryByTestId('category-tile-k-cry')).toBeNull();
    // Turned on in no wallet
    expect(within(picker).queryByTestId('category-tile-k-off')).toBeNull();

    const confirm = within(sheet).getByTestId('alloc-add-kind-confirm');
    expect(confirm).toHaveTextContent('Thêm vào kế hoạch');
    expect(confirm).toBeDisabled();
    await user.click(within(picker).getByTestId('category-tile-k-gold'));
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    // The new line lands with an empty, focused percentage; its wallets come from visibility.
    const pct = await screen.findByTestId('alloc-plan-kind-pct-category:k-gold');
    expect(pct).toHaveValue('');
    await waitFor(() => expect(pct).toHaveFocus());
    expect(screen.getByTestId('alloc-plan-kind-services-category:k-gold')).toHaveTextContent('SSI');

    // 50 + 30 + 20 + 0 = 100 → saves the new line with no wallet split of its own.
    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    const body = savedBody as AllocPlanInput | null;
    expect(body?.kinds?.map((k) => `${k.targetType}:${k.targetId}`)).toEqual([
      'category:k-sav',
      'category:k-cry',
      'wallet:w-ssi',
      'category:k-gold',
    ]);
    expect(body?.kinds?.[3]).toEqual({ targetType: 'category', targetId: 'k-gold', targetBps: 0, services: [] });
  });

  it('"Thêm vào kế hoạch" → Tài sản adds an asset through the asset picker; its wallets are where it is held', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupPlansApi({ onSavePlan: (b) => { savedBody = b; } });
    renderVi('/allocation/plans');

    await screen.findByTestId('alloc-plan-excluded-note');
    await user.click(await screen.findByTestId('alloc-plan-add-kind'));
    const sheet = await screen.findByTestId('alloc-add-kind-sheet');
    await user.click(within(sheet).getByTestId('alloc-add-tab-asset'));
    const confirm = within(sheet).getByTestId('alloc-add-kind-confirm');
    expect(confirm).toBeDisabled();

    await user.click(await within(sheet).findByTestId('alloc-add-asset-row'));
    const list = await screen.findByTestId('asset-picker-list');
    expect(within(list).getByTestId('asset-option-a-sjc')).toBeInTheDocument();
    await user.click(within(list).getByTestId('asset-option-a-btc'));

    await waitFor(() => {
      expect(screen.getByTestId('alloc-add-asset-row')).toHaveTextContent('BTC');
    });
    await user.click(screen.getByTestId('alloc-add-kind-confirm'));

    const pct = await screen.findByTestId('alloc-plan-kind-pct-asset:a-btc');
    expect(pct).toHaveValue('');
    expect(screen.getByTestId('alloc-plan-kind-asset:a-btc')).toHaveTextContent('BTC');
    expect(screen.getByTestId('alloc-plan-kind-services-asset:a-btc')).toHaveTextContent('Binance');
    // BTC is in the plan now, so the left-out note goes away.
    expect(screen.queryByTestId('alloc-plan-excluded-note')).toBeNull();

    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    const body = savedBody as AllocPlanInput | null;
    expect(body?.kinds?.[3]).toEqual({ targetType: 'asset', targetId: 'a-btc', targetBps: 0, services: [] });
  });

  it('"Thêm vào kế hoạch" → Ví lists only wallets not in the plan and adds a whole wallet', async () => {
    const user = userEvent.setup();
    let savedBody: AllocPlanInput | null = null;
    setupPlansApi({ onSavePlan: (b) => { savedBody = b; } });
    renderVi('/allocation/plans');

    await user.click(await screen.findByTestId('alloc-plan-add-kind'));
    const sheet = await screen.findByTestId('alloc-add-kind-sheet');
    await user.click(within(sheet).getByTestId('alloc-add-tab-wallet'));
    await user.click(await within(sheet).findByTestId('alloc-add-wallet-row'));

    const list = await screen.findByTestId('wallet-picker-list');
    expect(within(list).queryByTestId('wallet-option-w-ssi')).toBeNull();
    await user.click(within(list).getByTestId('wallet-option-w-emergency'));

    await waitFor(() => {
      expect(screen.getByTestId('alloc-add-wallet-row')).toHaveTextContent('Quỹ khẩn cấp');
    });
    await user.click(screen.getByTestId('alloc-add-kind-confirm'));

    expect(await screen.findByTestId('alloc-plan-kind-wallet:w-emergency')).toHaveTextContent('Quỹ khẩn cấp');
    expect(screen.getByTestId('alloc-plan-kind-services-wallet:w-emergency')).toHaveTextContent('Quỹ khẩn cấp');

    await user.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(savedBody).not.toBeNull());
    const body = savedBody as AllocPlanInput | null;
    expect(body?.kinds?.[3]).toEqual({ targetType: 'wallet', targetId: 'w-emergency', targetBps: 0, services: [] });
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

    await user.click(await screen.findByTestId('alloc-plan-kind-services-category:k-cry'));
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
