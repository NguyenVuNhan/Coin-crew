import { useId, useState } from 'react';
import { addMonthsClamped, expandDues, formatMoney, vnDate, type LoanObligationView, type ObligationInput } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { formatVndGroups } from '../AmountField';
import { formatLoanDayMonthSmart } from './LoansSection';
import { parseLoanAmount } from './ManualLoanFields';

export function dueKey(row: ObligationInput) {
  return `${row.date}:${row.type}`;
}

export function validSchedule(rows: readonly ObligationInput[], payments: readonly LoanObligationView[] = []) {
  const byKey = new Map(rows.map((row) => [dueKey(row), row]));
  return byKey.size === rows.length && rows.every((row) =>
    Boolean(row.date) && Number.isSafeInteger(row.principal) && row.principal >= 0 &&
    Number.isSafeInteger(row.interest) && row.interest >= 0 &&
    Number.isSafeInteger(row.principal + row.interest) && row.principal + row.interest > 0 &&
    (row.type === 'annual' || row.principal === 0)
  ) && payments.every((paid) => {
    if (!paid.paidPrincipal && !paid.paidInterest) return true;
    const row = byKey.get(dueKey(paid));
    return Boolean(row && row.principal >= paid.paidPrincipal && row.interest >= paid.paidInterest);
  });
}

export interface ScheduleEditorProps {
  rows: readonly ObligationInput[];
  onChange: (rows: ObligationInput[]) => void;
  savedRows?: readonly LoanObligationView[];
  onPreviewChange: (pending: boolean) => void;
  startDate?: string;
}

function defaultFirstDue(startDate: string | undefined, type: ObligationInput['type']): string {
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    return addMonthsClamped(startDate, type === 'annual' ? 12 : 1);
  }
  return vnDate(new Date());
}

export function ScheduleEditor({ rows, onChange, savedRows = [], onPreviewChange, startDate }: ScheduleEditorProps) {
  const t = useT();
  const replaceId = useId();
  const [type, setType] = useState<ObligationInput['type']>('monthly');
  const [firstOverride, setFirstOverride] = useState<{ key: string; value: string }>();
  const [principal, setPrincipal] = useState('');
  const [interest, setInterest] = useState('');
  const [count, setCount] = useState('1');
  const [preview, setPreview] = useState<ObligationInput[]>([]);
  const [replace, setReplace] = useState(false);
  const [repeatError, setRepeatError] = useState(false);
  const autoKey = `${startDate ?? ''}:${type}`;
  const first = firstOverride?.key === autoKey ? firstOverride.value : defaultFirstDue(startDate, type);

  function clearPreview() {
    setPreview([]);
    setReplace(false);
    setRepeatError(false);
    onPreviewChange(false);
  }

  function updateRow(index: number, change: Partial<ObligationInput>) {
    onChange(rows.map((row, position) => position === index ? { ...row, ...change } : row));
  }

  function makePreview() {
    try {
      const occurrences = Number(count);
      if (!Number.isInteger(occurrences) || occurrences < 1 || occurrences > 120) throw new RangeError();
      const parsedPrincipal = type === 'annual' ? parseLoanAmount(principal || '0') : 0;
      const parsedInterest = parseLoanAmount(interest || '0');
      if (parsedPrincipal === null || parsedInterest === null) throw new RangeError();
      const lastDate = addMonthsClamped(first, (occurrences - 1) * (type === 'monthly' ? 1 : 12));
      setPreview(expandDues({ type, startDate: first, lastDate, principal: parsedPrincipal, interest: parsedInterest }));
      setReplace(false);
      setRepeatError(false);
      onPreviewChange(true);
    } catch {
      clearPreview();
      setRepeatError(true);
    }
  }

  const combined = new Map(rows.map((row) => [dueKey(row), row]));
  const uniqueDraft = combined.size === rows.length;
  const overlap = preview.filter((row) => combined.has(dueKey(row))).length;
  for (const row of preview) {
    const key = dueKey(row);
    if (replace || !combined.has(key)) combined.set(key, row);
  }
  const applied = [...combined.values()].sort((a, b) => dueKey(a).localeCompare(dueKey(b)));
  const canApply = uniqueDraft && validSchedule(applied, savedRows);

  return (
    <div className="space-y-4">
      <p className="m-0 text-xs text-muted-foreground">{t('loanManual.repeatHint')}</p>
      <div className="grid min-w-0 gap-3">
        <Label className="grid gap-1 text-sm font-semibold">
          {t('loanManual.dueType')}
          <NativeSelect className="w-full min-h-11" value={type} onChange={(event) => {
            setType(event.target.value === 'annual' ? 'annual' : 'monthly');
            clearPreview();
          }}>
            <NativeSelectOption value="monthly">{t('loanManual.monthly')}</NativeSelectOption>
            <NativeSelectOption value="annual">{t('loanManual.annual')}</NativeSelectOption>
          </NativeSelect>
        </Label>
        <Label className="grid min-w-0 gap-1 text-sm font-semibold">
          {t('loanManual.firstDue')}
          <Input type="date" value={first} onChange={(event) => { setFirstOverride({ key: autoKey, value: event.target.value }); clearPreview(); }} />
        </Label>
        <div className="grid grid-cols-2 gap-3">
          {type === 'annual' && (
            <Label className="grid min-w-0 gap-1 text-sm font-semibold">
              {t('loanManual.principal')}
              <Input
                inputMode="numeric"
                className="tabular-nums"
                placeholder="0"
                value={formatVndGroups(principal)}
                onChange={(event) => { setPrincipal(event.target.value.replace(/\./g, '')); clearPreview(); }}
              />
            </Label>
          )}
          <Label className="grid min-w-0 gap-1 text-sm font-semibold">
            {t('loanManual.interest')}
            <Input
              inputMode="numeric"
              className="tabular-nums"
              placeholder="0"
              value={formatVndGroups(interest)}
              onChange={(event) => { setInterest(event.target.value.replace(/\./g, '')); clearPreview(); }}
            />
          </Label>
          <Label className="grid min-w-0 gap-1 text-sm font-semibold">
            {t(type === 'annual' ? 'loanManual.yearsCount' : 'loanManual.monthsCount')}
            <Input
              inputMode="numeric"
              pattern="[0-9]*"
              className="tabular-nums"
              value={count}
              onChange={(event) => { setCount(event.target.value); clearPreview(); }}
            />
          </Label>
        </div>
        <Button type="button" variant="secondary" onClick={makePreview}>{t('loanManual.preview')}</Button>
        {repeatError && <p role="alert" className="text-sm text-danger">{t('loanManual.invalidRepeat')}</p>}
      </div>
      {preview.length > 0 && (
        <div className="space-y-2 rounded-xl bg-muted p-3">
          <ul aria-label={t('loanManual.previewList')} className="divide-y divide-border text-sm">
            {preview.map((row) => (
              <li key={dueKey(row)} className="flex flex-wrap justify-between gap-x-3 py-2 tabular-nums">
                <time dateTime={row.date}>{formatLoanDayMonthSmart(row.date, '')}</time>
                <span>
                  {row.type === 'annual' && <>{t('loanManual.principal')} {formatMoney(row.principal, 'VND')} · </>}
                  {t('loanManual.interest')} {formatMoney(row.interest, 'VND')}
                </span>
              </li>
            ))}
          </ul>
          {overlap > 0 && (
            <Label htmlFor={replaceId} className="flex min-h-11 items-center gap-2 text-sm font-normal">
              <Checkbox id={replaceId} checked={replace} onCheckedChange={(checked) => setReplace(checked === true)} />
              {t('loanManual.replaceMatching')}
            </Label>
          )}
          <Button type="button" block disabled={!canApply} onClick={() => { onChange(applied); clearPreview(); }}>
            {t('loanManual.apply')}
          </Button>
          {!canApply && <p role="alert" className="text-sm text-danger">{t('loanManual.invalidDue')}</p>}
          <Button type="button" block variant="ghost" onClick={clearPreview}>{t('loanManual.discardPreview')}</Button>
        </div>
      )}
      {rows.length > 0 && (
        <ul aria-label={t('loanManual.schedule')} className="divide-y divide-border">
          {rows.map((row, index) => {
            const paid = savedRows.find((saved) => dueKey(saved) === dueKey(row));
            const locked = Boolean(paid && (paid.paidPrincipal || paid.paidInterest));
            return (
              <li key={index} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{t(row.type === 'monthly' ? 'loanManual.monthly' : 'loanManual.annual')}</span>
                  {!locked && (
                    <Button type="button" variant="ghost" aria-label={t('loanManual.removeDue', { date: row.date })}
                      onClick={() => onChange(rows.filter((_, position) => position !== index))}>
                      {t('people.remove')}
                    </Button>
                  )}
                </div>
                <Label className="grid min-w-0 gap-1 text-sm font-normal">
                  {t('loanManual.date')}
                  <Input type="date" value={row.date} readOnly={locked}
                    onChange={(event) => updateRow(index, { date: event.target.value })} />
                </Label>
                <div className="grid grid-cols-2 gap-3">
                  {row.type === 'annual' && (
                    <Label className="grid min-w-0 gap-1 text-sm font-normal">
                      {t('loanManual.principal')}
                      <Input inputMode="numeric" className="tabular-nums" placeholder="0" value={row.principal ? formatVndGroups(String(row.principal)) : ''}
                        onChange={(event) => updateRow(index, { principal: parseLoanAmount(event.target.value.replace(/\./g, '') || '0') ?? 0 })} />
                    </Label>
                  )}
                  <Label className="grid min-w-0 gap-1 text-sm font-normal">
                    {t('loanManual.interest')}
                    <Input inputMode="numeric" className="tabular-nums" placeholder="0" value={row.interest ? formatVndGroups(String(row.interest)) : ''}
                      onChange={(event) => updateRow(index, { interest: parseLoanAmount(event.target.value.replace(/\./g, '') || '0') ?? 0 })} />
                  </Label>
                </div>
                {locked && <p className="text-xs text-muted-foreground">{t('loanManual.paidProtected')}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {!validSchedule(rows, savedRows) && <p role="alert" className="text-sm text-danger">{t('loanManual.invalidDue')}</p>}
    </div>
  );
}
