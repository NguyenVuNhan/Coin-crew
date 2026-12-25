import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WalletDetailView } from '@cc/core';
import { mockApi as mockUnauthenticatedApi, renderAt } from '../../test/render';
import { WalletForm } from '../../components/WalletForm';
import { WalletScreen } from '../WalletScreen';

function mockApi(routes: Parameters<typeof mockUnauthenticatedApi>[0]) {
  return mockUnauthenticatedApi({
    'GET /api/me': { user: { id: 'saving-owner', name: 'Owner', consentAt: '2026-01-01' }, personalArea: true },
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
    savingGoal: null,
    ...over,
  };
}

describe('WalletForm — saving wallet', () => {
  it('saving kind with an amount goal posts kind saving and the savingGoal', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'POST /api/me/personal/wallets/add': () =>
        Response.json({ wallet: { id: 'w-new' } }, { status: 201 }),
    });

    renderAt(<WalletForm open onClose={() => {}} />);

    expect(screen.queryByTestId('wallet-form-goal')).not.toBeInTheDocument();
    await user.type(screen.getByTestId('wallet-form-name'), 'Du lịch');
    await user.click(screen.getByTestId('wallet-form-kind-saving'));
    expect(screen.getByTestId('wallet-form-kind-saving')).toHaveTextContent('Saving');

    const goal = screen.getByTestId('wallet-form-goal');
    const goalToggle = within(goal).getByRole('switch', { name: 'Amount goal' });
    expect(goalToggle).not.toBeChecked();
    await user.click(goalToggle);
    expect(screen.getByTestId('wallet-form-submit')).toBeDisabled();

    await user.type(screen.getByTestId('wallet-form-goal-amount-input'), '50000000');
    // The date is optional.
    expect(screen.getByTestId('wallet-form-submit')).toBeEnabled();
    await user.type(screen.getByTestId('wallet-form-goal-date'), '2027-12-31');
    expect(screen.getByTestId('wallet-form-submit')).toBeEnabled();

    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => {
      const post = calls.find((c) => c.method === 'POST' && c.path === '/api/me/personal/wallets/add');
      expect(post?.body).toMatchObject({
        name: 'Du lịch',
        kind: 'saving',
        savingGoal: { targetAmount: 50_000_000, targetDate: '2027-12-31' },
      });
    });
  });

  it('creates a saving wallet without a goal or a loan request', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'POST /api/me/personal/wallets/add': () =>
        Response.json({ wallet: { id: 'w-new' } }, { status: 201 }),
    });
    const onClose = vi.fn();

    renderAt(<WalletForm open onClose={onClose} />);
    await user.type(screen.getByTestId('wallet-form-name'), 'Savings');
    await user.click(screen.getByTestId('wallet-form-kind-saving'));
    expect(screen.queryByText('Link a loan')).not.toBeInTheDocument();
    expect(screen.getByTestId('wallet-form-submit')).toBeEnabled();
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(calls.filter((call) => call.method === 'POST')).toEqual([
      expect.objectContaining({ body: expect.objectContaining({ kind: 'saving', savingGoal: null }) }),
    ]);
    expect(calls.filter((call) => call.path.includes('/loans'))).toEqual([]);
  });

  it('adds an ordinary amount goal to an existing goal-free wallet without writing a loan', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet();
    const { calls } = mockApi({
      'GET /api/me/personal/loans': {
        loans: [{ id: 'legacy-loan', name: 'Legacy loan', fundWalletId: wallet.id, paidBy: 'owner' }],
      },
      'PATCH /api/me/personal/wallets/w-save': { wallet },
    });
    const onClose = vi.fn();

    renderAt(<WalletForm open onClose={onClose} wallet={wallet} />);
    expect(screen.getByTestId('wallet-form-goal-target')).toHaveAttribute('aria-checked', 'false');
    await user.click(screen.getByTestId('wallet-form-goal-target'));
    await user.type(screen.getByTestId('wallet-form-goal-amount-input'), '50000000');
    await user.type(screen.getByTestId('wallet-form-goal-date'), '2027-12-31');
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(calls.find((call) => call.method === 'PATCH')?.body).toMatchObject({
      savingGoal: { targetAmount: 50_000_000, targetDate: '2027-12-31' },
    });
    expect(calls.filter((call) => call.path.includes('/loans'))).toEqual([]);
  });

  it('clears an existing amount goal when switched off', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      savingGoal: { targetAmount: 50_000_000, targetDate: '2027-12-31', reached: false, saved: 0 },
    });
    const { calls } = mockApi({
      'PATCH /api/me/personal/wallets/w-save': { wallet },
    });

    renderAt(<WalletForm open onClose={() => {}} wallet={wallet} />);
    await user.click(screen.getByTestId('wallet-form-goal-target'));
    expect(screen.queryByTestId('wallet-form-goal-amount-input')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => expect(calls.find((call) => call.method === 'PATCH')?.body)
      .toMatchObject({ kind: 'saving', savingGoal: null }));
  });

  it('editing a saving wallet keeps its amount goal', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      savingGoal: { targetAmount: 50_000_000, targetDate: '2027-12-31', reached: false, saved: 0 },
    });
    const { calls } = mockApi({
      'PATCH /api/me/personal/wallets/w-save': () => Response.json({ wallet }),
    });

    renderAt(<WalletForm open onClose={() => {}} wallet={wallet} />);

    expect(screen.getByTestId('wallet-form-goal-target')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('wallet-form-goal-date')).toHaveValue('2027-12-31');
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => {
      const patch = calls.find((c) => c.method === 'PATCH' && c.path === '/api/me/personal/wallets/w-save');
      expect(patch?.body).toMatchObject({
        savingGoal: { targetAmount: 50_000_000, targetDate: '2027-12-31' },
      });
    });
  });
});

function renderWallet(wallet: WalletDetailView, extra: Record<string, unknown> = {}) {
  mockApi({
    'GET /api/me/personal/wallets': { wallets: [wallet] },
    'GET /api/me/personal/transactions': { rows: [], totals: [] },
    ...extra,
  });
  return renderAt(<WalletScreen />, { route: `/wallets/${wallet.id}`, path: '/wallets/:id' });
}

describe('WalletScreen — saving goal card', () => {
  it('amount goal shows progress, remaining, date and a monthly amount', async () => {
    renderWallet(
      savingWallet({ savingGoal: { targetAmount: 50_000_000, targetDate: '2099-12-31', reached: false, saved: 20_000_000 } }),
    );

    const card = await screen.findByTestId('wallet-goal-card');
    expect(card).toHaveTextContent('Reach 50.000.000₫ by 31/12/2099');
    expect(within(card).getByTestId('wallet-goal-remaining')).toHaveTextContent('30.000.000₫');
    expect(within(card).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(within(card).getByTestId('wallet-goal-monthly')).toHaveTextContent(/≈ .*₫\/month/);
  });

  it('amount goal over the target shows Goal reached', async () => {
    renderWallet(
      savingWallet({
        balance: 60_000_000,
        vndValue: 60_000_000,
        savingGoal: { targetAmount: 50_000_000, targetDate: '2099-12-31', reached: true, saved: 60_000_000 },
      }),
    );

    const card = await screen.findByTestId('wallet-goal-card');
    expect(within(card).getByTestId('wallet-goal-reached')).toHaveTextContent('Goal reached');
    expect(within(card).queryByTestId('wallet-goal-monthly')).not.toBeInTheDocument();
  });

  it('shows no goal card and fetches no loans for a former fund wallet without a goal', async () => {
    const fetchLoans = vi.fn(() => Response.json({
      loans: [{ id: 'legacy-loan', name: 'Legacy loan', fundWalletId: 'w-save', paidBy: 'owner' }],
    }));
    renderWallet(savingWallet(), { 'GET /api/me/personal/loans': fetchLoans });

    await screen.findByTestId('wallet-see-all');
    expect(screen.queryByTestId('wallet-goal-card')).not.toBeInTheDocument();
    expect(fetchLoans).not.toHaveBeenCalled();
  });

  it('everyday wallets show no goal card', async () => {
    renderWallet(savingWallet({ kind: 'everyday' }));
    await screen.findByTestId('wallet-see-all');
    expect(screen.queryByTestId('wallet-goal-card')).not.toBeInTheDocument();
  });
});

describe('WalletForm — kind switch on a wallet with entries (#123 §18)', () => {
  it('switches an everyday wallet with entries to saving without creating a goal', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({ id: 'w-day', name: 'Vietcombank', kind: 'everyday', entryCount: 3 });
    const { calls } = mockApi({
      'PATCH /api/me/personal/wallets/w-day': { wallet: { ...wallet, kind: 'saving' } },
    });
    const onClose = vi.fn();
    renderAt(
      <WalletForm open onClose={onClose} wallet={wallet} />,
    );
    expect(screen.getByTestId('wallet-form-kind-everyday')).toBeDisabled();
    expect(screen.getByTestId('wallet-form-kind-investment')).toBeDisabled();
    await user.click(screen.getByTestId('wallet-form-kind-saving'));
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    const patch = calls.find((call) => call.method === 'PATCH')?.body;
    expect(patch).toMatchObject({ kind: 'saving', savingGoal: null });
    expect(patch).not.toHaveProperty('currency');
  });

  it('switches a saving wallet with entries to everyday without submitting a saving goal', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      entryCount: 2,
      savingGoal: { targetAmount: 50_000_000, targetDate: '2027-12-31', reached: false, saved: 0 },
    });
    const { calls } = mockApi({
      'PATCH /api/me/personal/wallets/w-save': { wallet: { ...wallet, kind: 'everyday', savingGoal: null } },
    });
    const onClose = vi.fn();
    renderAt(<WalletForm open onClose={onClose} wallet={wallet} />);
    expect(screen.getByTestId('wallet-form-kind-investment')).toBeDisabled();
    await user.click(screen.getByTestId('wallet-form-kind-everyday'));
    expect(screen.queryByTestId('wallet-form-goal')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    const patch = calls.find((call) => call.method === 'PATCH')?.body;
    expect(patch).toMatchObject({ kind: 'everyday' });
    expect(patch).not.toHaveProperty('savingGoal');
  });
});
