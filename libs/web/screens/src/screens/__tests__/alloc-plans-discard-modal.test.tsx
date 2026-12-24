import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AllocPlanView, AllocWalletView } from '@cc/core-allocation';
import type { CategoryView, RecurringRuleView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
];

const categories: CategoryView[] = [
  { id: 'cat-salary', name: 'Lương', type: 'income', icon: 'wallet', parentId: null, sortOrder: 0, hidden: false },
  { id: 'k-sav', name: 'Tiết kiệm', type: 'expense', icon: 'piggy-bank', parentId: null, sortOrder: 1, hidden: false },
];

const rules: RecurringRuleView[] = [
  {
    id: 'rule-salary',
    draft: { type: 'income', walletId: 'w-bank', categoryId: 'cat-salary', amount: 50_000_000, tags: [], note: 'Lương' },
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
  fixed: [],
  kinds: [{ targetType: 'category', targetId: 'k-sav', targetBps: 10000, services: [] }],
};

const cautiousPlan: AllocPlanView = {
  ...monthlyPlan,
  id: 'p-cautious',
  name: 'Thận trọng',
  isCurrent: false,
  sortOrder: 1,
  leanPreset: 'gentle',
};

const allocWallets: AllocWalletView[] = [{ walletId: 'w-bank', fund: null }];

function setupApi() {
  return mockApi({
    'GET /api/me': () => Response.json(meOn),
    'GET /api/me/personal/allocation/plans': () => Response.json({ plans: [monthlyPlan, cautiousPlan] }),
    'GET /api/me/personal/allocation/wallets': () => Response.json({ wallets: allocWallets }),
    'GET /api/me/personal/wallets': () => Response.json({ wallets }),
    'GET /api/me/personal/categories': () => Response.json({ categories, recentIds: [] }),
    'GET /api/me/personal/recurring/rules': () => Response.json({ rules }),
    'GET /api/me/personal/assets': () => Response.json({ assets: [] }),
    'GET /api/me/personal/holdings': () => Response.json({ holdings: [] }),
    'DELETE /api/me/personal/allocation/plans/p-monthly': null,
  });
}

describe('AllocPlansScreen discard-changes Modal', () => {
  it('opens Modal when switching plans with unsaved changes, keeps draft on Cancel, switches on Continue', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    setupApi();
    renderAt(<App />, { route: '/allocation/plans' });
    act(() => {
      setLang('vi');
    });

    const pctInput = await screen.findByTestId('alloc-plan-kind-pct-category:k-sav', {}, { timeout: 5000 });
    await userEvent.clear(pctInput);
    await userEvent.type(pctInput, '80');

    await userEvent.click(screen.getByTestId('alloc-plan-chip-p-cautious'));
    expect(confirmSpy).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Bỏ các thay đổi chưa lưu của kế hoạch này?')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('alloc-plan-kind-pct-category:k-sav')).toHaveValue('80');

    await userEvent.click(screen.getByTestId('alloc-plan-chip-p-cautious'));
    const confirmDialog = await screen.findByRole('dialog');
    await userEvent.click(within(confirmDialog).getByTestId('alloc-discard-confirm'));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('alloc-plan-chip-p-cautious')).toHaveAttribute('aria-pressed', 'true');
  });

  it('blocks navigation when dirty and stays blocked on Cancel', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    setupApi();
    renderAt(<App />, { route: '/allocation/plans' });
    act(() => {
      setLang('vi');
    });

    const pctInput = await screen.findByTestId('alloc-plan-kind-pct-category:k-sav', {}, { timeout: 5000 });
    await userEvent.clear(pctInput);
    await userEvent.type(pctInput, '80');

    await userEvent.click(screen.getByRole('link', { name: 'Quay lại' }));
    expect(confirmSpy).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Bỏ các thay đổi chưa lưu của kế hoạch này?')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('alloc-plan-kind-pct-category:k-sav')).toHaveValue('80');
    expect(screen.getByTestId('location')).toHaveTextContent('/allocation/plans');
  });

  it('proceeds with blocked navigation on Continue', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    setupApi();
    renderAt(<App />, { route: '/allocation/plans' });
    act(() => {
      setLang('vi');
    });

    const pctInput = await screen.findByTestId('alloc-plan-kind-pct-category:k-sav', {}, { timeout: 5000 });
    await userEvent.clear(pctInput);
    await userEvent.type(pctInput, '80');

    await userEvent.click(screen.getByRole('link', { name: 'Quay lại' }));
    const confirmDialog = await screen.findByRole('dialog');
    await userEvent.click(within(confirmDialog).getByTestId('alloc-discard-confirm'));

    expect(confirmSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument(), { timeout: 8000 });
    await waitFor(() => expect(screen.queryByTestId('alloc-plan-kind-pct-category:k-sav')).not.toBeInTheDocument(), { timeout: 8000 });
    expect(screen.getByTestId('location')).not.toHaveTextContent('/allocation/plans');
  });

  it('confirms plan deletion with Modal, keeps plan on Cancel, and deletes on Confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    const { calls } = setupApi();
    renderAt(<App />, { route: '/allocation/plans' });
    act(() => {
      setLang('vi');
    });

    await userEvent.click(await screen.findByTestId('alloc-plan-edit-meta', {}, { timeout: 5000 }));
    await userEvent.click(await screen.findByTestId('alloc-plan-delete'));
    expect(confirmSpy).not.toHaveBeenCalled();

    const confirmText = await screen.findByText(/Hằng tháng.*Thận trọng/);
    const confirmModal = confirmText.closest('[role="dialog"]') as HTMLElement;
    expect(confirmModal).toBeInTheDocument();

    await userEvent.click(within(confirmModal).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(screen.queryByText(/Hằng tháng.*Thận trọng/)).not.toBeInTheDocument());
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await userEvent.click(screen.getByTestId('alloc-plan-delete'));
    await userEvent.click(await screen.findByTestId('alloc-plan-delete-confirm'));

    expect(confirmSpy).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'DELETE')?.path).toBe('/api/me/personal/allocation/plans/p-monthly'),
    );
  });
});
