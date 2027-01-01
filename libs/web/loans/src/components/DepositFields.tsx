import { useId, useRef, useState, type JSX } from 'react';
import {
  addMonthsClamped,
  daysInMonthUtc,
  depositDays,
  depositInterest,
  formatVnd,
  formatYmd,
  parseYmd,
  shiftYearMonth,
  vnDate,
} from '@cc/core';
import { useT } from '../copy';
import { Modal } from '@cc/web-ui/components/Modal';
import { Button } from '@cc/web-ui/components/Button';
import { FormSelect, FormSelectOption } from '@cc/web-ui/components/FormSelect';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import { addDaysToDate, formatDayMonthYear } from '@cc/web-util/localDate';
import {
  PickerOverlay,
  formatEntryDayLabel,
  openPicker,
} from '@cc/web-shared/components/EntryDateRow';
import { matchingTerm, MAX_TERM_MONTHS } from './usualDepositTerms';

export { matchingTerm, usualDepositTerms } from './usualDepositTerms';

export const DEPOSIT_TERM_MONTHS = [1, 3, 6, 12, 13, 18, 24, 36] as const;

/** Find a start date whose clamped term of `months` lands on `endDate`, or null when none exists. */
export function subtractMonthsExact(endDate: string, months: number): string | null {
  const [ey, em, ed] = parseYmd(endDate);
  const [sy, sm] = shiftYearMonth(ey, em, -months);
  const candidate = formatYmd(sy, sm, Math.min(ed, daysInMonthUtc(sy, sm)));
  return addMonthsClamped(candidate, months) === endDate ? candidate : null;
}

function validMonths(text: string) {
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= MAX_TERM_MONTHS;
}

const dateTriggerWrapClass =
  'relative inline-flex -mr-2 rounded-lg transition-colors hover:bg-muted/50 has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-ring has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring';
const dateButtonClass =
  'min-h-11 px-2 inline-flex items-center gap-1 rounded-lg bg-transparent border-0 text-base font-medium cursor-pointer focus:outline-none';

/** "5,2" or "5.2" (%/year) → 520 basis points; null when it isn't a rate. */
export function parseRateBps(text: string): number | null {
  const s = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const bps = Math.round(Number(s) * 100);
  return Number.isSafeInteger(bps) && bps <= 10_000 ? bps : null;
}

/** "1 tháng" / "{n} tháng" ("1 month" / "{n} months"). */
export function depositMonthsLabel(n: number, t: ReturnType<typeof useT>): string {
  return n === 1 ? t('deposit.months_one') : t('deposit.months', { n });
}

/** A deposit whose end date is today or earlier is recorded as already back in the wallet. */
export function depositAlreadyEnded(endDate: string | null, today: string = vnDate(new Date())): boolean {
  return endDate !== null && endDate <= today;
}

export interface DepositFieldsProps {
  usualTerms?: number[];
  amount: number;
  startDate: string;
  onStartDate(d: string): void;
  endDate: string | null;
  onEndDate(d: string): void;
  rateText: string;
  onRateText(t: string): void;
  error: string | null;
  /** Outline the group (inside a sheet, like the view mode's details). */
  bordered?: boolean;
  completed?: boolean;
  hideSummary?: boolean;
  locked?: boolean;
  confirm?: { wallet: string; onCancel(): void; onSave(): void };
}

/** The body of tab 1 in a saving wallet: rate, start date, a term or an end date, and what comes back. */
export function DepositFields({
  usualTerms = [],
  amount,
  startDate,
  onStartDate,
  endDate,
  onEndDate,
  rateText,
  onRateText,
  error,
  bordered = false,
  completed = false,
  hideSummary = false,
  locked = false,
  confirm,
}: DepositFieldsProps): JSX.Element {
  const t = useT();
  const endButton = useRef<HTMLButtonElement>(null);
  const confirmBodyId = useId();
  const warningId = useId();
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);
  // Tracks a pair where the user tapped the active chip to unselect it while keeping both dates.
  const [unselectedKey, setUnselectedKey] = useState<string | null>(null);
  const [monthsText, setMonthsText] = useState<string | null>(null);
  const monthsRef = useRef<HTMLInputElement>(null);
  const monthsId = useId();
  const monthsErrorId = useId();
  const customOpen = monthsText !== null;
  const monthsBad = !!monthsText && !validMonths(monthsText);
  const focusMonths = useRef(false);
  // Radix returns focus to the trigger after closing. Forward it only on a custom pick.
  const handleTermFocus = () => {
    if (focusMonths.current && monthsRef.current) {
      focusMonths.current = false;
      monthsRef.current.focus();
    }
  };
  const today = vnDate(new Date());
  const rateBps = parseRateBps(rateText);
  const rateId = useId();
  const rateErrorId = useId();
  const rateBad = rateText.trim() !== '' && rateBps === null;
  const startLabel = formatEntryDayLabel(startDate, t);
  const endLabel = endDate ? formatDayMonthYear(endDate) : t('deposit.pickDate');
  const ended = depositAlreadyEnded(endDate, today);
  const warn = ended && !completed;
  const pairKey = `${startDate}|${endDate ?? ''}`;
  const matched = matchingTerm(startDate, endDate);
  const activeTerm = unselectedKey === pairKey ? null : matched;
  const options: number[] = [...DEPOSIT_TERM_MONTHS];
  if (matched !== null && !options.includes(matched)) {
    options.push(matched);
    options.sort((a, b) => a - b);
  }
  const termValue = activeTerm?.toString() ?? (endDate || unselectedKey === pairKey ? 'date' : '');
  const showSummary = amount > 0 && endDate !== null && endDate > startDate && rateBps !== null;
  const interest = showSummary ? depositInterest(amount, rateBps, startDate, endDate) : 0;

  const handleStartChange = (next: string) => {
    setUnselectedKey(null);
    onStartDate(next);
    if (activeTerm !== null) {
      onEndDate(addMonthsClamped(next, activeTerm));
      return;
    }
    if (endDate !== null && next >= endDate) {
      const prevDays = depositDays(startDate, endDate);
      onEndDate(addDaysToDate(next, Math.max(1, prevDays)));
    }
  };

  const handleEndChange = (next: string) => {
    if (activeTerm !== null) {
      const backStart = subtractMonthsExact(next, activeTerm);
      if (backStart === null) {
        setUnselectedKey(`${startDate}|${next}`);
        onEndDate(next);
        return;
      }
      setUnselectedKey(null);
      onStartDate(backStart > today ? today : backStart);
      onEndDate(next);
      return;
    }
    setUnselectedKey(null);
    onEndDate(next);
  };

  const applyMonths = (n: number) => {
    setUnselectedKey(null);
    onEndDate(addMonthsClamped(startDate, n));
  };

  const chooseTerm = (value: string) => {
    if (value === 'custom') {
      focusMonths.current = true;
      setMonthsText('');
      return;
    }
    setMonthsText(null);
    if (value === 'date') setUnselectedKey(pairKey);
    else applyMonths(Number(value));
  };

  return (
    <div className="flex flex-col gap-4">
      <fieldset
        disabled={locked}
        className={cn(
          'm-0 min-w-0 p-0 rounded-xl bg-card divide-y divide-border overflow-hidden disabled:opacity-70',
          bordered && 'border border-border',
        )}
      >
        <div className="w-full min-h-11 px-4 py-2 flex items-center justify-between gap-3">
          <Label htmlFor={rateId} className="text-sm font-medium text-muted-foreground shrink-0">{t('deposit.rate')}</Label>
          <span className="flex items-center gap-1 min-w-0">
            <Input
              id={rateId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              data-testid="deposit-rate"
              value={rateText}
              placeholder={t('deposit.ratePlaceholder')}
              onChange={(e) => onRateText(e.target.value)}
              aria-invalid={rateBad ? true : undefined}
              aria-describedby={rateBad ? rateErrorId : undefined}
              className="text-base tabular-nums border-0 shadow-none text-right px-0 focus-visible:ring-0 min-h-11 w-20"
            />
            <span className="text-base text-muted-foreground shrink-0">
              {t('deposit.perYearSuffix')}
            </span>
          </span>
        </div>
        {rateBad && (
          <div id={rateErrorId} data-testid="deposit-rate-error" className="px-4 py-2">
            <InlineError error={ownError(t('deposit.rateFormat'))} />
          </div>
        )}

        <div className="w-full px-4 py-2 min-h-11 flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-muted-foreground shrink-0">{t('deposit.startDate')}</span>
          <span className={dateTriggerWrapClass}>
            <button
              type="button"
              data-testid="deposit-start-date"
              aria-label={`${t('deposit.startDate')}: ${startLabel}`}
              onClick={() => openPicker(startRef.current)}
              className={cn(dateButtonClass, 'text-foreground')}
            >
              <span>{startLabel}</span>
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" aria-hidden="true" />
            </button>
            <PickerOverlay
              ref={startRef}
              type="date"
              testId="deposit-start-date-input"
              max={today}
              value={startDate}
              onValue={handleStartChange}
            />
          </span>
        </div>

        <div className="w-full px-4 py-2 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3" onFocus={handleTermFocus}>
            <span className="text-sm font-medium text-muted-foreground shrink-0">{t('deposit.term')}</span>
            <FormSelect
              required
              aria-label={t('deposit.term')}
              data-testid="deposit-term-select"
              className="w-fit border-0 shadow-none px-0"
              placeholder={t('deposit.termPick')}
              value={termValue}
              onValueChange={chooseTerm}
            >
              {options.map(n => (
                <FormSelectOption key={n} value={String(n)}>{depositMonthsLabel(n, t)}</FormSelectOption>
              ))}
              <FormSelectOption value="custom">{t('deposit.termCustom')}</FormSelectOption>
              <FormSelectOption value="date">{t('deposit.termByDate')}</FormSelectOption>
            </FormSelect>
          </div>
          {customOpen && (
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor={monthsId} className="text-sm font-medium text-muted-foreground">
                {t('deposit.termMonths')}
              </Label>
              <Input
                ref={monthsRef}
                id={monthsId}
                data-testid="deposit-term-months"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={monthsText}
                onChange={e => {
                  const text = e.target.value;
                  setMonthsText(text);
                  if (validMonths(text)) applyMonths(Number(text));
                }}
                aria-invalid={monthsBad || undefined}
                aria-describedby={monthsBad ? monthsErrorId : undefined}
                className="w-20 min-h-11 text-base text-right tabular-nums"
              />
            </div>
          )}
          {monthsBad && (
            <div id={monthsErrorId}>
              <InlineError error={ownError(t('deposit.termMonthsBad'))} />
            </div>
          )}
          {usualTerms.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('deposit.term')}>
              {usualTerms.slice(0, 3).map(n => (
                <Button
                  key={n}
                  data-testid={`deposit-term-${n}`}
                  variant={activeTerm === n ? 'primary' : 'secondary'}
                  aria-pressed={activeTerm === n}
                  onClick={() => chooseTerm(activeTerm === n ? 'date' : String(n))}
                  className="min-h-11 px-3 tabular-nums"
                >
                  {depositMonthsLabel(n, t)}
                </Button>
              ))}
            </div>
          )}
        </div>

        <div className="w-full px-4 py-2 min-h-11 flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-muted-foreground shrink-0">{t('deposit.endDate')}</span>
          <span className={dateTriggerWrapClass}>
            <button
              type="button"
              ref={endButton}
              aria-describedby={warn ? warningId : undefined}
              data-testid="deposit-end-date"
              aria-label={`${t('deposit.endDate')}: ${endLabel}`}
              onClick={() => openPicker(endRef.current)}
              className={cn(
                dateButtonClass,
                'tabular-nums',
                endDate ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              <span>{endLabel}</span>
              <Icon name="chevronRight" size={16} className="text-muted-foreground shrink-0" aria-hidden="true" />
            </button>
            <PickerOverlay
              ref={endRef}
              type="date"
              testId="deposit-end-date-input"
              min={activeTerm === null ? addDaysToDate(startDate, 1) : undefined}
              value={endDate ?? ''}
              onValue={handleEndChange}
            />
          </span>
        </div>
        {warn && endDate && (
          <p id={warningId} role="status" data-testid="deposit-date-warning"
            className="m-0 bg-warning-soft text-warning-foreground px-4 py-3 text-sm tabular-nums">
            <span data-testid="deposit-summary-title">
              {t('deposit.alreadyEnded', { date: formatDayMonthYear(endDate) })}
            </span>
          </p>
        )}
      </fieldset>

      <Modal
        open={!!confirm}
        title={t('deposit.confirmTitle')}
        onClose={confirm?.onCancel}
        describedBy={confirmBodyId}
        finalFocusRef={endButton}
      >
        {confirm && endDate && (
          <div className="flex flex-col gap-3">
            <p className="m-0 text-sm tabular-nums break-words" id={confirmBodyId} data-testid="deposit-confirm-body">
              {t('deposit.confirmBody', {
                date: formatDayMonthYear(endDate), principal: formatVnd(amount),
                interest: formatVnd(interest), wallet: confirm.wallet,
              })}
            </p>
            <Button type="button" data-testid="deposit-change-date" onClick={confirm.onCancel}>
              {t('deposit.changeDate')}
            </Button>
            <Button type="button" variant="secondary" data-testid="deposit-save-anyway" onClick={confirm.onSave}>
              {t('deposit.saveAnyway')}
            </Button>
          </div>
        )}
      </Modal>

      {error && <InlineError error={ownError(error)} />}

      {showSummary && endDate && rateBps !== null && !hideSummary && (
        <div
          data-testid="deposit-summary"
          className="rounded-xl bg-secondary text-secondary-foreground px-4 py-3 flex flex-col gap-1.5"
        >
          {!warn && (
            <p data-testid="deposit-summary-title" className="m-0 text-sm font-semibold">
              {t(ended ? 'deposit.correctedReturn' : 'deposit.summaryTitle', { date: formatDayMonthYear(endDate) })}
            </p>
          )}
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t('deposit.principal')}</span>
            <span className="tabular-nums font-semibold">{formatVnd(amount)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t(ended ? 'deposit.interest' : 'deposit.interestEstimate')}</span>
            <span className="tabular-nums font-semibold">
              +{formatVnd(interest)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t(ended ? 'deposit.totalReturned' : 'deposit.projection')}</span>
            <span className="tabular-nums font-semibold">{formatVnd(amount + interest)}</span>
          </div>
          {!ended && <p className="m-0 text-xs">{t('deposit.notCounted')}</p>}
        </div>
      )}
    </div>
  );
}
