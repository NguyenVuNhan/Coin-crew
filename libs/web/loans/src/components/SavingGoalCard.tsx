import type { JSX, ReactNode } from 'react';
import { Link } from 'react-router';
import { formatMoney, type CurrencyCode, type WalletDetailView, type WalletSavingGoal } from '@cc/core';
import { useT } from '../copy';
import { Button } from '@cc/web-ui/components/Button';
import { Pill } from '@cc/web-ui/components/Pill';
import { cn } from '@cc/web-ui/lib/utils';
import { todayLocal } from '@cc/web-util/localDate';

type PaydayLine = { text: string; needsPlan: boolean; hasPlan: boolean };

function formatFullDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

/** Whole months left until `target` (YYYY-MM-DD), at least 1; null once the date has passed. */
export function monthsUntil(today: string, target: string): number | null {
  if (target < today) return null;
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  const [gy, gm, gd] = target.split('-').map(Number) as [number, number, number];
  let months = (gy - ty) * 12 + (gm - tm);
  if (gd < td) months -= 1;
  return Math.max(1, months);
}

/** Amount to put aside each month, rounded up (to 1.000 for whole-unit currencies like VND). */
export function perMonth(remaining: number, months: number, currency: CurrencyCode): number {
  const raw = Math.ceil(remaining / months);
  return currency === 'VND' ? Math.ceil(raw / 1000) * 1000 : raw;
}

/** Whole percent of `goal` reached, clamped to 0..100. */
export function percent(have: number, goal: number): number {
  if (goal <= 0) return 100;
  return Math.max(0, Math.min(100, Math.floor((have / goal) * 100)));
}

export function GoalProgress({
  pct,
  reached,
  label,
  valueText,
}: {
  pct: number;
  reached: boolean;
  label?: string;
  valueText?: string;
}): JSX.Element {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuetext={valueText}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="w-full h-2 rounded-full bg-muted overflow-hidden"
    >
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-150 ease-out motion-reduce:transition-none',
          reached ? 'bg-success' : 'bg-primary',
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function ReachedPill(): JSX.Element {
  const t = useT();
  return (
    <Pill tone="success" data-testid="wallet-goal-reached">
      {t('wallet.goalReached')}
    </Pill>
  );
}

function CardShell({ children }: { children: ReactNode }): JSX.Element {
  return (
    <section
      data-testid="wallet-goal-card"
      className="fsl-wallet-goal rounded-xl bg-card p-4 flex flex-col gap-3"
    >
      {children}
    </section>
  );
}

function PaydayNote({ payday }: { payday: PaydayLine }): JSX.Element {
  const t = useT();
  return (
    <div className="flex flex-col">
      <p data-testid="wallet-goal-payday" className="m-0 text-sm text-muted-foreground">
        {payday.text}
      </p>
      {payday.needsPlan && (
        <Link
          to="/allocation/plans"
          data-testid="wallet-goal-open-plan"
          className="inline-flex items-center self-start min-h-11 text-sm font-semibold text-primary hover:underline underline-offset-4"
        >
          {t('wallet.goalOpenPlan')}
        </Link>
      )}
    </div>
  );
}

function TargetGoal({
  wallet,
  goal,
  payday,
  onStartNew,
}: {
  wallet: WalletDetailView;
  goal: WalletSavingGoal;
  payday: PaydayLine | null;
  onStartNew: () => void;
}): JSX.Element {
  const t = useT();
  const have = goal.saved;
  const finished = goal.targetDate !== null && goal.reached;
  const reached = finished || have >= goal.targetAmount;
  const remaining = Math.max(0, goal.targetAmount - have);
  const months = goal.targetDate === null ? null : monthsUntil(todayLocal(), goal.targetDate);
  const showMonthly = months !== null && (payday === null || !payday.hasPlan);
  const amount = formatMoney(goal.targetAmount, wallet.currency);
  const targetHeading =
    goal.targetDate === null
      ? t('wallet.goalTargetNoDate', { amount })
      : t('wallet.goalTarget', { amount, date: formatFullDate(goal.targetDate) });
  const targetValueText = t('loans.planner.billSavedOf', {
    saved: formatMoney(have, wallet.currency),
    bill: formatMoney(goal.targetAmount, wallet.currency),
  });

  return (
    <CardShell>
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 text-sm font-semibold text-muted-foreground">{t('wallet.goalTitle')}</h2>
        {reached && <ReachedPill />}
      </div>
      <p className="m-0 text-base font-semibold text-foreground tabular-nums">{targetHeading}</p>
      {!finished && (
        <GoalProgress
          pct={percent(have, goal.targetAmount)}
          reached={reached}
          label={targetHeading}
          valueText={targetValueText}
        />
      )}
      {!reached && (
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span className="text-muted-foreground">{t('wallet.goalRemaining')}</span>
          <span className="flex flex-col items-end">
            <span
              data-testid="wallet-goal-remaining"
              className="font-semibold text-foreground tabular-nums"
            >
              {formatMoney(remaining, wallet.currency)}
            </span>
            {showMonthly && (
              <span
                data-testid="wallet-goal-monthly"
                className="text-xs text-muted-foreground tabular-nums"
              >
                {t('wallet.goalPerMonth', {
                  amount: formatMoney(perMonth(remaining, months, wallet.currency), wallet.currency),
                })}
              </span>
            )}
          </span>
        </div>
      )}
      {!wallet.archived && payday !== null && <PaydayNote payday={payday} />}
      {finished && !wallet.archived && (
        <Button
          variant="secondary"
          block
          data-testid="wallet-goal-start-new"
          onClick={onStartNew}
        >
          {t('wallet.goalStartNew')}
        </Button>
      )}
    </CardShell>
  );
}

export function SavingGoalCard(p: {
  wallet: WalletDetailView;
  payday: { text: string; needsPlan: boolean; hasPlan: boolean } | null;
  onStartNew: () => void;
}): JSX.Element | null {
  if (p.wallet.kind !== 'saving' || !p.wallet.savingGoal) return null;
  return (
    <TargetGoal
      wallet={p.wallet}
      goal={p.wallet.savingGoal}
      payday={p.payday}
      onStartNew={p.onStartNew}
    />
  );
}
