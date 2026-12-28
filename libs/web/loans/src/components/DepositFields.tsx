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
} from '@cc/core';
import { useT } from '../copy';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import { addDaysToDate, formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import {
  PickerOverlay,
  formatEntryDayLabel,
  openPicker,
} from '@cc/web-shared/components/EntryDateRow';

/** Two full rows of four; any other term goes in as an end date. */
export const DEPOSIT_TERM_MONTHS = [1, 3, 6, 12, 13, 18, 24, 36] as const;

/** Find a start date whose clamped term of `months` lands on `endDate`, or null when none exists. */
export function subtractMonthsExact(endDate: string, months: number): string | null {
  const [ey, em, ed] = parseYmd(endDate);
  const [sy, sm] = shiftYearMonth(ey, em, -months);
  const candidate = formatYmd(sy, sm, Math.min(ed, daysInMonthUtc(sy, sm)));
  return addMonthsClamped(candidate, months) === endDate ? candidate : null;
}

/** The preset term chip whose length matches `startDate` → `endDate`, or null. */
export function matchingTerm(startDate: string, endDate: string | null): number | null {
  if (endDate === null) return null;
  return DEPOSIT_TERM_MONTHS.find((n) => addMonthsClamped(startDate, n) === endDate) ?? null;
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
export function depositAlreadyEnded(endDate: string | null, today: string = todayLocal()): boolean {
  return endDate !== null && endDate <= today;
}

export interface DepositFieldsProps {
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
}

/** The body of tab 1 in a saving wallet: rate, start date, term chips or an end date, and what comes back. */
export function DepositFields({
  amount,
  startDate,
  onStartDate,
  endDate,
  onEndDate,
  rateText,
  onRateText,
  error,
  bordered = false,
}: DepositFieldsProps): JSX.Element {
  const t = useT();
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);
  // Tracks a pair where the user tapped the active chip to unselect it while keeping both dates.
  const [unselectedKey, setUnselectedKey] = useState<string | null>(null);
  const today = todayLocal();
  const rateBps = parseRateBps(rateText);
  const rateId = useId();
  const rateErrorId = useId();
  const rateBad = rateText.trim() !== '' && rateBps === null;
  const startLabel = formatEntryDayLabel(startDate, t);
  const endLabel = endDate ? formatDayMonthYear(endDate) : t('deposit.pickDate');
  const ended = depositAlreadyEnded(endDate, today);
  const pairKey = `${startDate}|${endDate ?? ''}`;
  const activeTerm = unselectedKey === pairKey ? null : matchingTerm(startDate, endDate);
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

  const handleTermClick = (n: number) => {
    if (activeTerm === n) {
      setUnselectedKey(pairKey);
      return;
    }
    setUnselectedKey(null);
    onEndDate(addMonthsClamped(startDate, n));
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        className={cn(
          'rounded-xl bg-card divide-y divide-border overflow-hidden',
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

        <div className="w-full px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-muted-foreground">{t('deposit.termMonths')}</span>
          <div className="grid grid-cols-4 gap-1.5 shrink-0" role="group" aria-label={t('deposit.term')}>
            {DEPOSIT_TERM_MONTHS.map((n) => {
              const on = activeTerm === n;
              return (
                <button
                  key={n}
                  type="button"
                  data-testid={`deposit-term-${n}`}
                  aria-label={depositMonthsLabel(n, t)}
                  aria-pressed={on}
                  onClick={() => handleTermClick(n)}
                  className={cn(
                    'size-11 inline-flex items-center justify-center rounded-full text-sm tabular-nums font-semibold border-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    on ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-muted/80',
                  )}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>

        <div className="w-full px-4 py-2 min-h-11 flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-muted-foreground shrink-0">{t('deposit.endDate')}</span>
          <span className={dateTriggerWrapClass}>
            <button
              type="button"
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
      </div>

      {error && <InlineError error={ownError(error)} />}

      {showSummary && endDate && rateBps !== null && (
        <div
          data-testid="deposit-summary"
          className="rounded-xl bg-secondary text-secondary-foreground px-4 py-3 flex flex-col gap-1.5"
        >
          <p data-testid="deposit-summary-title" className="m-0 text-sm font-semibold">
            {ended
              ? t('deposit.alreadyEnded', { date: formatDayMonthYear(endDate) })
              : t('deposit.summaryTitle', { date: formatDayMonthYear(endDate) })}
          </p>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t('deposit.principal')}</span>
            <span className="tabular-nums font-semibold">{formatVnd(amount)}</span>
          </div>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t('deposit.interestEstimate')}</span>
            <span className="tabular-nums font-semibold">
              +{formatVnd(interest)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>{t('deposit.projection')}</span>
            <span className="tabular-nums font-semibold">{formatVnd(amount + interest)}</span>
          </div>
          {!ended && <p className="m-0 text-xs">{t('deposit.notCounted')}</p>}
        </div>
      )}
    </div>
  );
}
