import type { JSX } from 'react';
import { Link } from 'react-router';
import { vnDate } from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { useLoans } from '@cc/web-data-access/contractLoans';
import { Amount } from '@cc/web-ui/components/Amount';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Icon } from '@cc/web-ui/components/icons';
import { formatLoanRatePct, latestLoanRate } from './loanRates';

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

/** Shows `DD/MM` when in the current year, or `DD/MM/YYYY` for any other year. */
export function formatLoanDayMonthSmart(
  ymd: string | null | undefined,
  currentYear?: string,
): string {
  if (!ymd) return '—';
  const [y, m, d] = ymd.split('-');
  if (!y || !m || !d) return ymd;
  const cur = currentYear ?? vnDate(new Date()).slice(0, 4);
  return y === cur ? `${d}/${m}` : `${d}/${m}/${y}`;
}

export interface LoansSectionProps {
  title?: string;
  alwaysShowTitle?: boolean;
}

export function LoansSection({
  title,
  alwaysShowTitle = false,
}: LoansSectionProps = {}): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const loansQuery = useLoans();
  const loans = loansQuery.data?.loans ?? [];

  return (
    <section data-testid="loans-section" className="flex flex-col gap-2">
      {(alwaysShowTitle || loans.length > 0 || loansQuery.isPending || loansQuery.error) && (
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 className="m-0 text-sm font-semibold text-muted-foreground">
            {title ?? t('loans.sectionTitle')}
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
      )}

      {loansQuery.isPending ? (
        <SkeletonList rows={2} />
      ) : loansQuery.error ? (
        <InlineError error={loansQuery.error} onRetry={loansQuery.refetch} />
      ) : loans.length === 0 ? (
        <Link to="/loans/new" data-testid="loans-empty-add"
          className="flex items-center gap-2 min-h-11 px-4 rounded-xl bg-card text-sm font-semibold text-primary no-underline focus-visible:ring-2 focus-visible:ring-ring">
          <Icon name="plus" size={16} />
          {t('loans.addLoan')}
        </Link>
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
                  <div className="font-semibold text-sm text-foreground line-clamp-2 leading-snug">
                    {loan.name}
                  </div>
                  {loan.state.paidOff ? (
                    <Pill tone="success" className="mt-1">
                      {t('loans.paidOff')}
                    </Pill>
                  ) : (
                    <>
                      <div className="text-xs text-muted-foreground truncate tabular-nums mt-0.5">
                        {t('loans.listMeta', {
                          end: formatLoanMonthYear(loan.endDate),
                          rate: `${formatLoanRatePct(totalMicro, lang)}%`,
                        })}
                      </div>
                      {loan.paidBy === 'other' && (
                        <Pill tone="neutral" className="mt-1">
                          {t('loans.otherPayerBadge')}
                        </Pill>
                      )}
                    </>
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
