import type { JSX } from 'react';
import { formatVnd } from '@cc/core';
import { useLoanReadiness, useLoans } from '@cc/web-data-access/contractLoans';
import { useT } from '@cc/web-i18n';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { formatDayMonthYear } from '@cc/web-util/localDate';
import { ReservationPicker, type ReservationPickerProps } from '../ReservationPicker';
import { FundingLine } from '../ReservationFunding';

export function DepositReservation({ value, onChange, startDate, endDate }: ReservationPickerProps & {
  startDate: string;
  endDate: string | null;
}): JSX.Element {
  const t = useT();
  const loans = useLoans({ enabled: value !== null });
  const loan = value ? loans.data?.loans.find(({ reservationId }) => reservationId === value) : undefined;
  const readiness = useLoanReadiness(loan?.id, { startDate });
  const overview = readiness.data;
  const maturity = overview?.latestMaturity;
  return (
    <div className="flex flex-col gap-2">
      <ReservationPicker value={value} onChange={onChange} />
      {overview && (
        <dl className="m-0 flex flex-col gap-2 rounded-xl bg-card px-4 py-3">
          {overview.monthlyTarget !== null && overview.freshContributions !== undefined && (
            <FundingLine label={t('reservation.monthlyProgress')} amount={overview.freshContributions} />
          )}
          {overview.monthlyTarget !== null && (
            <div className="flex justify-between gap-3 text-sm">
              <dt className="text-muted-foreground">{t('reservation.monthlyRemaining')}</dt>
              <dd data-testid="reservation-monthly-remaining" className="m-0 text-right tabular-nums font-semibold">{formatVnd(overview.monthlyRemaining)}</dd>
            </div>
          )}
          {maturity && (
            <div className="flex justify-between gap-3 text-sm">
              <dt className="text-muted-foreground">{t('reservation.latestMaturity')}</dt>
              <dd className="m-0 text-right tabular-nums font-semibold">{formatDayMonthYear(maturity)}</dd>
            </div>
          )}
        </dl>
      )}
      {maturity && endDate && endDate > maturity && (
        <p role="status" data-testid="reservation-maturity-warning" className="m-0 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning-foreground">
          {t('reservation.maturityWarning', { date: formatDayMonthYear(maturity) })}
        </p>
      )}
      {value && loans.error && <InlineError error={loans.error} onRetry={() => void loans.refetch()} />}
      {readiness.error && <InlineError error={readiness.error} onRetry={() => void readiness.refetch()} />}
    </div>
  );
}
