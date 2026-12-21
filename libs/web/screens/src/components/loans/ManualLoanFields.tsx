import { createContext, useContext, useState } from 'react';
import { vnDate, type LoanHistoryView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { evaluateAmountExpression } from '../AmountField';
import { formatLoanDayMonthSmart } from './LoansSection';

export function parseLoanAmount(text: string): number | null {
  return /^0+$/.test(text.trim()) ? 0 : evaluateAmountExpression(text, 'VND');
}

export function loanBaseline(history: LoanHistoryView) {
  return history.anchors.find((anchor) => anchor.kind !== 'correction' && !anchor.reversedAt);
}

export function useLoanReconfirmation(snapshot: string | number | undefined, error: { status: number } | null) {
  const [openedWith] = useState(snapshot);
  const [review, setReview] = useState<{ snapshot: typeof snapshot; conflict: typeof error }>();
  const conflict = error?.status === 409 ? error : null;
  const required = conflict !== null || snapshot !== openedWith;
  return {
    required,
    confirmed: Boolean(review && review.snapshot === snapshot && review.conflict === conflict),
    confirm: (checked: boolean) => setReview(checked ? { snapshot, conflict } : undefined),
  };
}

export const LoanRefreshContext = createContext<{ error: Error; refresh: () => void } | null>(null);

export function LoanReconfirmation({ review, disabled = false }: {
  review: ReturnType<typeof useLoanReconfirmation>;
  disabled?: boolean;
}) {
  const t = useT();
  const failedRefresh = useContext(LoanRefreshContext);
  return (
    <>
      {failedRefresh && <InlineError error={failedRefresh.error} onRetry={failedRefresh.refresh} />}
      {review.required && <label className="flex min-h-11 items-center gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning-foreground">
        <input type="checkbox" checked={review.confirmed} disabled={disabled} onChange={(event) => review.confirm(event.target.checked)} />
        {t('loanManual.reconfirmRefreshed')}
      </label>}
    </>
  );
}

export function LoanActionDate({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT();
  return (
    <label className="grid min-w-0 gap-1 text-sm font-semibold">
      {t('loanManual.date')}
      <Input type="date" value={value} max={vnDate(new Date())} onChange={(event) => onChange(event.target.value)} required />
    </label>
  );
}

export function BaselineField({ date, value, onChange }: { date: string; value: string; onChange: (value: string) => void }) {
  const t = useT();
  return (
    <label className="grid gap-1 rounded-lg bg-warning-soft p-3 text-sm font-semibold text-warning-foreground">
      {t('loanManual.baseline', { date: formatLoanDayMonthSmart(date, '') })}
      <Input inputMode="numeric" pattern="[0-9]*" value={value} onChange={(event) => onChange(event.target.value)} required />
    </label>
  );
}
