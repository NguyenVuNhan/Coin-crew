import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ContractLoanBase, ContractLoanFundView, WalletDetailView } from '@cc/core';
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

function loan(over: Partial<ContractLoanBase>): ContractLoanBase {
  return {
    id: 'loan-a',
    name: 'Techcombank – HĐ chính',
    lender: 'Techcombank',
    principal: 3_000_000_000,
    totalDisbursed: 3_000_000_000,
    startDate: '2025-01-15',
    endDate: '2040-01-15',
    interest: { kind: 'monthly', day: 15 },
    principalMode: 'free',
    graceEnd: null,
    shortenOnPrepay: true,
    dayCount: 'skip_first',
    feeFreePerYear: 0,
    minPrepay: 0,
    minPrincipalPerYear: 0,
    paidBy: 'owner',
    fundWalletId: null,
    archivedAt: null,
    rates: [{ id: 'rate-1', fromDate: '2025-01-15', partAMicro: 7_000_000, partBMicro: 2_500_000 }],
    fees: [],
    figures: [],
    state: {
      principalLeft: 2_800_000_000,
      interestAccrued: 11_500_000,
    } as ContractLoanBase['state'],
    createdAt: '2025-01-15T00:00:00Z',
    updatedAt: '2025-01-15T00:00:00Z',
    ...over,
  };
}

const loansResp = {
  loans: [
    loan({ id: 'loan-a', name: 'HĐ chính' }),
    loan({ id: 'loan-wife', name: 'HĐ vợ', paidBy: 'other' }),
    loan({ id: 'loan-old', name: 'HĐ cũ', archivedAt: '2026-01-01T00:00:00Z' }),
  ],
};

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
      'GET /api/me/personal/loans': loansResp,
      'POST /api/me/personal/wallets/add': () =>
        Response.json({ wallet: { id: 'w-new' } }, { status: 201 }),
    });

    renderAt(<WalletForm open onClose={() => {}} />);

    expect(screen.queryByTestId('wallet-form-goal')).not.toBeInTheDocument();
    await user.type(screen.getByTestId('wallet-form-name'), 'Du lịch');
    await user.click(screen.getByTestId('wallet-form-kind-saving'));
    expect(screen.getByTestId('wallet-form-kind-saving')).toHaveTextContent('Saving');

    const goal = screen.getByTestId('wallet-form-goal');
    expect(within(goal).getByTestId('wallet-form-goal-target')).toHaveTextContent('Amount goal');
    expect(within(goal).getByTestId('wallet-form-goal-loan')).toHaveTextContent('Link a loan');

    await user.click(screen.getByTestId('wallet-form-goal-target'));
    expect(screen.getByTestId('wallet-form-submit')).toBeDisabled();

    await user.type(screen.getByTestId('wallet-form-goal-amount-input'), '50000000');
    expect(screen.getByTestId('wallet-form-submit')).toBeDisabled();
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

  it('saving kind linked to a loan lists only own unarchived loans and sets their fund wallet', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'GET /api/me/personal/loans': loansResp,
      'POST /api/me/personal/wallets/add': () =>
        Response.json({ wallet: { id: 'w-new' } }, { status: 201 }),
      'PUT /api/me/personal/loans/loan-a': () =>
        Response.json({ loan: { ...loan({ id: 'loan-a' }), fundWalletId: 'w-new' } }),
    });

    renderAt(<WalletForm open onClose={() => {}} />);

    await user.type(screen.getByTestId('wallet-form-name'), 'Quỹ nhà');
    await user.click(screen.getByTestId('wallet-form-kind-saving'));
    await user.click(screen.getByTestId('wallet-form-goal-loan'));

    expect(await screen.findByTestId('wallet-form-goal-loan-loan-a')).toBeInTheDocument();
    expect(screen.queryByTestId('wallet-form-goal-loan-loan-wife')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wallet-form-goal-loan-loan-old')).not.toBeInTheDocument();
    expect(screen.getByTestId('wallet-form-submit')).toBeDisabled();

    await user.click(screen.getByTestId('wallet-form-goal-loan-loan-a'));
    expect(screen.getByTestId('wallet-form-submit')).toBeEnabled();
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT' && c.path === '/api/me/personal/loans/loan-a');
      expect(put?.body).toMatchObject({ fundWalletId: 'w-new', name: 'HĐ chính', paidBy: 'owner' });
    });
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/me/personal/wallets/add');
    expect(post?.body).toMatchObject({ kind: 'saving', savingGoal: null });
  });

  it('a failed loan link after create retries only the link, not the wallet', async () => {
    const user = userEvent.setup();
    let putCount = 0;
    const { calls } = mockApi({
      'GET /api/me/personal/loans': loansResp,
      'POST /api/me/personal/wallets/add': () =>
        Response.json({ wallet: { id: 'w-new' } }, { status: 201 }),
      'PUT /api/me/personal/loans/loan-a': () => {
        putCount += 1;
        if (putCount === 1) {
          return Response.json(
            { error: { code: 'INTERNAL', message: 'Boom' } },
            { status: 500 },
          );
        }
        return Response.json({ loan: { ...loan({ id: 'loan-a' }), fundWalletId: 'w-new' } });
      },
    });
    const onClose = vi.fn();

    renderAt(<WalletForm open onClose={onClose} />);

    await user.type(screen.getByTestId('wallet-form-name'), 'Quỹ nhà');
    await user.click(screen.getByTestId('wallet-form-kind-saving'));
    await user.click(screen.getByTestId('wallet-form-goal-loan'));
    await user.click(await screen.findByTestId('wallet-form-goal-loan-loan-a'));
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => expect(putCount).toBe(1));
    await waitFor(() => expect(screen.getByTestId('wallet-form-submit')).toBeEnabled());
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => expect(putCount).toBe(2));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const posts = calls.filter(
      (c) => c.method === 'POST' && c.path === '/api/me/personal/wallets/add',
    );
    expect(posts).toHaveLength(1);
    const lastPut = calls.filter((c) => c.method === 'PUT').at(-1);
    expect(lastPut?.body).toMatchObject({ fundWalletId: 'w-new' });
  });

  it('switching an edited saving wallet from loan goal to amount goal unlinks its loans', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet();
    const { calls } = mockApi({
      'GET /api/me/personal/loans': {
        loans: [loan({ id: 'loan-a', name: 'HĐ chính', fundWalletId: 'w-save' })],
      },
      'PATCH /api/me/personal/wallets/w-save': () => Response.json({ wallet }),
      'PUT /api/me/personal/loans/loan-a': () =>
        Response.json({ loan: { ...loan({ id: 'loan-a' }), fundWalletId: null } }),
    });

    renderAt(<WalletForm open onClose={() => {}} wallet={wallet} />);

    expect(screen.getByTestId('wallet-form-goal-loan')).toHaveAttribute('aria-pressed', 'true');
    await screen.findByTestId('wallet-form-goal-loan-loan-a');

    await user.click(screen.getByTestId('wallet-form-goal-target'));
    await user.type(screen.getByTestId('wallet-form-goal-amount-input'), '50000000');
    await user.type(screen.getByTestId('wallet-form-goal-date'), '2027-12-31');
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT' && c.path === '/api/me/personal/loans/loan-a');
      expect(put?.body).toMatchObject({ fundWalletId: null, name: 'HĐ chính' });
    });
    const patch = calls.find((c) => c.method === 'PATCH' && c.path === '/api/me/personal/wallets/w-save');
    expect(patch?.body).toMatchObject({
      savingGoal: { targetAmount: 50_000_000, targetDate: '2027-12-31' },
    });
  });

  it('editing a saving wallet keeps its amount goal', async () => {
    const user = userEvent.setup();
    const wallet = savingWallet({
      savingGoal: { targetAmount: 50_000_000, targetDate: '2027-12-31' },
    });
    const { calls } = mockApi({
      'GET /api/me/personal/loans': loansResp,
      'PATCH /api/me/personal/wallets/w-save': () => Response.json({ wallet }),
    });

    renderAt(<WalletForm open onClose={() => {}} wallet={wallet} />);

    expect(screen.getByTestId('wallet-form-goal-target')).toHaveAttribute('aria-pressed', 'true');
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
    'GET /api/me/personal/loans': loansResp,
    ...extra,
  });
  return renderAt(<WalletScreen />, { route: `/wallets/${wallet.id}`, path: '/wallets/:id' });
}

describe('WalletScreen — saving goal card', () => {
  it('amount goal shows progress, remaining, date and a monthly amount', async () => {
    renderWallet(
      savingWallet({ savingGoal: { targetAmount: 50_000_000, targetDate: '2099-12-31' } }),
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
        savingGoal: { targetAmount: 50_000_000, targetDate: '2099-12-31' },
      }),
    );

    const card = await screen.findByTestId('wallet-goal-card');
    expect(within(card).getByTestId('wallet-goal-reached')).toHaveTextContent('Goal reached');
    expect(within(card).queryByTestId('wallet-goal-monthly')).not.toBeInTheDocument();
  });

  it('loan goal shows the next interest bill, the deposit hint and the 12-month cover', async () => {
    const fund: ContractLoanFundView = {
      coverMonths: 12,
      stressMicro: 20_000,
      cover: 300_000_000,
      target: 300_000_000,
      have: 20_000_000,
      nextBill: { date: '2027-03-15', amount: 72_000_000, depositBefore: '2027-03-10' },
    };
    renderWallet(savingWallet(), {
      'GET /api/me/personal/loans': {
        loans: [loan({ id: 'loan-a', fundWalletId: 'w-save' })],
      },
      'GET /api/me/personal/loans/funds/w-save': fund,
    });

    const card = await screen.findByTestId('wallet-goal-card');
    await waitFor(() =>
      expect(card).toHaveTextContent('Interest due 15/03/2027: 72.000.000₫'),
    );
    const bar = within(card).getByRole('progressbar');
    expect(bar).toHaveAttribute('aria-valuenow', '27');
    expect(bar).toHaveAttribute('aria-label', 'Interest due 15/03/2027: 72.000.000₫');
    expect(bar).toHaveAttribute('aria-valuetext', 'Saved 20.000.000₫ of 72.000.000₫');
    expect(within(card).getByTestId('wallet-goal-deposit')).toHaveTextContent('15/03/2027');
    expect(within(card).getByTestId('wallet-goal-cover')).toHaveTextContent('Buffer short 280.000.000₫');
  });

  it('loan goal over the bill shows Goal reached, covered note without deposit hint, and Buffer OK', async () => {
    const fund: ContractLoanFundView = {
      coverMonths: 12,
      stressMicro: 20_000,
      cover: 300_000_000,
      target: 300_000_000,
      have: 400_000_000,
      nextBill: { date: '2027-03-15', amount: 72_000_000, depositBefore: '2027-03-10' },
    };
    renderWallet(savingWallet({ balance: 400_000_000, vndValue: 400_000_000 }), {
      'GET /api/me/personal/loans': {
        loans: [loan({ id: 'loan-a', fundWalletId: 'w-save' })],
      },
      'GET /api/me/personal/loans/funds/w-save': fund,
    });

    const card = await screen.findByTestId('wallet-goal-card');
    await waitFor(() =>
      expect(within(card).getByTestId('wallet-goal-reached')).toHaveTextContent('Goal reached'),
    );
    expect(within(card).getByTestId('wallet-goal-covered')).toHaveTextContent(
      'Covered. Keep it in this wallet until 15/03/2027.',
    );
    expect(within(card).queryByTestId('wallet-goal-deposit')).not.toBeInTheDocument();
    expect(within(card).getByTestId('wallet-goal-cover')).toHaveTextContent('Buffer OK');
  });

  it('loan goal hides deposit hint when fewer than 30 days remain to the bill', async () => {
    const soon = new Date();
    soon.setDate(soon.getDate() + 10);
    const soonYmd = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`;
    const fund: ContractLoanFundView = {
      coverMonths: 12,
      stressMicro: 20_000,
      cover: 300_000_000,
      target: 300_000_000,
      have: 20_000_000,
      nextBill: { date: soonYmd, amount: 72_000_000, depositBefore: soonYmd },
    };
    renderWallet(savingWallet(), {
      'GET /api/me/personal/loans': {
        loans: [loan({ id: 'loan-a', fundWalletId: 'w-save' })],
      },
      'GET /api/me/personal/loans/funds/w-save': fund,
    });

    const card = await screen.findByTestId('wallet-goal-card');
    await waitFor(() => expect(within(card).getByTestId('wallet-goal-cover')).toBeInTheDocument());
    expect(within(card).queryByTestId('wallet-goal-deposit')).not.toBeInTheDocument();
  });

  it('everyday wallets show no goal card', async () => {
    renderWallet(savingWallet({ kind: 'everyday' }));
    await screen.findByTestId('wallet-quick-add');
    expect(screen.queryByTestId('wallet-goal-card')).not.toBeInTheDocument();
  });
});

describe('WalletForm — kind switch on a wallet with entries (#123 §18)', () => {
  it('lets an everyday wallet with entries become saving, but never investment', () => {
    mockApi({ 'GET /api/me/personal/loans': loansResp });
    renderAt(
      <WalletForm
        open
        onClose={() => {}}
        wallet={savingWallet({ id: 'w-day', name: 'Vietcombank', kind: 'everyday', entryCount: 3 })}
      />,
    );
    expect(screen.getByTestId('wallet-form-kind-everyday')).toBeDisabled();
    expect(screen.getByTestId('wallet-form-kind-investment')).toBeDisabled();
    expect(screen.getByTestId('wallet-form-kind-saving')).toBeEnabled();
  });

  it('lets a saving wallet with entries go back to everyday', () => {
    mockApi({ 'GET /api/me/personal/loans': loansResp });
    renderAt(<WalletForm open onClose={() => {}} wallet={savingWallet({ entryCount: 2 })} />);
    expect(screen.getByTestId('wallet-form-kind-everyday')).toBeEnabled();
    expect(screen.getByTestId('wallet-form-kind-investment')).toBeDisabled();
  });
});
