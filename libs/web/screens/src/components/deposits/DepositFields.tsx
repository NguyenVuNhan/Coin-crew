import { useId, useRef, type JSX } from 'react';
import { addMonthsClamped, depositInterest, formatVnd } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { InlineError, ownError } from '@cc/web-ui/components/InlineError';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { cn } from '@cc/web-ui/lib/utils';
import { addDaysToDate, formatDayMonthYear, todayLocal } from '@cc/web-util/localDate';
import { formatEntryDayLabel, openPicker } from '@cc/web-shared/components/EntryDateRow';

export const DEPOSIT_TERM_MONTHS = [1, 3, 6, 12] as const;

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
  const rateBps = parseRateBps(rateText);
  const rateId = useId();
  const rateErrorId = useId();
  const rateBad = rateText.trim() !== '' && rateBps === null;
  const startLabel = formatEntryDayLabel(startDate, t);
  const endLabel = endDate ? formatDayMonthYear(endDate) : t('deposit.pickDate');
  const ended = depositAlreadyEnded(endDate);
  const termOf = (n: number) => endDate !== null && addMonthsClamped(startDate, n) === endDate;
  const showSummary = amount > 0 && endDate !== null && endDate > startDate && rateBps !== null;
  const interest = showSummary ? depositInterest(amount, rateBps, startDate, endDate) : 0;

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
          <span className="relative inline-flex">
            <button
              type="button"
              data-testid="deposit-start-date"
              aria-label={`${t('deposit.startDate')}: ${startLabel}`}
              onClick={() => openPicker(startRef.current)}
              className="min-h-11 bg-transparent border-0 p-0 text-base font-medium text-foreground cursor-pointer"
            >
              {startLabel}
            </button>
            <Input
              ref={startRef}
              type="date"
              aria-hidden="true"
              tabIndex={-1}
              data-testid="deposit-start-date-input"
              max={todayLocal()}
              value={startDate}
              onChange={(e) => {
                const next = e.target.value;
                if (!next) return;
                // A picked term follows the new start date.
                const term = DEPOSIT_TERM_MONTHS.find((n) => termOf(n));
                onStartDate(next);
                if (term !== undefined) onEndDate(addMonthsClamped(next, term));
              }}
              className="absolute inset-0 h-full w-full min-w-0 cursor-pointer opacity-0 appearance-none border-0 p-0 m-0 text-base shadow-none"
            />
          </span>
        </div>

        <div className="w-full px-4 py-3 flex flex-col gap-2">
          <span className="text-sm font-medium text-muted-foreground">{t('deposit.term')}</span>
          <div className="grid grid-cols-2 min-[375px]:grid-cols-4 gap-2" role="group" aria-label={t('deposit.term')}>
            {DEPOSIT_TERM_MONTHS.map((n) => {
              const on = termOf(n);
              return (
                <button
                  key={n}
                  type="button"
                  data-testid={`deposit-term-${n}`}
                  aria-pressed={on}
                  onClick={() => onEndDate(addMonthsClamped(startDate, n))}
                  className={cn(
                    'min-h-11 px-1 inline-flex items-center justify-center whitespace-nowrap rounded-full text-sm font-semibold border-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    on ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-muted/80',
                  )}
                >
                  {depositMonthsLabel(n, t)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="w-full px-4 py-2 min-h-11 flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-muted-foreground shrink-0">{t('deposit.endDate')}</span>
          <span className="relative inline-flex">
            <button
              type="button"
              data-testid="deposit-end-date"
              aria-label={`${t('deposit.endDate')}: ${endLabel}`}
              onClick={() => openPicker(endRef.current)}
              className={cn(
                'min-h-11 bg-transparent border-0 p-0 text-base font-medium tabular-nums cursor-pointer',
                endDate ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {endLabel}
            </button>
            <Input
              ref={endRef}
              type="date"
              aria-hidden="true"
              tabIndex={-1}
              data-testid="deposit-end-date-input"
              min={addDaysToDate(startDate, 1)}
              value={endDate ?? ''}
              onChange={(e) => {
                if (e.target.value) onEndDate(e.target.value);
              }}
              className="absolute inset-0 h-full w-full min-w-0 cursor-pointer opacity-0 appearance-none border-0 p-0 m-0 text-base shadow-none"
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
            <span>{t('reservation.projection')}</span>
            <span className="tabular-nums font-semibold">{formatVnd(amount + interest)}</span>
          </div>
          {!ended && <p className="m-0 text-xs">{t('deposit.notCounted')}</p>}
        </div>
      )}
    </div>
  );
}
