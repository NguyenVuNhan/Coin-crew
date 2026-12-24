import type { JSX } from 'react';
import { formatVnd, type LoanOverview, type ReservationLotSelection } from '@cc/core';
import { planReadiness } from '@cc/core-loans';
import { useLoanReadiness, useLoans } from '@cc/web-data-access/contractLoans';
import { useT } from '../copy';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { ReservationPicker, type ReservationPickerProps } from './ReservationPicker';
import { FundingLine, selectionTotal } from './ReservationFunding';

interface ProposedDeposit {
  walletId: string;
  amount: number;
  fundingLots: readonly ReservationLotSelection[];
}

function maturityWindow(overview: LoanOverview, startDate: string, deposit?: ProposedDeposit) {
  const reservedDebit = deposit ? selectionTotal(deposit.fundingLots) : 0;
  if (!deposit || reservedDebit <= 0 || reservedDebit > deposit.amount ||
    !overview.holdingsByWallet || !overview.obligations) return overview;

  // The cutoff is the first bill needing the proposed deposit. Remove the cash
  // it locks before looking for that bill, and keep other wallets' funds available.
  const holdings = overview.holdingsByWallet.flatMap(({ walletId, holdings }) =>
    holdings.flatMap((holding) => {
      if (!holding.availableNow && !holding.availableOn) return [];
      const amount = holding.kind === 'cash' && walletId === deposit.walletId
        ? Math.max(0, holding.amount - reservedDebit)
        : holding.amount;
      return amount > 0 ? [{ amount, availableOn: holding.availableOn }] : [];
    }),
  );
  const preview = planReadiness({
    today: todayLocal(),
    startDate,
    monthlyTarget: overview.monthlyTarget ?? 0,
    outstandingPrincipal: overview.outstandingPrincipal,
    freshContributions: overview.freshContributions,
    holdings,
    obligations: overview.obligations.map((due) => ({
      id: due.id,
      date: due.date,
      kind: due.type,
      principalRemaining: Math.max(0, due.principal - due.paidPrincipal),
      interestRemaining: Math.max(0, due.interest - due.paidInterest),
    })),
  });
  // The server can account for historical availability at overdue deadlines.
  if (overview.latestMaturity && (!preview.latestMaturity || overview.latestMaturity <= preview.latestMaturity)) {
    return overview;
  }
  return preview;
}

export function DepositReservation({ value, onChange, startDate, endDate, proposedDeposit }: ReservationPickerProps & {
  startDate: string;
  endDate: string | null;
  proposedDeposit?: ProposedDeposit;
}): JSX.Element {
  const t = useT();
  const loans = useLoans({ enabled: value !== null });
  const loan = value ? loans.data?.loans.find(({ reservationId }) => reservationId === value) : undefined;
  const readiness = useLoanReadiness(loan?.id, { startDate });
  const overview = readiness.data;
  const window = overview && maturityWindow(overview, startDate, proposedDeposit);
  const maturity = window?.latestMaturity;
  const maxDays = window?.maxDays;
  const maxMonths = window?.maxMonths;
  const term = maxDays != null ? t('loanManual.maxDays', { count: maxDays }) :
    maxMonths != null ? t('loanManual.maxMonths', { count: maxMonths }) : null;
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
              <dd className="m-0 text-right tabular-nums font-semibold">
                {formatDayMonthYear(maturity)}
                {term && <span className="block text-xs font-medium text-muted-foreground">{term}</span>}
              </dd>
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
