import type { LoanHistoryView, LoanMigrationReviewReason } from '@cc/core';
import { useT } from '../copy';
import { Button } from '@cc/web-ui/components/Button';

const reviewLabels = {
  'confirm-schedule': 'loanManual.reviewSchedule',
  'confirm-monthly-target': 'loanManual.reviewTarget',
  'bank-figure-conflict': 'loanManual.reviewBankFigure',
  'missing-legacy-estimate': 'loanManual.reviewLegacyEstimate',
  'allocation-plan-links': 'loanManual.reviewPlanLinks',
} as const satisfies Record<Exclude<LoanMigrationReviewReason, 'confirm-reservations'>, Parameters<ReturnType<typeof useT>>[0]>;

export function LoanMigrationReview({ history }: { history: LoanHistoryView }) {
  const t = useT();
  const reasons = history.reviewReasons?.filter(reason => reason !== 'confirm-reservations');
  const plans = history.affectedPlanIds?.length ?? 0;
  return (
    <>
      {reasons?.length ? (
        <ul className="list-disc space-y-1 ps-5">
          {reasons.map((reason) => <li key={reason}>{t(reviewLabels[reason])}</li>)}
        </ul>
      ) : history.reviewReasons?.length ? null : <p>{t('loanManual.review')}</p>}
      {plans > 0 && (
        <Button variant="ghost" href="/allocation/plans">{t('loanManual.reviewPlans', { count: plans })}</Button>
      )}
    </>
  );
}
