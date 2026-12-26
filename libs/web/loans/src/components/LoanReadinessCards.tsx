import type { ReactNode } from 'react';
import { formatMoney, type LoanOverview, type LoanObligationView } from '@cc/core';
import { useT } from '../copy';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { Pill } from '@cc/web-ui/components/Pill';
import { formatLoanDayMonthSmart } from './LoansSection';

export const loanDateLabel = (date: string | null) => formatLoanDayMonthSmart(date, '');

export function loanEntryHref(loanId: string, part: 'principal' | 'interest' | 'fee', dueId?: string) {
  return `/entries/new?loanId=${encodeURIComponent(loanId)}${dueId ? `&dueId=${encodeURIComponent(dueId)}` : ''}&part=${part}`;
}

export function unpaidDue(due: LoanObligationView) {
  return due.principal > (due.paidPrincipal ?? 0) || due.interest > (due.paidInterest ?? 0);
}

export function LoanCard({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3 rounded-xl bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 min-w-0 text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Metric({ label, value, shortfall = false }: { label: string; value: number; shortfall?: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="tabular-nums"><Amount value={value} size="sm" tone={shortfall ? 'danger' : 'neutral'} /></dd>
    </div>
  );
}

export function LoanReadinessCards({ overview, today, archived, linked }: {
  overview: LoanOverview; today: string; archived: boolean; linked: boolean;
}) {
  const t = useT();
  const returnedSavings = overview.returnedSavings ?? [];
  const upcoming = [...overview.obligations].sort((a, b) => a.date.localeCompare(b.date))
    .find((due) => due.type === 'monthly' && due.date >= today && unpaidDue(due));
  const nextAnnual = overview.annualGaps[0];
  const deadline = overview.annualGaps.find((bill) => bill.date === overview.latestMaturity);
  const target = overview.monthlyTarget;
  const projection = overview.readyOn
    ? t('loanManual.ready', { date: loanDateLabel(overview.readyOn) })
    : overview.projectionGap
      ? t('loanManual.projectedGap', { date: loanDateLabel(overview.projectionGap.date), amount: formatMoney(overview.projectionGap.shortfall, 'VND') })
      : overview.payoffShortfall !== null
        ? t('loanManual.payoffGap', { amount: formatMoney(overview.payoffShortfall, 'VND') })
        : t('loanManual.projectionReason');

  return (
    <>
      <section className="space-y-1.5 rounded-xl bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-sm text-muted-foreground">{t('loanManual.outstanding')}</p>
          {archived && <Pill tone="neutral">{t('loanManual.archived')}</Pill>}
        </div>
        <Amount value={overview.outstandingPrincipal} size="xl" />
        {overview.scheduledEndDate && (
          <p className="m-0 text-xs tabular-nums text-muted-foreground">
            {t('loanManual.bankEnd')} · <time dateTime={overview.scheduledEndDate}>{loanDateLabel(overview.scheduledEndDate)}</time>
          </p>
        )}
      </section>

      <LoanCard title={t(archived ? (linked ? 'loanSavings.title' : 'loanManual.holdings') : 'loanManual.readinessSummary')}>
        <div className="divide-y divide-border">
          {!archived && (
            <>
              <div className="space-y-2 pb-3">
                <h3 className="m-0 text-sm font-semibold">{t('loanManual.target')}</h3>
                {target === null ? (
                  <p className="m-0 text-sm text-muted-foreground">{t('loanManual.targetMissing')}</p>
                ) : (
                  <>
                    {target > 0 && (
                      <progress
                        max={target}
                        value={Math.min(target, Math.max(0, overview.freshContributions))}
                        aria-label={t('loanManual.contributions')}
                        className="h-2 w-full accent-primary"
                      />
                    )}
                    <dl className="m-0">
                      <Metric label={t('loanManual.contributions')} value={overview.freshContributions} />
                      <Metric label={t('loanManual.target')} value={target} />
                      <Metric label={t('loanManual.monthlyRemaining')} value={overview.monthlyRemaining} />
                    </dl>
                    {linked && (
                      <p className="m-0 text-xs text-muted-foreground">{t('loanSavings.monthRule')}</p>
                    )}
                  </>
                )}
              </div>

              <div className="space-y-2 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="m-0 text-sm font-semibold">{t('loanManual.annualCoverage')}</h3>
                  {nextAnnual && (
                    <time className="text-xs font-semibold tabular-nums text-muted-foreground" dateTime={nextAnnual.date}>
                      {loanDateLabel(nextAnnual.date)}
                    </time>
                  )}
                </div>
                {nextAnnual ? (
                  <dl className="m-0">
                    <Metric label={t('loanManual.remaining')} value={nextAnnual.outstanding} />
                    <Metric label={t('loanManual.covered')} value={nextAnnual.covered} />
                  </dl>
                ) : (
                  <p className="m-0 text-sm text-muted-foreground">{t('loanManual.noDeadline')}</p>
                )}
                {deadline && (
                  <dl className="m-0">
                    {deadline.date <= today ? (
                      <Metric label={t('loanManual.cashNow')} value={deadline.cashNeededNow} shortfall={deadline.cashNeededNow > 0} />
                    ) : (
                      <>
                        <Metric label={t('loanManual.annualGap', { date: loanDateLabel(deadline.date) })} value={deadline.shortfall} shortfall />
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-1 text-sm">
                          <dt className="text-muted-foreground">{t('loanManual.latestMaturity')}</dt>
                          <dd className="font-semibold tabular-nums">
                            <time dateTime={deadline.date}>{loanDateLabel(deadline.date)}</time>
                            {overview.maxDays !== null ? ` · ${t('loanManual.maxDays', { count: overview.maxDays })}` :
                              overview.maxMonths !== null ? ` · ${t('loanManual.maxMonths', { count: overview.maxMonths })}` : ''}
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                )}
                {!deadline && nextAnnual && (
                  <p className="m-0 text-xs text-muted-foreground">{t('loanManual.noDeadline')}</p>
                )}
                {linked && returnedSavings.length > 0 && (
                  <ul className="m-0 list-none space-y-2 p-0 pt-1">
                    {returnedSavings.map((item) => (
                      <li
                        key={item.depositId}
                        data-testid={`loan-returned-${item.depositId}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-foreground tabular-nums break-words"
                      >
                        <span className="min-w-0 flex-1">
                          {t('loanSavings.returned', {
                            amount: formatMoney(item.amount, 'VND'),
                            wallet: item.walletName,
                            date: loanDateLabel(item.returnedOn),
                          })}
                        </span>
                        <Button
                          variant="secondary"
                          href={`/entries/new?type=expense&wallet=${encodeURIComponent(item.walletId)}&saveAgain=${encodeURIComponent(item.depositId)}`}
                          data-testid={`loan-save-again-${item.depositId}`}
                          className="min-h-11 shrink-0"
                        >
                          {t('loanSavings.saveAgain')}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                {upcoming && (
                  <dl className="m-0 border-t border-border pt-2">
                    <Metric
                      label={`${t('loanManual.nextMonthly')} · ${loanDateLabel(upcoming.date)}`}
                      value={upcoming.interest - (upcoming.paidInterest ?? 0)}
                    />
                  </dl>
                )}
              </div>

              <div className="space-y-2 py-3">
                <h3 className="m-0 text-sm font-semibold">{t('loanManual.projection')}</h3>
                <p className="m-0 text-sm font-medium">{projection}</p>
                {overview.scheduleIncomplete && (
                  <p className="m-0 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-foreground">
                    {t('loanManual.incomplete')}
                  </p>
                )}
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer select-none py-1 font-medium text-muted-foreground">
                    {t('loanManual.assumptionsToggle')}
                  </summary>
                  <p className="m-0 pt-1">{t('loanManual.projectionAssumptions')}</p>
                </details>
              </div>
            </>
          )}

          <div className={archived ? 'space-y-2' : 'space-y-2 pt-3'}>
            {!archived && <h3 className="m-0 text-sm font-semibold">{t(linked ? 'loanSavings.title' : 'loanManual.holdings')}</h3>}
            <dl className="m-0">
              <Metric label={t(linked ? 'loanSavings.savedSoFar' : 'loanManual.totalReserved')} value={overview.totalReserved} />
              {!linked && overview.earnedInterest > 0 && <Metric label={t('loanManual.earnings')} value={overview.earnedInterest} />}
            </dl>
            {overview.holdingsByWallet.length === 0 && (
              <p className="m-0 text-sm text-muted-foreground">{t(linked ? 'loanSavings.empty' : 'loanManual.noHoldings')}</p>
            )}
            {overview.holdingsByWallet.map((wallet) => (
              <div key={wallet.walletId} className="border-t border-border pt-2">
                <h4 className="m-0 break-words text-xs font-semibold text-foreground">{wallet.walletName}</h4>
                <dl className="m-0">
                  {wallet.holdings.map((holding) => {
                    const kind = t(holding.availableNow ? 'loanManual.liquid' : 'loanManual.locked');
                    const maturity = holding.maturityDate ? t('loanManual.maturity', { date: loanDateLabel(holding.maturityDate) }) : null;
                    return <Metric key={holding.depositId ?? 'cash'} label={maturity ? `${kind} · ${maturity}` : kind} value={holding.amount} />;
                  })}
                </dl>
                {wallet.holdings.some((holding) => !holding.availableNow && !holding.availableOn) && (
                  <p className="m-0 text-xs text-muted-foreground">{t('loanManual.availabilityPending')}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      </LoanCard>
    </>
  );
}

function currentDues(dues: LoanObligationView[], today: string) {
  // Pick the previous installment before checking payments so older arrears never replace it.
  const previous = dues.filter((due) => due.date < today).at(-1);
  const next = dues.find((due) => due.date >= today && unpaidDue(due));
  const shown = previous && unpaidDue(previous) ? [previous] : [];
  if (next) shown.push(next);
  return shown;
}

export function LoanDues({ loanId, overview, today, archived, editHref }: {
  loanId: string; overview: LoanOverview; today: string; archived: boolean; editHref?: string;
}) {
  const t = useT();
  const dues = [...overview.obligations].sort((a, b) => a.date.localeCompare(b.date));
  const shown = currentDues(dues, today);
  return (
    <LoanCard title={t('loanManual.schedule')}>
      {dues.length === 0 ? (
        <div className="space-y-2">
          <p className="m-0 text-sm text-muted-foreground">{t('loanManual.noSchedule')}</p>
          {!archived && editHref && (
            <Button variant="secondary" href={editHref}>{t('loanManual.edit')}</Button>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {shown.map((due) => {
            const principal = Math.max(0, due.principal - (due.paidPrincipal ?? 0));
            const interest = Math.max(0, due.interest - (due.paidInterest ?? 0));
            const overdue = due.date < today;
            const partial = due.paidPrincipal > 0 || due.paidInterest > 0;
            const coverage = overview.annualGaps.find((bill) => bill.id === due.id);

            return (
              <li key={due.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{t(due.type === 'annual' ? 'loanManual.annual' : 'loanManual.monthly')}</span>
                    <time className="tabular-nums text-muted-foreground" dateTime={due.date}>{loanDateLabel(due.date)}</time>
                    {overdue && <Pill tone="warning">{t('loanManual.overdue')}</Pill>}
                    {partial && <Pill tone="neutral">{t('loanManual.partial')}</Pill>}
                  </div>
                  <Amount value={principal + interest} size="sm" />
                </div>
                {(due.type === 'annual' || coverage) && (
                  <dl className="m-0">
                    {due.type === 'annual' && <Metric label={t('loanManual.principal')} value={principal} />}
                    {due.type === 'annual' && <Metric label={t('loanManual.interest')} value={interest} />}
                    {coverage && <Metric label={t('loanManual.covered')} value={coverage.covered} />}
                    {coverage && coverage.shortfall > 0 && (
                      <Metric label={t('loanManual.annualGap', { date: loanDateLabel(due.date) })} value={coverage.shortfall} shortfall />
                    )}
                  </dl>
                )}
                {!archived && (
                  <div className="flex flex-wrap gap-2">
                    {principal > 0 && <Button variant="secondary" href={loanEntryHref(loanId, 'principal', due.id)}>{t('loanManual.recordPrincipal')}</Button>}
                    {interest > 0 && <Button variant="secondary" href={loanEntryHref(loanId, 'interest', due.id)}>{t('loanManual.recordInterest')}</Button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </LoanCard>
  );
}
