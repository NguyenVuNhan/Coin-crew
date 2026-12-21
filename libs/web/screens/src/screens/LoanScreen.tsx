import { useRef, useState } from 'react';
import { useParams } from 'react-router';
import { vnDate, type ContractLoanView, type LoanHistoryView, type LoanOverview } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useLoan, useLoanHistory, useLoanReadiness } from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Screen } from '../components/Screen';
import { BankFigureSheet } from '../components/loans/BankFigureSheet';
import { LoanDisbursementSheet } from '../components/loans/LoanDisbursementSheet';
import { LoanHistoryCard } from '../components/loans/LoanHistoryCard';
import { LoanDues, LoanReadinessCards, loanEntryHref, unpaidDue } from '../components/loans/LoanReadinessCards';
import { EditLoanScheduleSheet, LoanSettlementSheet, OtherLoanPaymentSheet } from '../components/loans/ManualLoanSheets';

export function LoanScreen() {
  const t = useT();
  const { id } = useParams();
  const loan = useLoan(id);
  const readiness = useLoanReadiness(id);
  const history = useLoanHistory(id);
  const error = loan.error ?? readiness.error ?? history.error;
  if (error) {
    return <Screen title={loan.data?.loan.name ?? t('loans.sectionTitle')} back="/recurring">
      <InlineError error={error} onRetry={() => { void loan.refetch(); void readiness.refetch(); void history.refetch(); }} />
    </Screen>;
  }
  if (!loan.data || !readiness.data || !history.data) {
    return <Screen title={t('loans.sectionTitle')} back="/recurring"><SkeletonList rows={5} /></Screen>;
  }
  return <LoanDetail key={id} loan={loan.data.loan} overview={readiness.data} history={history.data} />;
}

type Action = 'more' | 'schedule' | 'draw' | 'correction' | 'other' | 'settle';

function LoanDetail({ loan, overview, history }: { loan: ContractLoanView; overview: LoanOverview; history: LoanHistoryView }) {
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

  return (
    <Screen title={loan.name} titleLines={2} back="/recurring" right={!archived && (
      <Button variant="ghost" onClick={(event) => { moreTrigger.current = event.currentTarget; setAction('more'); }}>
        {t('loanManual.more')}
      </Button>
    )}>
      <div className="grid min-w-0 gap-4">
        {!archived && (overview.needsReview || overview.futurePrincipalExceedsOutstanding) && (
          <div className="space-y-2 rounded-xl bg-warning-soft p-3 text-sm text-warning-foreground">
            {overview.needsReview && <p>{t('loanManual.review')}</p>}
            {overview.futurePrincipalExceedsOutstanding && <p>{t('loanManual.inconsistent')}</p>}
            {overview.needsReview && <Button variant="ghost" href={editHref}>{t('loanManual.edit')}</Button>}
          </div>
        )}
        <LoanReadinessCards overview={overview} today={today} archived={archived} />
        <LoanDues loanId={loan.id} overview={overview} today={today} archived={archived} edit={() => setAction('schedule')} />
        <LoanHistoryCard loanId={loan.id} history={history} archived={archived} />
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
      {!archived && action === 'schedule' && <EditLoanScheduleSheet loanId={loan.id} onClose={close} />}
      {!archived && action === 'draw' && <LoanDisbursementSheet loanId={loan.id} onClose={close} history={history} finalFocusRef={moreTrigger} />}
      {!archived && action === 'correction' && <BankFigureSheet loanId={loan.id} onClose={close} history={history} finalFocusRef={moreTrigger} />}
      {!archived && action === 'other' && <OtherLoanPaymentSheet loanId={loan.id} onClose={close} history={history} dues={overview.obligations} finalFocusRef={moreTrigger} />}
      {!archived && action === 'settle' && (
        <LoanSettlementSheet loanId={loan.id} onClose={close} revision={history.revision} reserved={overview.totalReserved} futureDues={futureDues} />
      )}
    </Screen>
  );
}
