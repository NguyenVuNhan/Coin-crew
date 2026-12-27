import { useRef, useState } from 'react';
import { useParams } from 'react-router';
import { vnDate, type ContractLoanView, type LoanHistoryView } from '@cc/core';
import { useT } from '../copy';
import { useLoan, useLoanHistory, useLoanReadiness, type LoanReadinessResponse } from '@cc/web-data-access/contractLoans';
import { useDeposits } from '../data/termDeposits';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Screen } from '@cc/web-shared/components/Screen';
import { BankFigureSheet } from '../components/BankFigureSheet';
import { LoanDisbursementSheet } from '../components/LoanDisbursementSheet';
import { LoanHistoryCard } from '../components/LoanHistoryCard';
import { LoanRefreshContext } from '../components/ManualLoanFields';
import { LoanMigrationReview } from '../components/LoanMigrationReview';
import { LoanDues, LoanReadinessCards, loanEntryHref, unpaidDue } from '../components/LoanReadinessCards';
import { LoanSettlementSheet, OtherLoanPaymentSheet } from '../components/ManualLoanSheets';

export function LoanScreen() {
  const t = useT();
  const { id } = useParams();
  const loan = useLoan(id);
  const readiness = useLoanReadiness(id);
  const history = useLoanHistory(id);
  const deposits = useDeposits(undefined, { status: 'all', enabled: Boolean(id) });
  const error = loan.error ?? readiness.error ?? history.error;
  const refresh = () => { void loan.refetch(); void readiness.refetch(); void history.refetch(); void deposits.refetch(); };
  if (error && (!loan.data || !readiness.data || !history.data)) {
    return <Screen title={loan.data?.loan.name ?? t('loans.sectionTitle')} back="/recurring">
      <InlineError error={error} onRetry={refresh} />
    </Screen>;
  }
  if (!loan.data || !readiness.data || !history.data) {
    return <Screen title={t('loans.sectionTitle')} back="/recurring"><SkeletonList rows={5} /></Screen>;
  }
  const refreshing = loan.isFetching || history.isFetching || readiness.isFetching || Boolean(error);
  const linked = readiness.data.reservationId === null
    || (deposits.data?.deposits.some((deposit) => deposit.loanId === loan.data.loan.id) ?? false);
  return <LoanRefreshContext.Provider value={error ? { error, refresh } : null}>
    <LoanDetail key={id} loan={loan.data.loan} overview={readiness.data} history={history.data} refreshing={refreshing} linked={linked} />
  </LoanRefreshContext.Provider>;
}

type Action = 'more' | 'draw' | 'correction' | 'other' | 'settle';

function LoanDetail({ loan, overview, history, refreshing, linked }: {
  loan: ContractLoanView; overview: LoanReadinessResponse; history: LoanHistoryView; refreshing: boolean; linked: boolean;
}) {
  const t = useT();
  const [action, setAction] = useState<Action>();
  const moreTrigger = useRef<HTMLElement | null>(null);
  const today = vnDate(new Date());
  const archived = Boolean(loan.archivedAt);
  const editHref = `/loans/${encodeURIComponent(loan.id)}/edit`;
  const close = () => setAction(undefined);
  const futureDues = overview.obligations.some((due) => due.date > today && unpaidDue(due));
  const paidInterest = new Map<string, number>();
  for (const payment of history.payments) {
    if (payment.obligationId && payment.date <= today) {
      paidInterest.set(payment.obligationId, (paidInterest.get(payment.obligationId) ?? 0) + payment.interest);
    }
  }
  const currentInterest = overview.obligations.some((due) => due.date <= today && due.interest > (paidInterest.get(due.id) ?? 0));
  const zeroPrincipal = overview.outstandingPrincipal === 0;
  const needsReview = overview.needsReview || history.needsReview;

  return (
    <Screen title={loan.name} titleLines={2} back="/recurring" right={!archived && (
      <Button variant="ghost" onClick={(event) => { moreTrigger.current = event.currentTarget; setAction('more'); }}>
        {t('loanManual.more')}
      </Button>
    )}>
      <div className="grid min-w-0 gap-4">
        {!archived && (needsReview || overview.futurePrincipalExceedsOutstanding) && (
          <div className="space-y-2 rounded-xl bg-warning-soft p-3.5 text-sm text-warning-foreground">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{t('loanManual.reviewNeeded')}</span>
              <Button variant="secondary" href={editHref}>{t('loanManual.edit')}</Button>
            </div>
            {needsReview && <LoanMigrationReview history={history} />}
            {overview.futurePrincipalExceedsOutstanding && <p className="m-0">{t('loanManual.inconsistent')}</p>}
          </div>
        )}
        <LoanReadinessCards overview={overview} today={today} archived={archived} linked={linked} />
        <LoanDues loanId={loan.id} overview={overview} today={today} archived={archived} editHref={editHref} />
        <LoanHistoryCard loanId={loan.id} history={history} archived={archived} refreshing={refreshing} />
        {!archived && zeroPrincipal && (
          currentInterest
            ? <p className="rounded-xl bg-warning-soft p-3 text-sm text-warning-foreground">{t('loanManual.settleInterest')}</p>
            : <Button variant="secondary" block onClick={() => setAction('settle')}>{t('loanManual.settlement')}</Button>
        )}
      </div>

      {action === 'more' && !archived && (
        <Sheet open onClose={close} title={t('loanManual.more')}>
          <div className="grid gap-2">
            <Button variant="secondary" block href={editHref} onClick={close}>{t('loanManual.edit')}</Button>
            <Button variant="secondary" block href={loanEntryHref(loan.id, 'principal')} onClick={close}>{t('loanManual.extraPrincipal')}</Button>
            <Button variant="secondary" block onClick={() => setAction('draw')}>{t('loanManual.draw')}</Button>
            <Button variant="secondary" block onClick={() => setAction('correction')}>{t('loanManual.correction')}</Button>
            <Button variant="secondary" block href={loanEntryHref(loan.id, 'fee')} onClick={close}>{t('loanManual.fee')}</Button>
            <Button variant="secondary" block onClick={() => setAction('other')}>{t('loanManual.other')}</Button>
          </div>
        </Sheet>
      )}
      {!archived && action === 'draw' && <LoanDisbursementSheet loanId={loan.id} onClose={close} history={history} finalFocusRef={moreTrigger} refreshing={refreshing} />}
      {!archived && action === 'correction' && <BankFigureSheet loanId={loan.id} onClose={close} history={history} finalFocusRef={moreTrigger} refreshing={refreshing} />}
      {!archived && action === 'other' && <OtherLoanPaymentSheet loanId={loan.id} onClose={close} history={history} dues={overview.obligations} finalFocusRef={moreTrigger} refreshing={refreshing} />}
      {!archived && action === 'settle' && (
        <LoanSettlementSheet loanId={loan.id} onClose={close} revision={history.revision} reserved={overview.totalReserved}
          surplusSnapshotVersion={overview.surplusSnapshotVersion} futureDues={futureDues}
          eligible={zeroPrincipal && !currentInterest} refreshing={refreshing} />
      )}
    </Screen>
  );
}
