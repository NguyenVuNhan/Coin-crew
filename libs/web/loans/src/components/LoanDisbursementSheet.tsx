import { useId, useState, type FormEvent, type RefObject } from 'react';
import { formatMoney, vnDate, type LoanHistoryView } from '@cc/core';
import { useT } from '../copy';
import { useRecordManualLoanDraw } from '@cc/web-data-access/contractLoans';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { FormSelect, FormSelectOption } from '@cc/web-ui/components/FormSelect';
import { AmountField } from '@cc/web-shared/components/AmountField';
import { BaselineField, LoanActionDate, LoanReconfirmation, loanBaseline, parseLoanAmount, useLoanReconfirmation } from './ManualLoanFields';

interface LoanDisbursementSheetProps {
  onClose: () => void;
  loanId: string;
  history: LoanHistoryView;
  finalFocusRef: RefObject<HTMLElement | null>;
  refreshing: boolean;
}

export function LoanDisbursementSheet({ onClose, loanId, history, finalFocusRef, refreshing }: LoanDisbursementSheetProps) {
  const t = useT();
  const form = useId();
  const draw = useRecordManualLoanDraw(loanId);
  const wallets = useWalletDetails();
  const [today] = useState(() => vnDate(new Date()));
  const revision = history.revision;
  const review = useLoanReconfirmation(revision, draw.error);
  const [date, setDate] = useState(today);
  const [walletId, setWallet] = useState('');
  const [amountText, setAmount] = useState('');
  const [baselineText, setBaseline] = useState('');
  const [note, setNote] = useState('');
  const available = wallets.data?.wallets.filter((wallet) => !wallet.archived && wallet.currency === 'VND') ?? [];
  const wallet = available.find((candidate) => candidate.id === walletId);
  const amount = parseLoanAmount(amountText);
  const baseline = loanBaseline(history);
  const reconfirm = baseline && date <= baseline.date;
  const baselinePrincipal = reconfirm ? parseLoanAmount(baselineText) : null;
  const valid = !refreshing && (!review.required || review.confirmed) &&
    date && date <= today && wallet && amount !== null && amount > 0 &&
    (!reconfirm || baselinePrincipal !== null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || !wallet || amount === null || draw.isPending) return;
    draw.mutate({ revision, walletId: wallet.id, amount, date, note: note.trim() || null,
      ...(baselinePrincipal === null ? {} : { baselinePrincipal }) }, { onSuccess: onClose });
  }

  return (
    <Sheet open onClose={onClose} title={t('loanManual.draw')} finalFocusRef={finalFocusRef}
      footer={<Button type="submit" form={form} block loading={draw.isPending} disabled={!valid || draw.isPending}>{t('loanManual.saveDraw')}</Button>}>
      <form id={form} onSubmit={submit} className="grid gap-4">
        <p className="text-sm text-muted-foreground">{t('loanManual.reviewDraw')}</p>
        <AmountField stacked required currency="VND" label={t('loanManual.drawAmount')} value={amountText} onChange={setAmount} parseValue={parseLoanAmount} sanitizeValue={(raw) => raw} />
        <LoanActionDate value={date} onChange={setDate} />
        <div className="grid min-w-0 gap-1">
          <Label htmlFor={form + '-select'} className="text-sm font-semibold">{t('loanManual.receivingWallet')}</Label>
          <FormSelect id={form + '-select'} value={walletId} onValueChange={setWallet} required placeholder={t('loanManual.chooseWallet')}>
            <FormSelectOption value="">{t('loanManual.chooseWallet')}</FormSelectOption>
            {available.map((candidate) => <FormSelectOption key={candidate.id} value={candidate.id}>{candidate.name}</FormSelectOption>)}
          </FormSelect>
        </div>
        <Label className="grid gap-1 text-sm font-semibold">
          {t('loanManual.note')}
          <Input value={note} onChange={(event) => setNote(event.target.value)} />
        </Label>
        {reconfirm && <BaselineField date={baseline.date} value={baselineText} onChange={setBaseline} />}
        {amount !== null && wallet && !reconfirm && (
          <p className="text-sm text-muted-foreground">{t('loans.disbursePreview', {
            before: formatMoney(history.principal, 'VND'), after: formatMoney(history.principal + amount, 'VND'),
            wallet: wallet.name, amount: formatMoney(amount, 'VND'),
          })}</p>
        )}
        {(draw.error || wallets.error) && <InlineError error={draw.error ?? wallets.error} />}
        <LoanReconfirmation review={review} disabled={refreshing || draw.isPending} />
      </form>
    </Sheet>
  );
}
