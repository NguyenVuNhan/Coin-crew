import { useState, type JSX } from 'react';
import { Link } from 'react-router';
import { formatMoney } from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { useLoanPlanner } from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { Screen } from '../components/Screen';
import { formatLoanMonthYear } from '../components/loans/LoansSection';
import {
  formatCompactVnd,
  formatLoanRatePct,
} from '../components/loans/loanRates';
import { LoanQuickCalcSheet } from '../components/loans/LoanQuickCalcSheet';

function formatFullDate(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  return `${d}/${m}/${y}`;
}

function formatBpsPct(bps: number, lang: string): string {
  const pct = bps / 100;
  const raw = Number.isInteger(pct)
    ? String(pct)
    : pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return lang === 'vi' ? raw.replace('.', ',') : raw;
}

export function LoanPlannerScreen(): JSX.Element {
  const t = useT();
  const [lang] = useLang();

  const plannerQuery = useLoanPlanner();
  const planner = plannerQuery.data;
  const [quickCalcOpen, setQuickCalcOpen] = useState(false);

  const firstLoan = planner?.loans[0] ?? null;
  const backHref = firstLoan ? `/loans/${encodeURIComponent(firstLoan.id)}` : '/allocation/plans';

  if (plannerQuery.isPending) {
    return (
      <Screen title={t('loans.planner.title')} back={backHref}>
        <SkeletonList rows={5} />
      </Screen>
    );
  }

  if (plannerQuery.error || !planner) {
    return (
      <Screen title={t('loans.planner.title')} back={backHref}>
        <InlineError error={plannerQuery.error} onRetry={plannerQuery.refetch} />
      </Screen>
    );
  }

  const primaryRateMicro = planner.loans[0]?.rateMicro ?? 0;

  return (
    <Screen title={t('loans.planner.title')} back={backHref}>
      <div className="flex flex-col gap-4 w-full pb-6">
        {planner.loans.length === 0 ? (
          <EmptyState title={t('loans.planner.noActiveLoans')} />
        ) : (
          <>
            {planner.loans.map((loan) => {
              if (!loan.planLine) {
                return (
                  <section
                    key={loan.id}
                    data-testid={`planner-loan-card-${loan.id}`}
                    className="rounded-xl bg-muted/60 border border-border p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="m-0 text-base font-semibold text-muted-foreground min-w-0">
                        {loan.name}
                      </h2>
                      <Pill tone="neutral" className="shrink-0">
                        {t('loans.planner.notInPlanPill')}
                      </Pill>
                    </div>
                    <p className="m-0 text-sm text-muted-foreground">
                      {t('loans.planner.notInPlanHint')}
                    </p>
                    <Button variant="secondary" block href="/allocation/plans">
                      {t('loans.planner.addToPlan')}
                    </Button>
                  </section>
                );
              }

              const { planLine, result } = loan;
              const lm = result?.loans[0] ?? null;

              const perPaydayText =
                planLine.mode === 'fixed'
                  ? t('loans.planner.perPaydayFixed', {
                      amount: formatMoney(planLine.perPayday, 'VND'),
                    })
                  : t('loans.planner.perPaydayPercent', {
                      pct: formatBpsPct(planLine.bps ?? 0, lang),
                      amount: formatMoney(planLine.perPayday, 'VND'),
                    });

              return (
                <section
                  key={loan.id}
                  data-testid={`planner-loan-card-${loan.id}`}
                  className="rounded-xl bg-card p-4 flex flex-col gap-3"
                >
                  {/* Header: loan name + in-plan pill */}
                  <div className="flex flex-col items-start gap-1.5">
                    <h2 className="m-0 text-base font-semibold text-foreground">
                      {loan.name}
                    </h2>
                    <Pill tone="accent">
                      {t('loans.planner.inPlanPill', { plan: planLine.planName })}
                    </Pill>
                  </div>

                  {/* Per-payday line + edit link */}
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
                    <span className="text-muted-foreground tabular-nums">{perPaydayText}</span>
                    <Link
                      to="/allocation/plans"
                      className="inline-flex items-center gap-0.5 min-h-11 text-sm font-semibold text-primary no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg px-1"
                    >
                      <span>{t('loans.planner.editInPlan')}</span>
                      <Icon name="chevronRight" size={16} className="shrink-0" />
                    </Link>
                  </div>

                  {/* Shortfall warnings */}
                  {result && result.interestShort > 0 && (
                    <div
                      role="status"
                      data-testid={`planner-short-interest-${loan.id}`}
                      className="rounded-xl bg-warning-soft text-warning-foreground border border-warning-border px-4 py-3 text-sm font-medium tabular-nums"
                    >
                      {t('loans.planner.shortInterest', {
                        amount: formatMoney(result.interestShort, 'VND'),
                      })}
                    </div>
                  )}

                  {result && result.interestShort === 0 && result.requiredShort > 0 && (
                    <div
                      role="status"
                      data-testid={`planner-short-required-${loan.id}`}
                      className="rounded-xl bg-warning-soft text-warning-foreground border border-warning-border px-4 py-3 text-sm font-medium tabular-nums"
                    >
                      {t('loans.planner.shortRequiredPrincipal', {
                        amount: formatMoney(result.requiredShort, 'VND'),
                      })}
                    </div>
                  )}

                  {/* End date + contract summary rows */}
                  {result && (
                    <div className="divide-y divide-border border-t border-border text-sm">
                      <div className="flex items-baseline justify-between gap-2 py-2.5">
                        <span className="text-muted-foreground">
                          {t('loans.planner.projectedEnd')}
                        </span>
                        <span
                          data-testid={`planner-projected-end-${loan.id}`}
                          className="font-semibold text-foreground tabular-nums"
                        >
                          {result.endDate ? formatLoanMonthYear(result.endDate) : '—'}
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-2 py-2.5">
                        <span className="text-muted-foreground">
                          {t('loans.planner.byContract')}
                        </span>
                        <span
                          data-testid={`planner-contract-end-${loan.id}`}
                          className="text-foreground tabular-nums"
                        >
                          {formatLoanMonthYear(result.contractEndDate)}
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-2 py-2.5">
                        <span className="text-muted-foreground">
                          {t('loans.planner.totalRemainingInterest')}
                        </span>
                        <span
                          className="text-foreground tabular-nums text-right"
                          aria-label={`${formatMoney(result.totalInterest, 'VND')} (${formatMoney(result.contractTotalInterest, 'VND')})`}
                        >
                          {formatCompactVnd(result.totalInterest, lang)}{' '}
                          <span className="text-xs text-subtle-foreground">
                            {t('loans.planner.contractInterestSub', {
                              amount: formatCompactVnd(result.contractTotalInterest, lang),
                            })}
                          </span>
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Per-payday saving, principal & deposit hint */}
                  {lm && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-baseline justify-between gap-3 text-sm pt-2 border-t border-border">
                        <span className="font-semibold text-foreground">
                          {t('loans.planner.saveInterest')}
                        </span>
                        <span
                          data-testid={`planner-interest-saving-${loan.id}`}
                          className="font-semibold text-foreground tabular-nums shrink-0"
                        >
                          {formatMoney(lm.interestSaving, 'VND')}
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-semibold text-foreground">
                          {t('loans.planner.payPrincipal')}
                        </span>
                        <span
                          data-testid={`planner-principal-${loan.id}`}
                          className="font-semibold text-foreground tabular-nums shrink-0"
                        >
                          {formatMoney(lm.principal, 'VND')}
                        </span>
                      </div>

                      <div className="rounded-xl bg-secondary text-secondary-foreground px-3 py-2.5 text-xs leading-relaxed tabular-nums">
                        {t('loans.planner.depositHint', {
                          date: formatFullDate(lm.forDate),
                          example: formatFullDate(lm.depositBefore),
                        })}
                      </div>
                    </div>
                  )}

                  {/* Upcoming interest bills */}
                  {result && result.bills.length > 0 && (
                    <div
                      data-testid={`planner-upcoming-bills-${loan.id}`}
                      className="flex flex-col gap-1 pt-2 border-t border-border"
                    >
                      <h3 className="m-0 text-xs font-semibold text-muted-foreground">
                        {t('loans.planner.upcomingInterest')}
                      </h3>
                      <div className="divide-y divide-border">
                        {result.bills.map((bill, idx) => (
                          <div
                            key={`${bill.loanId}-${bill.date}-${idx}`}
                            className="flex items-baseline justify-between gap-3 py-2 text-sm last:pb-0"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-foreground tabular-nums">
                                {formatFullDate(bill.date)}
                              </div>
                              <div className="text-xs text-subtle-foreground">
                                {idx === 0
                                  ? t('loans.planner.billFirstSub')
                                  : t('loans.planner.billPlannedSub')}
                              </div>
                            </div>
                            <span className="font-semibold text-foreground tabular-nums shrink-0">
                              {`≈ ${formatMoney(bill.estimate, 'VND')}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {result?.endDate && (
                    <p className="m-0 text-xs text-subtle-foreground tabular-nums">
                      {t('loans.planner.projectedEndSub', {
                        rate: formatLoanRatePct(loan.rateMicro, lang),
                      })}
                    </p>
                  )}
                </section>
              );
            })}

            {/* Quick calculator */}
            <button
              type="button"
              data-testid="planner-open-quick-calc"
              onClick={() => setQuickCalcOpen(true)}
              className="rounded-xl bg-card p-4 w-full text-left border-0 cursor-pointer hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring flex flex-col gap-1 min-h-11"
            >
              <div className="flex items-center justify-between gap-2 text-sm font-semibold text-primary">
                <span>{t('loans.planner.quickCalcTitle')}</span>
                <Icon name="chevronRight" size={16} className="shrink-0" />
              </div>
              <span className="text-xs text-subtle-foreground">
                {t('loans.planner.quickCalcNote')}
              </span>
            </button>
          </>
        )}

        <p className="m-0 px-1 text-xs text-muted-foreground">{t('loans.disclaimer')}</p>
      </div>

      <LoanQuickCalcSheet
        open={quickCalcOpen}
        onClose={() => setQuickCalcOpen(false)}
        defaultLoanRateMicro={primaryRateMicro}
      />
    </Screen>
  );
}
