import type { JSX } from 'react';
import {
  formatExchangeRate,
  formatMoney,
  formatVnd,
  fxRateDisplay,
  type CurrencyCode,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';

export interface FxRateStripProps {
  currency: CurrencyCode;
  /** Target-currency units per 1 unit of `currency`; null while no rate is set. */
  rate: number | null;
  /** The converted total in `targetCurrency` minor units; null while there is no amount or rate. */
  vndTotal: number | null;
  /** Target (wallet/group) currency; defaults to `'VND'`. */
  targetCurrency?: CurrencyCode;
  onClick: () => void;
  disabled?: boolean;
  /** The total is the exact bank total (the rate was derived from it): named as such, without "≈". */
  bankTotal?: boolean;
}

/** A rate that shows exactly at 2 decimals reads "="; a longer one (from a bank total) reads "≈". */
function isExactAt2(rate: number): boolean {
  return Math.abs(Math.round(rate * 100) - rate * 100) < 1e-6;
}

/** A pair display rate that shows exactly at 4 decimals reads "="; a longer one reads "≈". */
function isExactAt4(value: number): boolean {
  return Math.abs(Math.round(value * 10_000) - value * 10_000) < 1e-6;
}

/** The copy key for a rate line: "=" when the rate shows exactly at 2 decimals, "≈" otherwise. */
export function fxRateKey(rate: number): 'fx.rateSummary' | 'fx.rateApproxSummary' {
  return isExactAt2(rate) ? 'fx.rateSummary' : 'fx.rateApproxSummary';
}

/** `1 CNY ≈ 3.613,24₫` (for VND target) or `1 USD ≈ 7,2239 CNY` / `1 USD = 7,2239 CNY` (for non-VND target). */
export function fxRateText(
  t: ReturnType<typeof useT>,
  code: CurrencyCode,
  rate: number,
  targetCurrency: CurrencyCode = 'VND',
): string {
  if (targetCurrency !== 'VND') {
    const display = fxRateDisplay(rate, code, targetCurrency);
    const raw = display.left === code ? rate : 1 / rate;
    const key = isExactAt4(raw) ? 'fx.ratePairSummary' : 'fx.ratePairApproxSummary';
    return t(key, { left: display.left, rate: display.text, right: display.right });
  }
  return t(fxRateKey(rate), { code, rate: formatExchangeRate(rate) });
}

/**
 * The tappable line under the amount on a foreign expense: `≈ 668.450₫ · 1 CNY ≈ 3.613,24₫ · Edit rate ›`.
 * One tap opens the rate step of the currency sheet.
 */
export function FxRateStrip({
  currency,
  rate,
  vndTotal,
  targetCurrency = 'VND',
  onClick,
  disabled = false,
  bankTotal = false,
}: FxRateStripProps): JSX.Element {
  const t = useT();
  const rateText =
    rate === null
      ? null
      : fxRateText(t, currency, rate, targetCurrency);
  const formattedTotal =
    vndTotal === null
      ? null
      : targetCurrency === 'VND'
        ? formatVnd(vndTotal)
        : formatMoney(vndTotal, targetCurrency);
  return (
    <button
      type="button"
      data-testid="fx-rate-strip"
      onClick={onClick}
      disabled={disabled}
      aria-haspopup="dialog"
      className={cn(
        'fsl-fx-rate-strip w-full min-h-11 px-4 py-2 rounded-xl bg-card flex items-center gap-2 text-left cursor-pointer transition-colors motion-reduce:transition-none hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
      )}
    >
      <span className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
        {formattedTotal !== null && (
          <span className="text-base font-semibold text-foreground">
            {bankTotal ? t('fx.form.bankTotal', { amount: formattedTotal }) : `≈ ${formattedTotal}`}
          </span>
        )}
        {rateText && <span className="text-sm text-muted-foreground">{rateText}</span>}
      </span>
      <span className="inline-flex items-center gap-0.5 shrink-0 text-sm font-semibold text-primary">
        {t(rate === null ? 'fx.setRate' : 'fx.editRate')}
        <Icon name="chevronRight" size={16} />
      </span>
    </button>
  );
}
