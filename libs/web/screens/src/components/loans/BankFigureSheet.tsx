import { useId, useState, type FormEvent, type RefObject } from 'react';
import { formatMoney, vnDate, type LoanHistoryView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useAddLoanBalanceCorrection, useLoanHistory } from '@cc/web-data-access/contractLoans';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Label } from '@cc/web-ui/components/ui/label';
import { AmountField } from '@cc/web-shared/components/AmountField';
import { BaselineField, LoanActionDate, LoanReconfirmation, loanBaseline, parseLoanAmount, useLoanReconfirmation } from './ManualLoanFields';

interface BankFigureSheetProps {
  onClose: () => void;
  loanId: string;
  history: LoanHistoryView;
  finalFocusRef: RefObject<HTMLElement | null>;
  refreshing: boolean;
}

export function BankFigureSheet({ onClose, loanId, history, finalFocusRef, refreshing }: BankFigureSheetProps) {
  const t = useT();
  const form = useId();
  const [today] = useState(() => vnDate(new Date()));
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [baselineText, setBaseline] = useState('');
  const add = useAddLoanBalanceCorrection(loanId);
  const revision = history.revision;
  const review = useLoanReconfirmation(revision, add.error);
  const dated = useLoanHistory(date && date !== today ? loanId : null, { asOf: date });
  const calculated = (date === today ? history : dated.data)?.principal;
  const baseline = loanBaseline(history);
  const reconfirm = baseline && date < baseline.date;
  const baselinePrincipal = reconfirm ? parseLoanAmount(baselineText) : null;
  const principalLeft = parseLoanAmount(amount);
  const valid = !refreshing && !dated.isFetching && !dated.error && (!review.required || review.confirmed) &&
    date && date <= today && calculated !== undefined && principalLeft !== null &&
    (!reconfirm || baselinePrincipal !== null) && confirmed;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || principalLeft === null || add.isPending) return;
    add.mutate({ date, revision, principalLeft, ...(baselinePrincipal === null ? {} : { baselinePrincipal }) }, { onSuccess: onClose });
  }

  return (
    <Sheet open onClose={onClose} title={t('loanManual.correction')} finalFocusRef={finalFocusRef}
      footer={<Button type="submit" form={form} block loading={add.isPending} disabled={!valid || add.isPending}>{t('loanManual.saveCorrection')}</Button>}>
      <form id={form} onSubmit={submit} className="grid gap-4">
        <LoanActionDate value={date} onChange={(value) => { setDate(value); setConfirmed(false); }} />
        <div className="rounded-xl bg-muted p-3 text-sm">
          <p>{t('loanManual.calculated')}</p>
          <strong className="tabular-nums">{calculated === undefined ? '—' : formatMoney(calculated, 'VND')}</strong>
        </div>
        <AmountField stacked required currency="VND" label={t('loanManual.bankPrincipal')} value={amount} parseValue={parseLoanAmount}
          onChange={(value) => { setAmount(value); setConfirmed(false); }} />
        {reconfirm && <BaselineField date={baseline.date} value={baselineText} onChange={(value) => { setBaseline(value); setConfirmed(false); }} />}
        <Label htmlFor={`${form}-confirm`} className="flex min-h-11 items-center gap-2 text-sm font-normal">
          <Checkbox id={`${form}-confirm`} checked={confirmed} onCheckedChange={(checked) => setConfirmed(checked === true)} />
          {t('loanManual.confirmBank')}
        </Label>
        {add.error && <InlineError error={add.error} />}
        {dated.error && <InlineError error={dated.error} onRetry={dated.refetch} />}
        <LoanReconfirmation review={review} disabled={refreshing || dated.isFetching || add.isPending} />
      </form>
    </Sheet>
  );
}
