import { createContext, useContext, useId, useState } from 'react';
import { parseVnd, vnDate, type LoanHistoryView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { evaluateAmountExpression } from '@cc/web-shared/components/AmountField';
import { formatLoanDayMonthSmart } from './LoansSection';

export function parseLoanAmount(text: string): number | null {
  return /^0+$/.test(text.trim()) ? 0 : (parseVnd(text) ?? evaluateAmountExpression(text, 'VND'));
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
  const id = useId();
  const failedRefresh = useContext(LoanRefreshContext);
  return (
    <>
      {failedRefresh && <InlineError error={failedRefresh.error} onRetry={failedRefresh.refresh} />}
      {review.required && <Label htmlFor={id} className="flex min-h-11 items-center gap-2 rounded-lg bg-warning-soft p-3 text-sm font-normal text-warning-foreground">
        <Checkbox id={id} checked={review.confirmed} disabled={disabled} onCheckedChange={(checked) => review.confirm(checked === true)} />
        {t('loanManual.reconfirmRefreshed')}
      </Label>}
    </>
  );
}

export function LoanActionDate({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT();
  return (
    <Label className="grid min-w-0 gap-1 text-sm font-semibold">
      {t('loanManual.date')}
      <Input type="date" value={value} max={vnDate(new Date())} onChange={(event) => onChange(event.target.value)} required />
    </Label>
  );
}

export function BaselineField({ date, value, onChange }: { date: string; value: string; onChange: (value: string) => void }) {
  const t = useT();
  return (
    <Label className="grid gap-1 rounded-lg bg-warning-soft p-3 text-sm font-semibold text-warning-foreground">
      {t('loanManual.baseline', { date: formatLoanDayMonthSmart(date, '') })}
      <Input inputMode="numeric" pattern="[0-9]*" value={value} onChange={(event) => onChange(event.target.value)} required />
    </Label>
  );
}
