import type { LoanHistoryView, LoanMigrationReviewReason } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';

const reviewLabels = {
  'confirm-schedule': 'loanManual.reviewSchedule',
  'confirm-monthly-target': 'loanManual.reviewTarget',
  'confirm-reservations': 'loanManual.reviewReservations',
  'bank-figure-conflict': 'loanManual.reviewBankFigure',
  'missing-legacy-estimate': 'loanManual.reviewLegacyEstimate',
  'allocation-plan-links': 'loanManual.reviewPlanLinks',
} as const satisfies Record<LoanMigrationReviewReason, Parameters<ReturnType<typeof useT>>[0]>;

export function LoanMigrationReview({ history }: { history: LoanHistoryView }) {
  const t = useT();
  const plans = history.affectedPlanIds?.length ?? 0;
  return (
    <>
      {history.reviewReasons?.length ? (
        <ul className="list-disc space-y-1 ps-5">
          {history.reviewReasons.map((reason) => <li key={reason}>{t(reviewLabels[reason])}</li>)}
        </ul>
      ) : <p>{t('loanManual.review')}</p>}
      {plans > 0 && (
        <Button variant="ghost" href="/allocation/plans">{t('loanManual.reviewPlans', { count: plans })}</Button>
      )}
    </>
  );
}
