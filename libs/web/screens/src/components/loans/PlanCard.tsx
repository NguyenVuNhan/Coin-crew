import { useId, useState, type JSX, type KeyboardEvent, type Ref } from 'react';
import { formatMoney, type LoanPlanKey, type LoanPlanView } from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { Pill } from '@cc/web-ui/components/Pill';
import { cn } from '@cc/web-ui/lib/utils';
import { formatLoanDayMonthSmart, formatLoanMonthYear } from './LoansSection';
import { formatCompactVnd } from './loanRates';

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
  onKeyDown?: (e: KeyboardEvent<HTMLButtonElement>) => void;
  radioRef?: Ref<HTMLButtonElement>;
  tabIndex?: number;
  /** Optional helper returning `DD/MM` when an interest payment falls in `YYYY-MM`. */
  interestDayHint?: (ym: string) => string | null;
}

export function PlanCard({
  plan,
  selected,
  adopted,
  available,
  onSelect,
  onKeyDown,
  radioRef,
  tabIndex = 0,
  interestDayHint,
}: PlanCardProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const title = loanPlanName(plan.key, t);
  const monthsId = useId();
  const [monthsOpen, setMonthsOpen] = useState(true);

  const fullInterest = formatMoney(plan.totalInterest, 'VND');
  const compactInterest = formatCompactVnd(plan.totalInterest, lang);

  return (
    <div
      data-testid="loan-plan-card"
      data-plan-key={plan.key}
      data-adopted={adopted ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) onSelect();
      }}
      className={cn(
        'rounded-xl bg-card p-4 flex flex-col gap-2 transition-colors',
        adopted
          ? 'border-2 border-primary'
          : selected
            ? 'border border-border ring-1 ring-primary'
            : 'border border-border hover:bg-accent',
      )}
    >
      <button
        ref={radioRef}
        type="button"
        role="radio"
        aria-checked={selected}
        tabIndex={tabIndex}
        onClick={onSelect}
        onKeyDown={onKeyDown}
        className="w-full text-left bg-transparent border-0 p-0 flex flex-col gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-base text-foreground">
            {adopted && (
              <Icon name="check" size={16} className="text-primary shrink-0" />
            )}
            <span>{title}</span>
          </span>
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
            <span
              aria-label={fullInterest}
              className="font-semibold text-foreground tabular-nums"
            >
              <span aria-hidden="true">{compactInterest}</span>
              <span className="sr-only">{fullInterest}</span>
            </span>
          </div>
          {plan.finalLump && (
            <div
              data-testid="loan-plan-final-lump"
              className="flex items-baseline justify-between gap-2 py-2 last:pb-0"
            >
              <span className="text-muted-foreground">{t('loans.planFinalLump')}</span>
              <span
                aria-label={`${formatLoanDayMonthSmart(plan.finalLump.date)} · ${formatMoney(plan.finalLump.amount, 'VND')}`}
                className="font-semibold text-foreground tabular-nums"
              >
                <span aria-hidden="true">
                  {`${formatLoanDayMonthSmart(plan.finalLump.date)} · ${formatCompactVnd(plan.finalLump.amount, lang)}`}
                </span>
                <span className="sr-only">{formatMoney(plan.finalLump.amount, 'VND')}</span>
              </span>
            </div>
          )}
        </div>

        {plan.key !== 'contract' && (plan.interestSaved > 0 || plan.monthsSooner > 0) && (
          <div className="text-xs font-medium text-success tabular-nums">
            {plan.monthsSooner === 0
              ? t('loans.planSavedOnTime', {
                  interest: formatCompactVnd(plan.interestSaved, lang),
                })
              : t('loans.planSaved', {
                  interest: formatCompactVnd(plan.interestSaved, lang),
                  duration: formatMonthsSooner(plan.monthsSooner, t),
                })}
          </div>
        )}
      </button>

      {selected && plan.months.length > 0 && (
        <div className="mt-1 pt-2 border-t border-border flex flex-col gap-1.5">
          <button
            type="button"
            aria-expanded={monthsOpen}
            aria-controls={monthsId}
            onClick={() => setMonthsOpen((v) => !v)}
            className="flex items-center justify-between gap-2 w-full min-h-11 py-1 text-left bg-transparent border-0 cursor-pointer text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          >
            <span>{t('loans.planNext12Months')}</span>
            <Icon name={monthsOpen ? 'chevronUp' : 'chevronDown'} size={14} />
          </button>

          {monthsOpen && (
            <div id={monthsId} data-testid="loan-plan-months" className="flex flex-col gap-1.5">
              <div className="divide-y divide-border">
                {plan.months.map((m) => {
                  const fundCoversRequired =
                    m.required > 0 && m.coveredByFund >= m.required && m.short === 0;
                  const dayHint = interestDayHint?.(m.month) ?? null;

                  const parts: string[] = [];
                  if (fundCoversRequired) {
                    parts.push(
                      dayHint
                        ? t('loans.planMonthFundCoveredDated', {
                            date: dayHint,
                            amount: formatMoney(m.required, 'VND'),
                          })
                        : t('loans.planMonthFundCovered', {
                            amount: formatMoney(m.required, 'VND'),
                          }),
                    );
                    if (m.extra > 0) {
                      parts.push(t('loans.planExtra', { amount: formatMoney(m.extra, 'VND') }));
                    }
                  } else if (m.short === 0) {
                    if (m.required > 0) {
                      parts.push(
                        t('loans.planRequired', { amount: formatMoney(m.required, 'VND') }),
                      );
                    }
                    if (m.extra > 0) {
                      parts.push(t('loans.planExtra', { amount: formatMoney(m.extra, 'VND') }));
                    }
                    if (parts.length === 0) {
                      parts.push(t('loans.planMonthNone'));
                    }
                  }

                  return (
                    <div
                      key={m.month}
                      className="flex items-baseline justify-between gap-2 py-1.5 text-xs tabular-nums"
                    >
                      <span className="text-foreground font-medium shrink-0">
                        {formatPlanMonth(m.month)}
                      </span>
                      <div className="flex items-baseline gap-2 text-right">
                        {m.short > 0 ? (
                          <span className="font-semibold text-danger">
                            {t('loans.planShortfallFor', {
                              amount: formatMoney(m.short, 'VND'),
                            })}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">{parts.join(' · ')}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {available > 0 && (
                <div className="text-xs text-muted-foreground tabular-nums pt-1">
                  {t('loans.planGuaranteeNote', { amount: formatMoney(available, 'VND') })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
