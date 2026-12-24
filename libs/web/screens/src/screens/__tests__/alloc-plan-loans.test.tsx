import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AllocPlanInput, AllocPlanView } from '@cc/core-allocation';
import type { CategoryView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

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
  onSavePlan?: (body: AllocPlanInput) => void;
}) {
  const plans = opts?.plans ?? [basePlanNoFixed];

  return mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/allocation/plans': () => Response.json({ plans }),
    'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    'GET /api/me/personal/categories': () => Response.json({ categories, recentIds: [] }),
    'GET /api/me/personal/recurring/rules': () => Response.json({ rules: [] }),
    'GET /api/me/personal/assets': () => Response.json({ assets: [] }),
    'GET /api/me/personal/holdings': () => Response.json({ holdings: [] }),
    'PUT /api/me/personal/allocation/plans/p-1': (init?: RequestInit) => {
      const parsed = init?.body ? (JSON.parse(String(init.body)) as AllocPlanInput) : undefined;
      if (parsed) opts?.onSavePlan?.(parsed);
      return Response.json({
        plan: {
          ...plans[0]!,
          kinds: parsed?.kinds ?? plans[0]!.kinds,
        },
      });
    },
  });
}

describe('allocation plans after loan cutover', () => {
  it('fixed section hidden with no fixed lines; alloc-adv-fixed row shows under percent list', async () => {
    setupApi({ plans: [basePlanNoFixed] });
    renderVi('/allocation/plans');

    const total = await screen.findByTestId('alloc-plan-total');
    expect(total).toHaveTextContent('100% ✓');
    expect(screen.queryByTestId('alloc-plan-loan-review')).toBeNull();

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

  it('flags an existing loan allocation and saves ordinary targets without sending loan rows', async () => {
    const onSavePlan = vi.fn();
    setupApi({
      plans: [{
        ...basePlanNoFixed,
        loans: [{ loanId: 'old-loan', mode: 'fixed', amount: 100_000, bps: null }],
      }],
      onSavePlan,
    });
    renderVi('/allocation/plans?plan=p-1');

    expect(await screen.findByTestId('alloc-plan-loan-review')).toBeVisible();
    expect(screen.queryByTestId('alloc-fixed-section')).toBeNull();
    await userEvent.click(screen.getByTestId('alloc-plan-add-kind'));
    expect(screen.queryByTestId('alloc-add-tab-loan')).toBeNull();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByTestId('alloc-plan-save'));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledOnce());
    expect(onSavePlan.mock.calls[0]![0]).not.toHaveProperty('loans');
    expect(onSavePlan.mock.calls[0]![0]).toMatchObject({ kinds: basePlanNoFixed.kinds });

    await userEvent.click(screen.getByTestId('alloc-plan-loan-review-confirm'));
    await waitFor(() => expect(onSavePlan).toHaveBeenCalledTimes(2));
    expect(onSavePlan.mock.calls[1]![0]).toMatchObject({ clearLoanReview: true });
  });
});
