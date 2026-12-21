import type { ReactNode } from 'react';
import { formatMoney, type LoanOverview, type LoanObligationView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { Pill } from '@cc/web-ui/components/Pill';
import { formatLoanDayMonthSmart } from './LoansSection';

export const loanDateLabel = (date: string | null) => formatLoanDayMonthSmart(date, '');

export function loanEntryHref(loanId: string, part: 'principal' | 'interest' | 'fee', dueId?: string) {
  return `/entries/new?loanId=${encodeURIComponent(loanId)}${dueId ? `&dueId=${encodeURIComponent(dueId)}` : ''}&part=${part}`;
}

export function unpaidDue(due: LoanObligationView) {
  return due.principal > due.paidPrincipal || due.interest > due.paidInterest;
}

export function LoanCard({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3 rounded-xl bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="m-0 text-base font-semibold">{title}</h2>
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
      <dd><Amount value={value} size="sm" tone={shortfall ? 'danger' : 'neutral'} /></dd>
    </div>
  );
}

export function LoanReadinessCards({ overview, today, archived }: { overview: LoanOverview; today: string; archived: boolean }) {
  const t = useT();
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
      <div className="space-y-1 rounded-xl bg-card p-5">
        <p className="text-sm text-muted-foreground">{t('loanManual.outstanding')}</p>
        <Amount value={overview.outstandingPrincipal} size="xl" />
        {overview.scheduledEndDate && (
          <p className="text-sm text-muted-foreground">{t('loanManual.bankEnd')} · <time dateTime={overview.scheduledEndDate}>{loanDateLabel(overview.scheduledEndDate)}</time></p>
        )}
        {archived && <div><Pill tone="neutral">{t('loanManual.archived')}</Pill></div>}
      </div>
      {!archived && (
        <>
          <LoanCard title={t('loanManual.target')}>
            {target === null ? <p className="text-sm text-muted-foreground">{t('loanManual.targetMissing')}</p> : (
              <>
                {target > 0 && <progress max={target} value={Math.min(target, Math.max(0, overview.freshContributions))}
                  aria-label={t('loanManual.contributions')} className="h-2 w-full accent-primary" />}
                <dl>
                  <Metric label={t('loanManual.contributions')} value={overview.freshContributions} />
                  <Metric label={t('loanManual.target')} value={target} />
                  <Metric label={t('loanManual.monthlyRemaining')} value={overview.monthlyRemaining} />
                </dl>
              </>
            )}
          </LoanCard>

          <LoanCard title={t('loanManual.annualCoverage')}>
            {nextAnnual ? (
              <>
                <time className="text-sm font-semibold" dateTime={nextAnnual.date}>{loanDateLabel(nextAnnual.date)}</time>
                <dl>
                  <Metric label={t('loanManual.remaining')} value={nextAnnual.outstanding} />
                  <Metric label={t('loanManual.covered')} value={nextAnnual.covered} />
                </dl>
              </>
            ) : <p className="text-sm text-muted-foreground">{t('loanManual.noDeadline')}</p>}
            {deadline && (
              <dl className="border-t border-border pt-2">
                {deadline.date <= today ? (
                  <Metric label={t('loanManual.cashNow')} value={deadline.cashNeededNow} shortfall={deadline.cashNeededNow > 0} />
                ) : (
                  <>
                    <Metric label={t('loanManual.annualGap', { date: loanDateLabel(deadline.date) })} value={deadline.shortfall} shortfall />
                    <div className="flex flex-wrap justify-between gap-x-3 text-sm">
                      <dt className="text-muted-foreground">{t('loanManual.latestMaturity')}</dt>
                      <dd className="font-semibold">
                        <time dateTime={deadline.date}>{loanDateLabel(deadline.date)}</time>
                        {overview.maxDays !== null ? ` · ${t('loanManual.maxDays', { count: overview.maxDays })}` :
                          overview.maxMonths !== null ? ` · ${t('loanManual.maxMonths', { count: overview.maxMonths })}` : ''}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
            )}
            {!deadline && nextAnnual && <p className="text-sm text-muted-foreground">{t('loanManual.noDeadline')}</p>}
          </LoanCard>

          {upcoming && (
            <LoanCard title={t('loanManual.nextMonthly')}>
              <dl><Metric label={loanDateLabel(upcoming.date)} value={upcoming.interest - upcoming.paidInterest} /></dl>
            </LoanCard>
          )}

          <LoanCard title={t('loanManual.projection')}>
            <p className="text-sm font-semibold">{projection}</p>
            <p className="text-sm text-muted-foreground">{t('loanManual.projectionAssumptions')}</p>
            {overview.scheduleIncomplete && <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning-foreground">{t('loanManual.incomplete')}</p>}
          </LoanCard>
        </>
      )}

      <LoanCard title={t('loanManual.holdings')}>
        <dl>
          <Metric label={t('loanManual.totalReserved')} value={overview.totalReserved} />
          {overview.earnedInterest > 0 && <Metric label={t('loanManual.earnings')} value={overview.earnedInterest} />}
        </dl>
        {overview.holdingsByWallet.length === 0 && <p className="text-sm text-muted-foreground">{t('loanManual.noHoldings')}</p>}
        {overview.holdingsByWallet.map((wallet) => (
          <div key={wallet.walletId} className="border-t border-border pt-3">
            <h3 className="break-words text-sm font-semibold">{wallet.walletName}</h3>
            <dl>
              {wallet.holdings.map((holding) => {
                const kind = t(holding.availableNow ? 'loanManual.liquid' : 'loanManual.locked');
                const maturity = holding.maturityDate ? t('loanManual.maturity', { date: loanDateLabel(holding.maturityDate) }) : null;
                return <Metric key={holding.depositId ?? 'cash'} label={maturity ? `${kind} · ${maturity}` : kind} value={holding.amount} />;
              })}
            </dl>
            {wallet.holdings.some((holding) => !holding.availableNow && !holding.availableOn) && (
              <p className="text-xs text-muted-foreground">{t('loanManual.availabilityPending')}</p>
            )}
          </div>
        ))}
      </LoanCard>
    </>
  );
}

export function LoanDues({ loanId, overview, today, archived, edit }: {
  loanId: string; overview: LoanOverview; today: string; archived: boolean; edit: () => void;
}) {
  const t = useT();
  const dues = [...overview.obligations].sort((a, b) => a.date.localeCompare(b.date));
  return (
    <LoanCard title={t('loanManual.schedule')} action={!archived && <Button variant="ghost" onClick={edit}>{t('loanManual.editSchedule')}</Button>}>
      {dues.length === 0 ? <p className="text-sm text-muted-foreground">{t('loanManual.noSchedule')}</p> : (
        <ul className="divide-y divide-border">
          {dues.map((due) => {
            const principal = due.principal - due.paidPrincipal;
            const interest = due.interest - due.paidInterest;
            const overdue = due.date < today && unpaidDue(due);
            const partial = unpaidDue(due) && (due.paidPrincipal > 0 || due.paidInterest > 0);
            const coverage = overview.annualGaps.find((bill) => bill.id === due.id);

            return (
              <li key={due.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold">{t(due.type === 'annual' ? 'loanManual.annual' : 'loanManual.monthly')}</span>
                  <time dateTime={due.date}>{loanDateLabel(due.date)}</time>
                  {overdue && <Pill tone="warning">{t('loanManual.overdue')}</Pill>}
                  {partial && <Pill tone="neutral">{t('loanManual.partial')}</Pill>}
                  {!unpaidDue(due) && <Pill tone="success">{t('loanManual.paid')}</Pill>}
                </div>
                <dl>
                  {due.type === 'annual' && <Metric label={t('loanManual.principal')} value={principal} />}
                  <Metric label={t('loanManual.interest')} value={interest} />
                  {coverage && <Metric label={t('loanManual.covered')} value={coverage.covered} />}
                  {coverage && coverage.shortfall > 0 && (
                    <Metric label={t('loanManual.annualGap', { date: loanDateLabel(due.date) })} value={coverage.shortfall} shortfall />
                  )}
                </dl>
                {!archived && unpaidDue(due) && (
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
