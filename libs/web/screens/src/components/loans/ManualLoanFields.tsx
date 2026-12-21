import { vnDate, type LoanHistoryView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Input } from '@cc/web-ui/components/ui/input';
import { evaluateAmountExpression } from '../AmountField';
import { formatLoanDayMonthSmart } from './LoansSection';

export function parseLoanAmount(text: string): number | null {
  return /^0+$/.test(text.trim()) ? 0 : evaluateAmountExpression(text, 'VND');
}

export function loanBaseline(history: LoanHistoryView) {
  return history.anchors.find((anchor) => anchor.kind !== 'correction' && !anchor.reversedAt);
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
