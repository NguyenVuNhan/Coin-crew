import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WalletDetailView } from '@cc/core';
import type { AllocPlanView } from '@cc/core-allocation';
import { mockApi as mockUnauthenticatedApi, renderAt } from '../../test/render';
import { WalletScreen } from '../WalletScreen';

function mockApi(routes: Parameters<typeof mockUnauthenticatedApi>[0]) {
  return mockUnauthenticatedApi({
    'GET /api/me': {
      user: { id: 'saving-owner', name: 'Owner', consentAt: '2026-01-01' },
      personalArea: true,
    },
    ...routes,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function savingWallet(over: Partial<WalletDetailView> = {}): WalletDetailView {
  return {
    id: 'w-save',
    name: 'Quỹ nhà',
    currency: 'VND',
    balance: 20_000_000,
    isDefault: false,
    kind: 'saving',
    startAmount: 0,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'bg-avatar-2',
    sortOrder: 0,
    archived: false,
    entryCount: 0,
    savingGoal: {
      targetAmount: 50_000_000,
      targetDate: '2099-12-31',
      reached: false,
      saved: 20_000_000,
    },
    ...over,
  };
}

function planWith(over: Partial<AllocPlanView> = {}): AllocPlanView {
  return {
    id: 'plan-1',
    name: 'Main plan',
    isCurrent: true,
    roundStep: 10_000,
    trigger: {
      ruleId: null,
      dayOfMonth: 1,
    },
    walletIds: [],
    lines: [],
    fixedLines: [],
    lean: 'normal',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...over,
  } as AllocPlanView;
}

function renderWallet(
  wallet: WalletDetailView,
  extra: Parameters<typeof mockUnauthenticatedApi>[0] = {},
) {
  const api = mockApi({
    'GET /api/me/personal/wallets': { wallets: [wallet] },
    'GET /api/me/personal/transactions': { rows: [], totals: [] },
    'GET /api/me/personal/allocation/plans': { plans: [] },
    ...extra,
  });
  const view = renderAt(<WalletScreen />, {
    route: `/wallets/${wallet.id}`,
    path: '/wallets/:id',
  });
  return { ...api, ...view };
}

describe('WalletScreen — saving goal card & NewGoalSheet', () => {
  it('shows the payday line on the goal card', async () => {
    renderWallet(
      savingWallet({
        savingGoal: {
          targetAmount: 50_000_000,
          targetDate: '2099-12-31',
          reached: false,
          saved: 20_000_000,
        },
      }),
      {
        'GET /api/me/personal/allocation/plans': {
          plans: [planWith({ walletIds: ['w-save'] })],
        },
      },
    );

    const card = await screen.findByTestId('wallet-goal-card');
    expect(await within(card).findByTestId('wallet-goal-payday')).toHaveTextContent(
      /Each payday will suggest about .* until 31\/12\/2099/,
    );
  });

  it('links to /allocation/plans when the wallet is not in the plan', async () => {
    renderWallet(
      savingWallet({
        savingGoal: {
          targetAmount: 50_000_000,
          targetDate: null,
          reached: false,
          saved: 20_000_000,
        },
      }),
      {
        'GET /api/me/personal/allocation/plans': {
          plans: [planWith({ walletIds: ['other-wallet'] })],
        },
      },
    );

    const card = await screen.findByTestId('wallet-goal-card');
    expect(await within(card).findByTestId('wallet-goal-payday')).toHaveTextContent(
      "Not in your allocation plan, so payday won't add to it",
    );
    expect(within(card).getByTestId('wallet-goal-open-plan')).toHaveAttribute(
      'href',
      '/allocation/plans',
    );
  });

  it('Start a new goal opens empty fields with tips and no on/off switch', async () => {
    const user = userEvent.setup();
    renderWallet(
      savingWallet({
        balance: 5_000_000,
        vndValue: 5_000_000,
        savingGoal: {
          targetAmount: 50_000_000,
          targetDate: '2026-12-01',
          reached: true,
          saved: 5_000_000,
        },
      }),
    );

    await user.click(await screen.findByTestId('wallet-goal-start-new'));

    const sheet = await screen.findByTestId('new-goal-sheet');
    expect(within(sheet).getByTestId('wallet-form-goal-tips')).toBeInTheDocument();
    expect(within(sheet).queryByTestId('wallet-form-goal-target')).not.toBeInTheDocument();
    expect(within(sheet).getByTestId('wallet-form-goal-amount-input')).toHaveValue('');
    expect(within(sheet).getByTestId('wallet-form-goal-date')).toHaveValue('');
    expect(screen.getByTestId('new-goal-save')).toBeDisabled();
  });

  it('saving sends exactly { savingGoal: { targetAmount, targetDate, restart: true } } and closes', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      savingGoal: {
        targetAmount: 50_000_000,
        targetDate: '2026-12-01',
        reached: true,
        saved: 20_000_000,
      },
    });
    const { calls } = renderWallet(wallet, {
      'PATCH /api/me/personal/wallets/w-save': () => Response.json({ wallet }),
    });

    await user.click(await screen.findByTestId('wallet-goal-start-new'));
    const sheet = await screen.findByTestId('new-goal-sheet');

    await user.type(within(sheet).getByTestId('wallet-form-goal-amount-input'), '80000000');
    await user.type(within(sheet).getByTestId('wallet-form-goal-date'), '2028-06-30');
    await user.click(screen.getByTestId('new-goal-save'));

    await waitFor(() => {
      expect(screen.queryByTestId('new-goal-sheet')).not.toBeInTheDocument();
    });
    const patch = calls.find(
      (c) => c.method === 'PATCH' && c.path === '/api/me/personal/wallets/w-save',
    );
    expect(patch?.body).toEqual({
      savingGoal: {
        targetAmount: 80_000_000,
        targetDate: '2028-06-30',
        restart: true,
      },
    });
  });

  it('sends an empty date as null', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      savingGoal: {
        targetAmount: 50_000_000,
        targetDate: '2026-12-01',
        reached: true,
        saved: 20_000_000,
      },
    });
    const { calls } = renderWallet(wallet, {
      'PATCH /api/me/personal/wallets/w-save': () => Response.json({ wallet }),
    });

    await user.click(await screen.findByTestId('wallet-goal-start-new'));
    const sheet = await screen.findByTestId('new-goal-sheet');

    await user.type(within(sheet).getByTestId('wallet-form-goal-amount-input'), '40000000');
    await user.click(screen.getByTestId('new-goal-save'));

    await waitFor(() => {
      expect(screen.queryByTestId('new-goal-sheet')).not.toBeInTheDocument();
    });
    const patch = calls.find(
      (c) => c.method === 'PATCH' && c.path === '/api/me/personal/wallets/w-save',
    );
    expect(patch?.body).toEqual({
      savingGoal: {
        targetAmount: 40_000_000,
        targetDate: null,
        restart: true,
      },
    });
  });

  it('closing sends nothing and reopening is empty again', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      savingGoal: {
        targetAmount: 50_000_000,
        targetDate: '2026-12-01',
        reached: true,
        saved: 20_000_000,
      },
    });
    const { calls } = renderWallet(wallet);

    await user.click(await screen.findByTestId('wallet-goal-start-new'));
    const sheet = await screen.findByTestId('new-goal-sheet');

    await user.type(within(sheet).getByTestId('wallet-form-goal-amount-input'), '30000000');
    await user.type(within(sheet).getByTestId('wallet-form-goal-date'), '2028-01-15');

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByTestId('new-goal-sheet')).not.toBeInTheDocument();
    });
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);

    await user.click(screen.getByTestId('wallet-goal-start-new'));
    const reopened = await screen.findByTestId('new-goal-sheet');
    expect(within(reopened).getByTestId('wallet-form-goal-amount-input')).toHaveValue('');
    expect(within(reopened).getByTestId('wallet-form-goal-date')).toHaveValue('');
  });

  it('keeps the sheet open and shows the error when saving fails', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      savingGoal: {
        targetAmount: 50_000_000,
        targetDate: '2026-12-01',
        reached: true,
        saved: 20_000_000,
      },
    });
    renderWallet(wallet, {
      'PATCH /api/me/personal/wallets/w-save': () =>
        Response.json({ error: 'Could not save goal' }, { status: 500 }),
    });

    await user.click(await screen.findByTestId('wallet-goal-start-new'));
    const sheet = await screen.findByTestId('new-goal-sheet');

    await user.type(within(sheet).getByTestId('wallet-form-goal-amount-input'), '60000000');
    await user.click(screen.getByTestId('new-goal-save'));

    await waitFor(() => {
      expect(within(sheet).getByRole('alert')).toBeInTheDocument();
    });
    expect(screen.getByTestId('new-goal-sheet')).toBeInTheDocument();
  });
});
