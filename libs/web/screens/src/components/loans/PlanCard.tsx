import type { JSX } from 'react';
import { formatMoney, type LoanPlanKey, type LoanPlanView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Pill } from '@cc/web-ui/components/Pill';
import { cn } from '@cc/web-ui/lib/utils';
import { formatLoanMonthYear } from './LoansSection';

export function loanPlanName(key: LoanPlanKey, t: ReturnType<typeof useT>): string {
  switch (key) {
    case 'contract':
      return t('loans.plan.contract');
    case 'comfortable':
      return t('loans.plan.comfortable');
    case 'fastest':
      return t('loans.plan.fastest');
    case 'custom':
      return t('loans.plan.custom');
  }
}

function formatMonthsSooner(months: number, t: ReturnType<typeof useT>): string {
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (years > 0 && rem > 0) {
    return t('loans.planYearsMonths', { years: String(years), months: String(rem) });
  }
  if (years > 0) {
    return t('loans.planYears', { years: String(years) });
  }
  return t('loans.planMonths', { months: String(rem) });
}

function formatPlanMonth(ym: string): string {
  const [y, m] = ym.split('-');
  if (!y || !m) return ym;
  return `${m}/${y}`;
}

export interface PlanCardProps {
  plan: LoanPlanView;
  selected: boolean;
  adopted: boolean;
  available: number;
  onSelect: () => void;
}

export function PlanCard({
  plan,
  selected,
  adopted,
  available,
  onSelect,
}: PlanCardProps): JSX.Element {
  const t = useT();
  const title = loanPlanName(plan.key, t);

  return (
    <div
      data-testid="loan-plan-card"
      data-plan-key={plan.key}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        'rounded-xl bg-card p-4 flex flex-col gap-2 cursor-pointer transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        adopted || selected ? 'border-primary ring-2 ring-primary' : 'border-border hover:bg-accent',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-base text-foreground">{title}</span>
        {adopted && <Pill tone="accent">{t('loans.planCurrentBadge')}</Pill>}
      </div>

      <div className="divide-y divide-border text-sm">
        <div className="flex items-baseline justify-between gap-2 py-2 first:pt-0">
          <span className="text-muted-foreground">{t('loans.planMonthlyExtra')}</span>
          <span className="font-semibold text-foreground tabular-nums">
            {formatMoney(plan.monthlyExtra, 'VND')}
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-2 py-2">
          <span className="text-muted-foreground">{t('loans.planEndDate')}</span>
          <span className="font-semibold text-foreground tabular-nums">
            {formatLoanMonthYear(plan.endDate)}
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-2 py-2 last:pb-0">
          <span className="text-muted-foreground">{t('loans.planTotalInterest')}</span>
          <span className="font-semibold text-foreground tabular-nums">
            {formatMoney(plan.totalInterest, 'VND')}
          </span>
        </div>
      </div>

      {plan.key !== 'contract' && (plan.interestSaved > 0 || plan.monthsSooner > 0) && (
        <div className="text-xs font-medium text-success tabular-nums">
          {t('loans.planSaved', {
            interest: formatMoney(plan.interestSaved, 'VND'),
            duration: formatMonthsSooner(plan.monthsSooner, t),
          })}
        </div>
      )}

      {selected && plan.months.length > 0 && (
        <div
          data-testid="loan-plan-months"
          className="mt-1 pt-3 border-t border-border flex flex-col gap-1.5"
        >
          <div className="text-xs font-semibold text-muted-foreground">
            {t('loans.planNext12Months')}
          </div>
          <div className="divide-y divide-border">
            {plan.months.map((m) => (
              <div
                key={m.month}
                className="flex items-baseline justify-between gap-2 py-1.5 text-xs tabular-nums"
              >
                <span className="text-foreground font-medium">{formatPlanMonth(m.month)}</span>
                <div className="flex items-baseline gap-2 text-right">
                  {m.short > 0 ? (
                    <span className="font-semibold text-danger">
                      {t('loans.planShortfall', { amount: formatMoney(m.short, 'VND') })}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      {`${t('loans.planRequired', { amount: formatMoney(m.required, 'VND') })} · ${t(
                        'loans.planExtra',
                        { amount: formatMoney(m.extra, 'VND') },
                      )}`}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
          {available > 0 && (
            <div className="text-xs text-muted-foreground tabular-nums pt-1">
              {t('loans.planGuaranteeNote', { amount: formatMoney(available, 'VND') })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
