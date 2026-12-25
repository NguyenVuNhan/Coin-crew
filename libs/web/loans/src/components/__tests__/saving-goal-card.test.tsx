import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WalletDetailView, WalletSavingGoal } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt } from '@cc/web-shared/test/render';
import { SavingGoalCard } from '../SavingGoalCard';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 25, 10, 0, 0));
  setLang('en');
});

afterEach(() => {
  vi.useRealTimers();
});

function makeWallet(
  goal: WalletSavingGoal,
  over: Partial<WalletDetailView> = {},
): WalletDetailView {
  return {
    id: 'w-sav',
    name: 'Savings',
    currency: 'VND',
    balance: 10_000_000,
    isDefault: false,
    kind: 'saving',
    startAmount: 10_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 10_000_000,
    icon: null,
    sortOrder: 0,
    archived: false,
    entryCount: 1,
    savingGoal: goal,
    ...over,
  };
}

function renderCard(
  wallet: WalletDetailView,
  payday: { text: string; needsPlan: boolean; hasPlan: boolean } | null = null,
  onStartNew = vi.fn(),
) {
  const rendered = renderAt(
    <SavingGoalCard wallet={wallet} payday={payday} onStartNew={onStartNew} />,
    { route: '/wallets/w-sav', path: '/wallets/:id' },
  );
  setLang('en');
  return { ...rendered, onStartNew };
}

describe('SavingGoalCard', () => {
  it('shows undated goal heading and no monthly figure', () => {
    const wallet = makeWallet({
      targetAmount: 50_000_000,
      targetDate: null,
      reached: false,
      saved: 10_000_000,
    });
    renderCard(wallet);

    expect(screen.getByTestId('wallet-goal-card')).toHaveClass('fsl-wallet-goal');
    expect(screen.getByText('Reach 50.000.000₫')).toBeInTheDocument();
    expect(screen.queryByTestId('wallet-goal-monthly')).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '20');
  });

  it('uses goal.saved including deposits for progress and reached check', () => {
    const wallet = makeWallet(
      {
        targetAmount: 50_000_000,
        targetDate: '2027-06-01',
        reached: false,
        saved: 50_000_000,
      },
      { balance: 10_000_000 },
    );
    renderCard(wallet);

    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByTestId('wallet-goal-reached')).toHaveTextContent('Goal reached');
    expect(screen.queryByTestId('wallet-goal-remaining')).not.toBeInTheDocument();
  });

  it('shows pill and Start a new goal button without progress bar for a finished goal with saved 0', async () => {
    const user = userEvent.setup();
    const onStartNew = vi.fn();
    const wallet = makeWallet(
      {
        targetAmount: 12_000_000,
        targetDate: '2027-06-01',
        reached: true,
        saved: 0,
      },
      { balance: 0 },
    );
    renderCard(
      wallet,
      { text: "Goal reached, so payday won't add more", needsPlan: false, hasPlan: true },
      onStartNew,
    );

    expect(screen.getByTestId('wallet-goal-reached')).toHaveTextContent('Goal reached');
    expect(screen.getByText('Reach 12.000.000₫ by 01/06/2027')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wallet-goal-remaining')).not.toBeInTheDocument();
    expect(screen.getByTestId('wallet-goal-payday')).toHaveTextContent(
      "Goal reached, so payday won't add more",
    );

    const button = screen.getByTestId('wallet-goal-start-new');
    expect(button).toHaveTextContent('Start a new goal');
    await user.click(button);
    expect(onStartNew).toHaveBeenCalledTimes(1);
  });

  it('shows no button for a full undated goal', () => {
    const wallet = makeWallet(
      {
        targetAmount: 50_000_000,
        targetDate: null,
        reached: false,
        saved: 50_000_000,
      },
      { balance: 10_000_000 },
    );
    renderCard(wallet, {
      text: 'Full for now. Payday adds to it again if you use some',
      needsPlan: false,
      hasPlan: true,
    });

    expect(screen.getByTestId('wallet-goal-reached')).toHaveTextContent('Goal reached');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect(screen.queryByTestId('wallet-goal-start-new')).not.toBeInTheDocument();
  });

  it('hides the button, payday line and open plan link on archived wallets', () => {
    const wallet = makeWallet(
      {
        targetAmount: 12_000_000,
        targetDate: '2027-06-01',
        reached: true,
        saved: 0,
      },
      { archived: true, balance: 0 },
    );
    renderCard(wallet, {
      text: 'You have no allocation plan yet',
      needsPlan: true,
      hasPlan: false,
    });

    expect(screen.getByTestId('wallet-goal-reached')).toBeInTheDocument();
    expect(screen.queryByTestId('wallet-goal-start-new')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wallet-goal-payday')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wallet-goal-open-plan')).not.toBeInTheDocument();
  });

  it('shows the open plan link only when payday.needsPlan is true', () => {
    const wallet = makeWallet({
      targetAmount: 50_000_000,
      targetDate: null,
      reached: false,
      saved: 10_000_000,
    });

    const { rerender } = renderCard(wallet, {
      text: 'Not in your allocation plan',
      needsPlan: true,
      hasPlan: true,
    });

    const link = screen.getByTestId('wallet-goal-open-plan');
    expect(link).toHaveTextContent('Open plan');
    expect(link).toHaveAttribute('href', '/allocation/plans');

    rerender(
      <SavingGoalCard
        wallet={wallet}
        payday={{ text: "Gets its share of your plan until it's full", needsPlan: false, hasPlan: true }}
        onStartNew={vi.fn()}
      />,
    );

    expect(screen.getByTestId('wallet-goal-payday')).toHaveTextContent(
      "Gets its share of your plan until it's full",
    );
    expect(screen.queryByTestId('wallet-goal-open-plan')).not.toBeInTheDocument();
  });

  it('shows monthly figure with payday null or hasPlan false and hides it with hasPlan true', () => {
    const wallet = makeWallet({
      targetAmount: 24_000_000,
      targetDate: '2027-06-25',
      reached: false,
      saved: 0,
    });

    const { rerender } = renderCard(wallet, null);
    expect(screen.getByTestId('wallet-goal-monthly')).toBeInTheDocument();

    rerender(
      <SavingGoalCard
        wallet={wallet}
        payday={{ text: 'No plan yet', needsPlan: true, hasPlan: false }}
        onStartNew={vi.fn()}
      />,
    );
    expect(screen.getByTestId('wallet-goal-monthly')).toBeInTheDocument();

    rerender(
      <SavingGoalCard
        wallet={wallet}
        payday={{ text: 'Payday will suggest about 4.000.000₫ until 25/06/2027', needsPlan: false, hasPlan: true }}
        onStartNew={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('wallet-goal-monthly')).not.toBeInTheDocument();
  });
});
