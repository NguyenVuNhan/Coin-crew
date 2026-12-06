import type { JSX, ReactNode } from 'react';
import { Link } from 'react-router';
import { formatMoney, type CurrencyCode, type WalletDetailView } from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { useLoanFund, useLoans } from '@cc/web-data-access/contractLoans';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';
import { todayLocal } from '@cc/web-util/localDate';
import { formatLoanRatePct } from './loans/loanRates';

function formatFullDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

/** Whole calendar days from `today` to `target` (both YYYY-MM-DD); negative if `target` is in the past. */
export function daysUntil(today: string, target: string): number {
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  const [gy, gm, gd] = target.split('-').map(Number) as [number, number, number];
  return Math.round((Date.UTC(gy, gm - 1, gd) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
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

function TargetGoal({ wallet }: { wallet: WalletDetailView }): JSX.Element {
  const t = useT();
  const goal = wallet.savingGoal!;
  const have = wallet.balance;
  const reached = have >= goal.targetAmount;
  const remaining = Math.max(0, goal.targetAmount - have);
  const months = monthsUntil(todayLocal(), goal.targetDate);
  const targetHeading = t('wallet.goalTarget', {
    amount: formatMoney(goal.targetAmount, wallet.currency),
    date: formatFullDate(goal.targetDate),
  });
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
      <GoalProgress
        pct={percent(have, goal.targetAmount)}
        reached={reached}
        label={targetHeading}
        valueText={targetValueText}
      />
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
            {months !== null && (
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
    </CardShell>
  );
}

function LoanGoal({ walletId, loanNames }: { walletId: string; loanNames: string[] }): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const fundQuery = useLoanFund(walletId);

  if (fundQuery.isPending) {
    return (
      <CardShell>
        <Skeleton height={64} radius="lg" />
      </CardShell>
    );
  }
  if (fundQuery.error || !fundQuery.data) {
    return (
      <CardShell>
        <InlineError error={fundQuery.error} onRetry={() => fundQuery.refetch()} />
      </CardShell>
    );
  }

  const fund = fundQuery.data;
  const bill = fund.nextBill;
  const reached = bill !== null && fund.have >= bill.amount;
  const coverShort = Math.max(0, fund.cover - fund.have);
  const billHeading = bill
    ? t('wallet.goalBill', {
        date: formatFullDate(bill.date),
        amount: formatMoney(bill.amount, 'VND'),
      })
    : '';
  const billValueText = bill
    ? t('loans.planner.billSavedOf', {
        saved: formatMoney(fund.have, 'VND'),
        bill: formatMoney(bill.amount, 'VND'),
      })
    : '';
  const showDepositHint = bill !== null && !reached && daysUntil(todayLocal(), bill.date) >= 30;

  return (
    <CardShell>
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col min-w-0">
          <h2 className="m-0 text-sm font-semibold text-muted-foreground">{t('wallet.goalTitle')}</h2>
          <span className="text-xs text-muted-foreground truncate">{loanNames.join(' · ')}</span>
        </div>
        {reached && <ReachedPill />}
      </div>

      {bill ? (
        <>
          <p className="m-0 text-base font-semibold text-foreground tabular-nums">{billHeading}</p>
          <GoalProgress
            pct={percent(fund.have, bill.amount)}
            reached={reached}
            label={billHeading}
            valueText={billValueText}
          />
          {reached ? (
            <p
              data-testid="wallet-goal-covered"
              className="m-0 rounded-xl bg-secondary text-secondary-foreground px-3 py-2.5 text-xs leading-relaxed tabular-nums"
            >
              {t('wallet.goalBillCovered', { date: formatFullDate(bill.date) })}
            </p>
          ) : showDepositHint ? (
            <div
              data-testid="wallet-goal-deposit"
              className="rounded-xl bg-secondary text-secondary-foreground px-3 py-2.5 text-xs leading-relaxed tabular-nums"
            >
              {t('loans.planner.depositHint', {
                date: formatFullDate(bill.date),
                example: formatFullDate(bill.depositBefore),
              })}
            </div>
          ) : null}
        </>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{t('wallet.goalNoBill')}</p>
      )}

      <div className="border-t border-border pt-3">
        <Link
          to={`/loans/funds/${encodeURIComponent(walletId)}`}
          className="flex min-h-11 items-center justify-between gap-2 text-sm text-foreground no-underline hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
        >
          <span className="text-muted-foreground">
            {t('loans.coverSub', {
              months: String(fund.coverMonths),
              stress: formatLoanRatePct(fund.stressMicro, lang),
            })}
          </span>
          <span className="flex items-center gap-1 shrink-0">
            <span
              data-testid="wallet-goal-cover"
              className={cn(
                'font-semibold tabular-nums',
                coverShort > 0 ? 'text-foreground' : 'text-success',
              )}
            >
              {coverShort > 0
                ? t('loans.coverShort', { amount: formatMoney(coverShort, 'VND') })
                : t('loans.coverOk')}
            </span>
            <Icon name="chevronRight" size={16} className="text-muted-foreground" />
          </span>
        </Link>
      </div>
    </CardShell>
  );
}

/** Goal card on a saving wallet's page (spec §18.1): an amount-by-date target, or the linked loans' next interest bill. */
export function SavingGoalCard({ wallet }: { wallet: WalletDetailView }): JSX.Element | null {
  const isSaving = wallet.kind === 'saving';
  const loansQuery = useLoans({ enabled: isSaving && !wallet.savingGoal });

  if (!isSaving) return null;
  if (wallet.savingGoal) return <TargetGoal wallet={wallet} />;

  const linked = (loansQuery.data?.loans ?? []).filter(
    (l) => l.fundWalletId === wallet.id && l.paidBy === 'owner' && !l.archivedAt,
  );
  if (linked.length === 0) return null;
  return <LoanGoal walletId={wallet.id} loanNames={linked.map((l) => l.name)} />;
}
