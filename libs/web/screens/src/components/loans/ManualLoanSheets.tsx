import { useId, useState, type FormEvent, type RefObject } from 'react';
import { vnDate, type LoanHistoryView, type LoanObligationView, type ObligationInput } from '@cc/core';
import { useT } from '@cc/web-i18n';
import {
  useLoanHistory, useLoanObligations, useRecordManualLoanPayment, useSaveLoanObligations,
  useSettleManualLoan,
} from '@cc/web-data-access/contractLoans';
import { Amount } from '@cc/web-ui/components/Amount';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { AmountField } from '../AmountField';
import { formatLoanDayMonthSmart } from './LoansSection';
import { BaselineField, LoanActionDate, loanBaseline, parseLoanAmount } from './ManualLoanFields';
import { ScheduleEditor, validSchedule } from './ScheduleEditor';

interface SheetProps {
  loanId: string;
  onClose: () => void;
}

export function EditLoanScheduleSheet({ loanId, onClose }: SheetProps) {
  const t = useT();
  const schedule = useLoanObligations(loanId);
  if (schedule.data) {
    return <EditLoadedSchedule loanId={loanId} onClose={onClose} initial={schedule.data} />;
  }
  return (
    <Sheet open onClose={onClose} title={t('loanManual.editSchedule')}>
      {schedule.error ? <InlineError error={schedule.error} onRetry={schedule.refetch} /> : <SkeletonList rows={3} />}
    </Sheet>
  );
}

function EditLoadedSchedule({ loanId, onClose, initial }: SheetProps & {
  initial: { revision: number; rows: LoanObligationView[] };
}) {
  const t = useT();
  const save = useSaveLoanObligations(loanId);
  const [snapshot] = useState(initial);
  const [rows, setRows] = useState<ObligationInput[]>(() => initial.rows.map(({ type, date, principal, interest }) => ({ type, date, principal, interest })));
  const valid = validSchedule(rows, snapshot.rows);

  return (
    <Sheet open onClose={onClose} title={t('loanManual.editSchedule')}
      footer={<Button block loading={save.isPending} disabled={!valid || save.isPending}
        onClick={() => save.mutate({ rows, revision: snapshot.revision }, { onSuccess: onClose })}>{t('personalEntry.save')}</Button>}>
      <ScheduleEditor rows={rows} onChange={setRows} savedRows={snapshot.rows} />
      {save.error && <InlineError error={save.error} />}
    </Sheet>
  );
}

export function OtherLoanPaymentSheet({ loanId, onClose, history, dues, finalFocusRef }: SheetProps & {
  history: LoanHistoryView;
  dues: readonly LoanObligationView[];
  finalFocusRef: RefObject<HTMLElement | null>;
}) {
  const t = useT();
  const form = useId();
  const save = useRecordManualLoanPayment(loanId);
  const [today] = useState(() => vnDate(new Date()));
  const [revision] = useState(history.revision);
  const [date, setDate] = useState(today);
  const [dueId, setDue] = useState('');
  const [principalText, setPrincipal] = useState('');
  const [interestText, setInterest] = useState('');
  const [feeText, setFee] = useState('');
  const [baselineText, setBaseline] = useState('');
  const historical = useLoanHistory(date && date !== today ? loanId : null, { asOf: date });
  const balance = (date === today ? history : historical.data)?.principal;
  const outstandingDues = dues.filter((due) => due.principal > due.paidPrincipal || due.interest > due.paidInterest);
  const due = outstandingDues.find((row) => row.id === dueId);
  const principal = parseLoanAmount(principalText || '0');
  const interest = parseLoanAmount(interestText || '0');
  const fee = parseLoanAmount(feeText || '0');
  const baseline = loanBaseline(history);
  const reconfirm = baseline && date <= baseline.date && Boolean(principal);
  const baselinePrincipal = reconfirm ? parseLoanAmount(baselineText) : null;
  const total = (principal ?? 0) + (interest ?? 0) + (fee ?? 0);
  const availablePrincipal = balance ?? 0;
  const valid = date && date <= today && total > 0 && Number.isSafeInteger(total) &&
    principal !== null && principal <= availablePrincipal && interest !== null && fee !== null &&
    (!dueId || (due && principal <= due.principal - due.paidPrincipal && interest <= due.interest - due.paidInterest && principal + interest > 0)) &&
    (!reconfirm || baselinePrincipal !== null);

  function selectDue(id: string) {
    const next = outstandingDues.find((row) => row.id === id);
    setDue(id);
    setPrincipal(next?.type === 'annual' ? String(next.principal - next.paidPrincipal) : '');
    setInterest(next ? String(next.interest - next.paidInterest) : '');
    if (next?.type === 'monthly') setFee('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || principal === null || interest === null || fee === null || save.isPending) return;
    save.mutate({ date, revision, source: 'other', obligationId: due?.id ?? null, principal: due ? principal : 0,
      extraPrincipal: due ? 0 : principal, interest, fee,
      ...(baselinePrincipal === null ? {} : { baselinePrincipal }) }, { onSuccess: onClose });
  }

  return (
    <Sheet open onClose={onClose} title={t('loanManual.other')} finalFocusRef={finalFocusRef}
      footer={<Button type="submit" form={form} block loading={save.isPending} disabled={!valid || save.isPending}>{t('loanManual.savePayment')}</Button>}>
      <form id={form} onSubmit={submit} className="grid gap-4">
        <LoanActionDate value={date} onChange={setDate} />
        <label className="grid min-w-0 gap-1 text-sm font-semibold">
          {t('loanManual.selectDue')}
          <NativeSelect className="w-full min-h-11" value={dueId} onChange={(event) => selectDue(event.target.value)}>
            <NativeSelectOption value="">{t('loanManual.noDue')}</NativeSelectOption>
            {outstandingDues.map((row) => <NativeSelectOption key={row.id} value={row.id}>
              {t(row.type === 'monthly' ? 'loanManual.monthly' : 'loanManual.annual')} · {formatLoanDayMonthSmart(row.date, '')}
            </NativeSelectOption>)}
          </NativeSelect>
        </label>
        {due?.type !== 'monthly' && <AmountField stacked currency="VND"
          label={t(due ? 'loanManual.principal' : 'loanManual.extraPrincipal')}
          value={principalText} onChange={setPrincipal} parseValue={parseLoanAmount} />}
        <AmountField stacked currency="VND" label={t('loanManual.interest')} value={interestText} onChange={setInterest} parseValue={parseLoanAmount} />
        {due?.type !== 'monthly' && <AmountField stacked currency="VND" label={t('loanManual.fee')} value={feeText} onChange={setFee} parseValue={parseLoanAmount} />}
        {reconfirm && <BaselineField date={baseline.date} value={baselineText} onChange={setBaseline} />}
        {Boolean(total && !valid) && <p role="alert" className="text-sm text-danger">{t('loanManual.checkPayment')}</p>}
        {(save.error || historical.error) && <InlineError error={save.error ?? historical.error} />}
      </form>
    </Sheet>
  );
}

export function LoanSettlementSheet({ loanId, onClose, revision, reserved, futureDues }: SheetProps & {
  revision: number;
  reserved: number;
  futureDues: boolean;
}) {
  const t = useT();
  const save = useSettleManualLoan(loanId);
  const [snapshotRevision] = useState(revision);
  const [surplus, setSurplus] = useState<'keep' | 'release'>();
  const [cancel, setCancel] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  return (
    <Sheet open onClose={onClose} title={t('loanManual.settlement')} footer={
      <Button block loading={save.isPending} disabled={!surplus || !confirmed || (futureDues && !cancel) || save.isPending}
        onClick={() => {
          if (surplus && confirmed && (!futureDues || cancel)) {
            save.mutate({ revision: snapshotRevision, surplus, cancelFutureDues: cancel, confirmSettlement: true }, { onSuccess: onClose });
          }
        }}>
        {t('loanManual.confirmSettlement')}
      </Button>
    }>
      <fieldset className="space-y-2 text-sm">
        <legend className="font-semibold">{t('loanManual.surplus')}</legend>
        <Amount value={reserved} size="md" tone="neutral" />
        <label className="flex min-h-11 items-center gap-2">
          <input name="loan-surplus" type="radio" checked={surplus === 'keep'} onChange={() => setSurplus('keep')} />
          {t('loanManual.keepSurplus')}
        </label>
        <label className="flex min-h-11 items-center gap-2">
          <input name="loan-surplus" type="radio" checked={surplus === 'release'} onChange={() => setSurplus('release')} />
          {t('loanManual.releaseSurplus')}
        </label>
      </fieldset>
      {futureDues && <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={cancel} onChange={(event) => setCancel(event.target.checked)} />
        {t('loanManual.cancelFuture')}
      </label>}
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        {t('loanManual.confirmSettled')}
      </label>
      {save.error && <InlineError error={save.error} />}
    </Sheet>
  );
}
