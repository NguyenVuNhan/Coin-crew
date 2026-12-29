import type { ReactNode } from 'react';
import { formatMoney, type LoanOverview, type LoanObligationView } from '@cc/core';
import { useLoans } from '@cc/web-data-access/contractLoans';
import { useLang } from '@cc/web-i18n';
import { useT } from '../copy';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { Pill } from '@cc/web-ui/components/Pill';
import { joinNames } from './depositLoans';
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

export function LoanReadinessCards({ overview, today, archived, activeLoanIds }: {
  overview: LoanOverview; today: string; archived: boolean; activeLoanIds?: ReadonlySet<string>;
}) {
  const t = useT();
  const [lang] = useLang();
  const returnedSavings = overview.returnedSavings ?? [];
  const hasSharedReturned = returnedSavings.some((item) => Boolean(item.sharedWith && item.sharedWith.length > 0));
  const loansQuery = useLoans({ enabled: activeLoanIds === undefined && hasSharedReturned });
  const knownActiveLoanIds = activeLoanIds ?? (
    loansQuery.data
      ? new Set(loansQuery.data.loans.filter((item) => !item.archivedAt).map((item) => item.id))
      : null
  );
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

      {!archived && (
        <LoanCard title={t('loanManual.readinessSummary')}>
          <div className="divide-y divide-border">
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
                  <p className="m-0 text-xs text-muted-foreground">{t('loanSavings.monthRule')}</p>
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
              {returnedSavings.length > 0 && (
                <ul className="m-0 list-none space-y-2 p-0 pt-1">
                  {returnedSavings.map((item) => {
                    const isShared = Boolean(item.sharedWith && item.sharedWith.length > 0);
                    const activeCount = isShared
                      ? (archived ? 0 : 1) +
                        item.sharedWith!.filter((other) =>
                          knownActiveLoanIds ? knownActiveLoanIds.has(other.id) : true,
                        ).length
                      : 1;
                    return (
                      <li
                        key={item.depositId}
                        data-testid={`loan-returned-${item.depositId}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-foreground tabular-nums break-words"
                      >
                        <span className="min-w-0 flex-1 basis-40 break-words">
                          {isShared
                            ? t('loanSavings.returnedPart', {
                                amount: formatMoney(item.amount, 'VND'),
                                total: formatMoney(item.savingAmount ?? item.amount, 'VND'),
                                wallet: item.walletName,
                                date: loanDateLabel(item.returnedOn),
                                names: joinNames(item.sharedWith!.map((other) => other.name), lang),
                              })
                            : t('loanSavings.returned', {
                                amount: formatMoney(item.amount, 'VND'),
                                wallet: item.walletName,
                                date: loanDateLabel(item.returnedOn),
                              })}
                        </span>
                        <Button
                          variant="secondary"
                          href={`/entries/new?type=expense&wallet=${encodeURIComponent(item.walletId)}&saveAgain=${encodeURIComponent(item.depositId)}`}
                          data-testid={`loan-save-again-${item.depositId}`}
                          className="h-auto min-h-11 max-w-full shrink-0 whitespace-normal text-center"
                        >
                          {activeCount >= 2
                            ? t('loanSavings.saveAgainAll', { count: activeCount })
                            : t('loanSavings.saveAgain')}
                        </Button>
                      </li>
                    );
                  })}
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

            <div className="space-y-2 pt-3">
              <h3 className="m-0 text-sm font-semibold">{t('loanSavings.title')}</h3>
              <dl className="m-0">
                <Metric label={t('loanSavings.savedSoFar')} value={overview.totalReserved} />
              </dl>
              {overview.holdingsByWallet.length === 0 && (
                <p className="m-0 text-sm text-muted-foreground">{t('loanSavings.empty')}</p>
              )}
              {overview.holdingsByWallet.map((wallet) => (
                <div key={wallet.walletId} className="border-t border-border pt-2">
                  <h4 className="m-0 break-words text-xs font-semibold text-foreground">{wallet.walletName}</h4>
                  <dl className="m-0">
                    {wallet.holdings.map((holding) => {
                      if (holding.sharedWith && holding.sharedWith.length > 0) {
                        const sharedNames = joinNames(holding.sharedWith.map((other) => other.name), lang);
                        return (
                          <div key={holding.depositId ?? 'cash'} className="py-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                              <dt className="min-w-0 flex-1 basis-40 break-words text-sm text-foreground">
                                <span className="block">
                                  {t('loanSavings.part', { amount: formatMoney(holding.savingAmount ?? holding.amount, 'VND') })}
                                </span>
                                {holding.maturityDate && (
                                  <span className="block text-xs tabular-nums text-muted-foreground break-words">
                                    {t('loanSavings.partMeta', {
                                      date: loanDateLabel(holding.maturityDate),
                                      names: sharedNames,
                                    })}
                                  </span>
                                )}
                              </dt>
                              <dd className="ml-auto shrink-0 tabular-nums">
                                <Amount value={holding.amount} size="sm" />
                              </dd>
                            </div>
                            {holding.needsDivision && (
                              <dd className="m-0 mt-1.5 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-foreground break-words">
                                {t('loanSavings.needsDivision')}
                              </dd>
                            )}
                          </div>
                        );
                      }
                      const kind = t('loanManual.locked');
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
      )}
    </>
  );
}

function currentDues(dues: LoanObligationView[], today: string) {
  // Pick the previous installment date before checking payments so older arrears never replace it.
  const prevDate = dues.filter((due) => due.date < today).at(-1)?.date;
  const nextDate = dues.find((due) => due.date >= today && unpaidDue(due))?.date;
  const shown = prevDate ? dues.filter((due) => due.date === prevDate && unpaidDue(due)) : [];
  if (nextDate) shown.push(...dues.filter((due) => due.date === nextDate && unpaidDue(due)));
  return shown;
}

export function LoanDues({ loanId, overview, today, archived, editHref }: {
  loanId: string; overview: LoanOverview; today: string; archived: boolean; editHref?: string;
}) {
  const t = useT();
  const dues = [...overview.obligations].sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));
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
