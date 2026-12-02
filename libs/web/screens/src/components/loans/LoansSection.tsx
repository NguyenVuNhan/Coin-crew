import type { JSX } from 'react';
import { Link } from 'react-router';
import type { ContractLoanRateView } from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { useLoans } from '@cc/web-data-access/contractLoans';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';

export function formatLoanMonthYear(ymd: string | null | undefined): string {
  if (!ymd) return '—';
  const [y, m] = ymd.split('-');
  if (!y || !m) return ymd;
  return `${m}/${y}`;
}

export function formatLoanDayMonth(ymd: string | null | undefined): string {
  if (!ymd) return '—';
  const [, m, d] = ymd.split('-');
  if (!m || !d) return ymd;
  return `${d}/${m}`;
}

export function formatLoanRatePct(micro: number, lang: string): string {
  const pct = micro / 10_000;
  const fixed = Math.round(pct * 100) % 10 !== 0 ? pct.toFixed(2) : pct.toFixed(1);
  return lang === 'vi' ? fixed.replace('.', ',') : fixed;
}

export function latestLoanRate(rates: ContractLoanRateView[]): ContractLoanRateView | null {
  if (rates.length === 0) return null;
  return rates.reduce((best, r) => (r.fromDate >= best.fromDate ? r : best), rates[0]!);
}

export function LoansSection(): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const loansQuery = useLoans();
  const loans = loansQuery.data?.loans ?? [];

  return (
    <section data-testid="loans-section" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="m-0 text-sm font-semibold text-muted-foreground">
          {t('loans.sectionTitle')}
        </h2>
        {loans.length > 0 && (
          <Link
            to="/loans/new"
            data-testid="loans-add-short"
            className="inline-flex items-center min-h-11 px-1 text-sm font-semibold text-primary no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          >
            {t('loans.addShort')}
          </Link>
        )}
      </div>

      {loansQuery.isPending ? (
        <SkeletonList rows={2} />
      ) : loansQuery.error ? (
        <InlineError error={loansQuery.error} onRetry={loansQuery.refetch} />
      ) : loans.length === 0 ? (
        <EmptyState
          icon="house"
          title={t('loans.sectionTitle')}
          body={t('loans.emptyBody')}
          action={
            <Button variant="primary" block href="/loans/new" data-testid="loans-empty-add">
              {t('loans.addLoan')}
            </Button>
          }
        />
      ) : (
        <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
          {loans.map((loan) => {
            const latest = latestLoanRate(loan.rates);
            const totalMicro = latest ? latest.partAMicro + latest.partBMicro : 0;
            return (
              <Link
                key={loan.id}
                to={`/loans/${encodeURIComponent(loan.id)}`}
                data-testid="loan-row"
                className="flex items-center gap-3 px-4 py-3 min-h-14 text-foreground no-underline hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0">
                  <Icon name="house" size={18} />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm text-foreground truncate">{loan.name}</div>
                  {loan.state.paidOff ? (
                    <Pill tone="success" className="mt-1">
                      {t('loans.paidOff')}
                    </Pill>
                  ) : loan.paidBy === 'other' ? (
                    <Pill tone="neutral" className="mt-1">
                      {t('loans.otherPayerBadge')}
                    </Pill>
                  ) : (
                    <div className="text-xs text-muted-foreground truncate tabular-nums">
                      {t('loans.listMeta', {
                        end: formatLoanMonthYear(loan.endDate),
                        rate: `${formatLoanRatePct(totalMicro, lang)}%`,
                      })}
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <Amount value={loan.state.principalLeft} size="sm" tone="neutral" />
                  <div className="text-xs text-muted-foreground">{t('loans.principalLeftSub')}</div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
