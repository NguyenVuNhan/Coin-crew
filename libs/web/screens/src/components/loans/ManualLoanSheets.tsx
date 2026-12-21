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
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { AmountField } from '../AmountField';
import { formatLoanDayMonthSmart } from './LoansSection';
import { BaselineField, LoanActionDate, LoanReconfirmation, loanBaseline, parseLoanAmount, useLoanReconfirmation } from './ManualLoanFields';
import { dueKey, ScheduleEditor, validSchedule } from './ScheduleEditor';

interface SheetProps {
  loanId: string;
  onClose: () => void;
}

export function EditLoanScheduleSheet({ loanId, onClose }: SheetProps) {
  const t = useT();
  const schedule = useLoanObligations(loanId);
  if (schedule.data) {
    return <EditLoadedSchedule loanId={loanId} onClose={onClose} current={schedule.data}
      refreshing={schedule.isFetching} refreshError={schedule.error} refresh={schedule.refetch} />;
  }
  return (
    <Sheet open onClose={onClose} title={t('loanManual.editSchedule')}>
      {schedule.error ? <InlineError error={schedule.error} onRetry={schedule.refetch} /> : <SkeletonList rows={3} />}
    </Sheet>
  );
}

type Schedule = { revision: number; rows: LoanObligationView[] };

function rebaseSchedule(draft: ObligationInput[], base: Schedule, current: Schedule) {
  if (base.revision === current.revision) return draft;
  const original = new Map(base.rows.map((row) => [dueKey(row), row]));
  const changed = new Set(draft.map(dueKey));
  const merged = new Map<string, ObligationInput>(current.rows.map((row) => [dueKey(row), row]));
  for (const key of original.keys()) {
    if (!changed.has(key)) merged.delete(key);
  }
  const seen = new Set<string>();
  const duplicates: ObligationInput[] = [];
  for (const row of draft) {
    const key = dueKey(row);
    const old = original.get(key);
    const latest = merged.get(key);
    if (seen.has(key)) duplicates.push(row);
    else if (!old || row.principal !== old.principal || row.interest !== old.interest) {
      merged.set(key, {
        ...row,
        principal: old && latest && row.principal === old.principal ? latest.principal : row.principal,
        interest: old && latest && row.interest === old.interest ? latest.interest : row.interest,
      });
    }
    seen.add(key);
  }
  return [...merged.values(), ...duplicates].sort((a, b) => dueKey(a).localeCompare(dueKey(b)));
}

function EditLoadedSchedule({ loanId, onClose, current, refreshing, refreshError, refresh }: SheetProps & {
  current: Schedule;
  refreshing: boolean;
  refreshError: Error | null;
  refresh: () => unknown;
}) {
  const t = useT();
  const save = useSaveLoanObligations(loanId);
  const [draft, setDraft] = useState<{ base: Schedule; rows: ObligationInput[] }>(() => ({ base: current, rows: current.rows }));
  const [previewPending, setPreviewPending] = useState(false);
  const review = useLoanReconfirmation(current.revision, save.error);
  const rows = rebaseSchedule(draft.rows, draft.base, current);
  const valid = !previewPending && !refreshing && !refreshError && (!review.required || review.confirmed) && validSchedule(rows, current.rows);

  return (
    <Sheet open onClose={onClose} title={t('loanManual.editSchedule')}
      footer={<Button block loading={save.isPending} disabled={!valid || save.isPending}
        onClick={() => {
          if (!valid) return;
          save.mutate({ rows: rows.map(({ type, date, principal, interest }) => ({ type, date, principal, interest })),
            revision: current.revision }, { onSuccess: onClose });
        }}>{t('personalEntry.save')}</Button>}>
      <ScheduleEditor rows={rows} onChange={(next) => setDraft({ base: current, rows: next })}
        savedRows={current.rows} onPreviewChange={setPreviewPending} />
      {save.error && <InlineError error={save.error} />}
      {refreshError && <InlineError error={refreshError} onRetry={refresh} />}
      <LoanReconfirmation review={review} disabled={Boolean(refreshError || refreshing || save.isPending)} />
    </Sheet>
  );
}

export function OtherLoanPaymentSheet({ loanId, onClose, history, dues, finalFocusRef, refreshing }: SheetProps & {
  history: LoanHistoryView;
  dues: readonly LoanObligationView[];
  finalFocusRef: RefObject<HTMLElement | null>;
  refreshing: boolean;
}) {
  const t = useT();
  const form = useId();
  const save = useRecordManualLoanPayment(loanId);
  const [today] = useState(() => vnDate(new Date()));
  const revision = history.revision;
  const review = useLoanReconfirmation(revision, save.error);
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
  const valid = !refreshing && (!review.required || review.confirmed) && !historical.error && !historical.isFetching &&
    date && date <= today && total > 0 && Number.isSafeInteger(total) &&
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
        <Label className="grid min-w-0 gap-1 text-sm font-semibold">
          {t('loanManual.selectDue')}
          <NativeSelect className="w-full min-h-11" value={dueId} onChange={(event) => selectDue(event.target.value)}>
            <NativeSelectOption value="">{t('loanManual.noDue')}</NativeSelectOption>
            {outstandingDues.map((row) => <NativeSelectOption key={row.id} value={row.id}>
              {t(row.type === 'monthly' ? 'loanManual.monthly' : 'loanManual.annual')} · {formatLoanDayMonthSmart(row.date, '')}
            </NativeSelectOption>)}
          </NativeSelect>
        </Label>
        {due?.type !== 'monthly' && <AmountField stacked currency="VND"
          label={t(due ? 'loanManual.principal' : 'loanManual.extraPrincipal')}
          value={principalText} onChange={setPrincipal} parseValue={parseLoanAmount} />}
        <AmountField stacked currency="VND" label={t('loanManual.interest')} value={interestText} onChange={setInterest} parseValue={parseLoanAmount} />
        {due?.type !== 'monthly' && <AmountField stacked currency="VND" label={t('loanManual.fee')} value={feeText} onChange={setFee} parseValue={parseLoanAmount} />}
        {reconfirm && <BaselineField date={baseline.date} value={baselineText} onChange={setBaseline} />}
        {Boolean(total && !valid) && <p role="alert" className="text-sm text-danger">{t('loanManual.checkPayment')}</p>}
        {save.error && <InlineError error={save.error} />}
        {historical.error && <InlineError error={historical.error} onRetry={historical.refetch} />}
        <LoanReconfirmation review={review} disabled={refreshing || historical.isFetching || save.isPending} />
      </form>
    </Sheet>
  );
}

export function LoanSettlementSheet({ loanId, onClose, revision, reserved, futureDues, surplusSnapshotVersion, eligible, refreshing }: SheetProps & {
  revision: number;
  reserved: number;
  futureDues: boolean;
  surplusSnapshotVersion: number;
  eligible: boolean;
  refreshing: boolean;
}) {
  const t = useT();
  const baseId = useId();
  const save = useSettleManualLoan(loanId);
  const snapshot = `${revision}:${reserved}:${surplusSnapshotVersion}`;
  const review = useLoanReconfirmation(snapshot, save.error);
  const [surplus, setSurplus] = useState<'keep' | 'release'>();
  const [cancel, setCancel] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const valid = eligible && !refreshing && Number.isSafeInteger(surplusSnapshotVersion) &&
    Boolean(surplus && confirmed && (!futureDues || cancel) && (!review.required || review.confirmed));

  return (
    <Sheet open onClose={onClose} title={t('loanManual.settlement')} footer={
      <Button block loading={save.isPending} disabled={!valid || save.isPending}
        onClick={() => {
          if (valid && surplus) {
            const input = { revision, surplus, cancelFutureDues: cancel, confirmSettlement: true as const,
              expectedSurplus: reserved, surplusSnapshotVersion };
            save.mutate(input, { onSuccess: onClose });
          }
        }}>
        {t('loanManual.confirmSettlement')}
      </Button>
    }>
      <fieldset className="space-y-2 text-sm" role="radiogroup">
        <legend className="font-semibold">{t('loanManual.surplus')}</legend>
        <Amount value={reserved} size="md" tone="neutral" />
        <Label htmlFor={`${baseId}-keep`} className="flex min-h-11 items-center gap-2 font-normal cursor-pointer">
          <button
            id={`${baseId}-keep`}
            type="button"
            role="radio"
            aria-checked={surplus === 'keep'}
            onClick={() => setSurplus('keep')}
            className="flex size-5 shrink-0 items-center justify-center rounded-full border border-input bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {surplus === 'keep' && <span className="size-2.5 rounded-full bg-primary" />}
          </button>
          {t('loanManual.keepSurplus')}
        </Label>
        <Label htmlFor={`${baseId}-release`} className="flex min-h-11 items-center gap-2 font-normal cursor-pointer">
          <button
            id={`${baseId}-release`}
            type="button"
            role="radio"
            aria-checked={surplus === 'release'}
            onClick={() => setSurplus('release')}
            className="flex size-5 shrink-0 items-center justify-center rounded-full border border-input bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {surplus === 'release' && <span className="size-2.5 rounded-full bg-primary" />}
          </button>
          {t('loanManual.releaseSurplus')}
        </Label>
      </fieldset>
      {futureDues && <Label htmlFor={`${baseId}-cancel`} className="flex min-h-11 items-center gap-2 text-sm font-normal">
        <Checkbox id={`${baseId}-cancel`} checked={cancel} onCheckedChange={(checked) => setCancel(checked === true)} />
        {t('loanManual.cancelFuture')}
      </Label>}
      <Label htmlFor={`${baseId}-confirm`} className="flex min-h-11 items-center gap-2 text-sm font-normal">
        <Checkbox id={`${baseId}-confirm`} checked={confirmed} onCheckedChange={(checked) => setConfirmed(checked === true)} />
        {t('loanManual.confirmSettled')}
      </Label>
      {save.error && <InlineError error={save.error} />}
      {!eligible && <p className="text-sm text-danger">{t('loanManual.settlementUnavailable')}</p>}
      <LoanReconfirmation review={review} disabled={save.isPending || refreshing || !eligible} />
    </Sheet>
  );
}
