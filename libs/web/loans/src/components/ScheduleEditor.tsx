import { useId, useState } from 'react';
import { addMonthsClamped, formatMoney, vnDate, type LoanObligationView, type ObligationInput } from '@cc/core';
import { expandDues } from '@cc/core-loans';
import { useT } from '../copy';
import { Button } from '@cc/web-ui/components/Button';
import { Checkbox } from '@cc/web-ui/components/ui/checkbox';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@cc/web-ui/components/ui/native-select';
import { cn } from '@cc/web-ui/lib/utils';
import { formatVndGroups } from '@cc/web-shared/components/AmountField';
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
  principalBalance?: number;
}

function defaultFirstDue(startDate: string | undefined, type: ObligationInput['type']): string {
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    return addMonthsClamped(startDate, type === 'annual' ? 12 : 1);
  }
  return vnDate(new Date());
}

function parseRatePercent(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed || !/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

export function generateRateDues({
  balance,
  firstDate,
  months,
  initialRate,
  fixedMonths,
  floatingRate,
  minAnnualPrincipal,
}: {
  balance: number;
  firstDate: string;
  months: number;
  initialRate: number;
  fixedMonths: number;
  floatingRate: number;
  minAnnualPrincipal: number;
}): ObligationInput[] {
  if (!Number.isSafeInteger(balance) || balance <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(firstDate)) {
    throw new RangeError();
  }
  if (!Number.isInteger(months) || months < 1 || months > 120) {
    throw new RangeError();
  }
  const generated: ObligationInput[] = [];
  let remaining = balance;
  for (let i = 0; i < months && remaining > 0; i++) {
    const monthNumber = i + 1;
    const rate = fixedMonths > 0 && monthNumber > fixedMonths ? floatingRate : initialRate;
    const interest = Math.round((remaining * rate) / 100 / 12);
    const isAnnual = minAnnualPrincipal > 0 && monthNumber % 12 === 0;
    const principal = isAnnual ? Math.min(minAnnualPrincipal, remaining) : 0;
    if (principal + interest <= 0) continue;
    generated.push({
      type: isAnnual ? 'annual' : 'monthly',
      date: addMonthsClamped(firstDate, i),
      principal,
      interest,
    });
    remaining -= principal;
  }
  if (generated.length === 0) throw new RangeError();
  return generated;
}

export function ScheduleEditor({
  rows, onChange, savedRows = [], onPreviewChange, startDate, principalBalance = 0,
}: ScheduleEditorProps) {
  const t = useT();
  const replaceId = useId();
  const [mode, setMode] = useState<'manual' | 'rate'>('manual');
  const [type, setType] = useState<ObligationInput['type']>('monthly');
  const [firstOverride, setFirstOverride] = useState<{ key: string; value: string }>();
  const [principal, setPrincipal] = useState('');
  const [interest, setInterest] = useState('');
  const [count, setCount] = useState('1');
  // Rate-helper state
  const [initialRate, setInitialRate] = useState('');
  const [fixedMonths, setFixedMonths] = useState('');
  const [floatingRate, setFloatingRate] = useState('');
  const [minAnnual, setMinAnnual] = useState('');
  const [rateMonths, setRateMonths] = useState('12');

  const [preview, setPreview] = useState<ObligationInput[]>([]);
  const [replace, setReplace] = useState(false);
  const [repeatError, setRepeatError] = useState(false);
  const effectiveType: ObligationInput['type'] = mode === 'rate' ? 'monthly' : type;
  const autoKey = `${startDate ?? ''}:${effectiveType}`;
  const first = firstOverride?.key === autoKey ? firstOverride.value : defaultFirstDue(startDate, effectiveType);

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
      if (mode === 'rate') {
        const rate = parseRatePercent(initialRate);
        const months = Number(rateMonths);
        const fixed = fixedMonths.trim() === '' ? 0 : Number(fixedMonths);
        const floating = fixed > 0 ? parseRatePercent(floatingRate) : rate;
        const minPrincipal = minAnnual.trim() === '' ? 0 : parseLoanAmount(minAnnual);
        if (
          rate === null || floating === null || minPrincipal === null ||
          !Number.isInteger(fixed) || fixed < 0 || fixed > 120
        ) {
          throw new RangeError();
        }
        setPreview(generateRateDues({
          balance: principalBalance,
          firstDate: first,
          months,
          initialRate: rate,
          fixedMonths: fixed,
          floatingRate: floating,
          minAnnualPrincipal: minPrincipal,
        }));
      } else {
        const occurrences = Number(count);
        if (!Number.isInteger(occurrences) || occurrences < 1 || occurrences > 120) throw new RangeError();
        const parsedPrincipal = type === 'annual' ? parseLoanAmount(principal || '0') : 0;
        const parsedInterest = parseLoanAmount(interest || '0');
        if (parsedPrincipal === null || parsedInterest === null) throw new RangeError();
        const lastDate = addMonthsClamped(first, (occurrences - 1) * (type === 'monthly' ? 1 : 12));
        setPreview(expandDues({ type, startDate: first, lastDate, principal: parsedPrincipal, interest: parsedInterest }));
      }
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
  const parsedFixedMonths = fixedMonths.trim() === '' ? 0 : Number(fixedMonths);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t('loanManual.schedule')}>
        <button
          type="button"
          aria-pressed={mode === 'manual'}
          onClick={() => { setMode('manual'); clearPreview(); }}
          className={cn(
            'min-h-9 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors border-0 cursor-pointer',
            mode === 'manual' ? 'bg-card text-foreground shadow-xs' : 'bg-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t('loanManual.modeManual')}
        </button>
        <button
          type="button"
          aria-pressed={mode === 'rate'}
          onClick={() => { setMode('rate'); clearPreview(); }}
          className={cn(
            'min-h-9 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors border-0 cursor-pointer',
            mode === 'rate' ? 'bg-card text-foreground shadow-xs' : 'bg-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t('loanManual.modeRate')}
        </button>
      </div>

      <p className="m-0 text-xs text-muted-foreground">
        {t(mode === 'rate' ? 'loanManual.rateHint' : 'loanManual.repeatHint')}
      </p>

      {mode === 'manual' ? (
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
      ) : (
        <div className="grid min-w-0 gap-3">
          {principalBalance > 0 && (
            <p className="m-0 rounded-lg bg-muted/60 px-3 py-2 text-xs font-medium tabular-nums text-muted-foreground">
              {t('loanManual.rateBase', { amount: formatMoney(principalBalance, 'VND') })}
            </p>
          )}
          <Label className="grid min-w-0 gap-1 text-sm font-semibold">
            {t('loanManual.firstDue')}
            <Input type="date" value={first} onChange={(event) => { setFirstOverride({ key: autoKey, value: event.target.value }); clearPreview(); }} />
          </Label>
          <div className="grid grid-cols-2 gap-3">
            <Label className="grid min-w-0 gap-1 text-sm font-semibold">
              {t('loanManual.initialRate')}
              <Input
                inputMode="decimal"
                className="tabular-nums"
                placeholder="7.5"
                value={initialRate}
                onChange={(event) => { setInitialRate(event.target.value); clearPreview(); }}
              />
            </Label>
            <Label className="grid min-w-0 gap-1 text-sm font-semibold">
              {t('loanManual.fixedMonths')}
              <Input
                inputMode="numeric"
                pattern="[0-9]*"
                className="tabular-nums"
                placeholder="0"
                value={fixedMonths}
                onChange={(event) => { setFixedMonths(event.target.value); clearPreview(); }}
              />
            </Label>
          </div>
          {Number.isInteger(parsedFixedMonths) && parsedFixedMonths > 0 && (
            <Label className="grid min-w-0 gap-1 text-sm font-semibold">
              {t('loanManual.floatingRate')}
              <Input
                inputMode="decimal"
                className="tabular-nums"
                placeholder="10.5"
                value={floatingRate}
                onChange={(event) => { setFloatingRate(event.target.value); clearPreview(); }}
              />
            </Label>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Label className="grid min-w-0 gap-1 text-sm font-semibold">
              {t('loanManual.minAnnualPrincipal')}
              <Input
                inputMode="numeric"
                className="tabular-nums"
                placeholder="0"
                value={formatVndGroups(minAnnual)}
                onChange={(event) => { setMinAnnual(event.target.value.replace(/\./g, '')); clearPreview(); }}
              />
            </Label>
            <Label className="grid min-w-0 gap-1 text-sm font-semibold">
              {t('loanManual.monthsCount')}
              <Input
                inputMode="numeric"
                pattern="[0-9]*"
                className="tabular-nums"
                value={rateMonths}
                onChange={(event) => { setRateMonths(event.target.value); clearPreview(); }}
              />
            </Label>
          </div>
          <Button type="button" variant="secondary" onClick={makePreview}>{t('loanManual.preview')}</Button>
          {repeatError && <p role="alert" className="text-sm text-danger">{t('loanManual.invalidRate')}</p>}
        </div>
      )}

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
