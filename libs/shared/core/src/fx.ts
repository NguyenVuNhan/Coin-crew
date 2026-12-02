import type { ExpenseFxShare, ForeignCurrencyCode, FxRateMode } from './api-types';
import { CURRENCIES, isCurrencyCode, isValidAmount } from './currency';
import { MAX_AMOUNT, parseVnd } from './money';
import { computeShares, distributeWeighted, type SplitEntry, type SplitError, type SplitMode } from './split';

export const MAX_EXCHANGE_RATE = 1_000_000_000;

/**
 * Return true when `x` is a supported currency code other than `'VND'`.
 */
export function isForeignCurrencyCode(x: unknown): x is ForeignCurrencyCode {
  return isCurrencyCode(x) && x !== 'VND';
}

function isValidRate(rate: number): boolean {
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 && rate <= MAX_EXCHANGE_RATE;
}

function isValidVndAmount(amount: number): boolean {
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 1 && amount <= MAX_AMOUNT;
}

/**
 * Convert a foreign minor-unit amount to whole VND using `rate` (VND per 1 major unit).
 */
export function convertForeignToVnd(
  foreignMinor: number,
  currency: ForeignCurrencyCode,
  rate: number,
): number | null {
  if (!isForeignCurrencyCode(currency) || !isValidAmount(foreignMinor, currency) || !isValidRate(rate)) {
    return null;
  }
  const foreignMajor = foreignMinor / 10 ** CURRENCIES[currency].decimals;
  const vnd = Math.round(foreignMajor * rate);
  return isValidVndAmount(vnd) ? vnd : null;
}

/**
 * Derive an exchange rate (rounded to 6 decimal places) from an exact VND total and foreign minor amount.
 */
export function deriveRateFromVndTotal(
  vndTotal: number,
  foreignMinor: number,
  currency: ForeignCurrencyCode,
): number | null {
  if (!isValidVndAmount(vndTotal) || !isForeignCurrencyCode(currency) || !isValidAmount(foreignMinor, currency)) {
    return null;
  }
  const foreignMajor = foreignMinor / 10 ** CURRENCIES[currency].decimals;
  const rate = Math.round((vndTotal / foreignMajor) * 1_000_000) / 1_000_000;
  return isValidRate(rate) ? rate : null;
}

/**
 * Check whether an exact VND total, foreign minor amount, and rate match within rounding tolerance.
 */
export function isFxTotalConsistent(
  vndTotal: number,
  foreignMinor: number,
  currency: ForeignCurrencyCode,
  rate: number,
  rateMode: FxRateMode,
): boolean {
  if (
    !isValidVndAmount(vndTotal) ||
    !isForeignCurrencyCode(currency) ||
    !isValidAmount(foreignMinor, currency) ||
    !isValidRate(rate)
  ) {
    return false;
  }
  if (rateMode === 'rate') {
    const foreignMajor = foreignMinor / 10 ** CURRENCIES[currency].decimals;
    return Math.abs(vndTotal - Math.round(foreignMajor * rate)) <= 1;
  }
  const derivedRate = deriveRateFromVndTotal(vndTotal, foreignMinor, currency);
  if (derivedRate === null) return false;
  return Math.abs(rate - derivedRate) <= Math.max(0.01, derivedRate * 0.01);
}

export type FxSplitResult =
  | {
      ok: true;
      vndShares: { participantId: string; amount: number }[];
      fxShares: ExpenseFxShare[];
    }
  | { ok: false; error: SplitError };

/**
 * Compute synchronized VND and foreign-currency shares for any supported split mode.
 */
export function computeFxShares(
  totalVnd: number,
  fxAmount: number,
  mode: SplitMode,
  entries: SplitEntry[],
): FxSplitResult {
  if (!isValidVndAmount(totalVnd) || !isValidVndAmount(fxAmount)) {
    return { ok: false, error: 'INVALID_AMOUNT' };
  }

  if (mode === 'equal' || mode === 'percent' || mode === 'shares') {
    const vndRes = computeShares(totalVnd, mode, entries);
    if (!vndRes.ok) return vndRes;
    const fxRes = computeShares(fxAmount, mode, entries);
    if (!fxRes.ok) return fxRes;
    return {
      ok: true,
      vndShares: vndRes.shares,
      fxShares: fxRes.shares.map((s) => ({ participantId: s.participantId, amount: s.amount })),
    };
  }

  const fxRes = computeShares(fxAmount, mode, entries);
  if (!fxRes.ok) return fxRes;

  const weights = fxRes.shares.map((s) => s.amount);
  const vndAmounts = distributeWeighted(totalVnd, weights);
  return {
    ok: true,
    vndShares: fxRes.shares.map((s, i) => ({ participantId: s.participantId, amount: vndAmounts[i]! })),
    fxShares: fxRes.shares.map((s, i) => ({
      participantId: s.participantId,
      amount: s.amount,
      inputValue: entries[i]!.value,
    })),
  };
}

/**
 * Evaluate a `+` / `-` expression of VND terms (supporting `k`/`tr` shorthands and dot/comma grouping).
 */
export function evaluateVndExpression(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;

  const parts = trimmed.split(/([+\-\u2212])/);
  if (parts.length % 2 === 0) return null;

  const firstTerm = parts[0]!.trim();
  if (firstTerm === '') return null;
  let total = parseVnd(firstTerm);
  if (total === null) return null;

  for (let i = 1; i < parts.length; i += 2) {
    const op = parts[i]!;
    const rawTerm = parts[i + 1]!.trim();
    if (rawTerm === '') return null;
    const termValue = /^0+$/.test(rawTerm) ? 0 : parseVnd(rawTerm);
    if (termValue === null) return null;
    total = op === '+' ? total + termValue : total - termValue;
  }

  return isValidVndAmount(total) ? total : null;
}

/**
 * Parse a user-entered exchange rate in Vietnamese dot-grouped or plain decimal notation.
 */
export function parseExchangeRate(input: string): number | null {
  const s = input.trim();
  if (s === '') return null;

  let value: number | null = null;
  if (/^[1-9]\d{0,2}(?:\.\d{3})+$/.test(s)) {
    value = Number(s.replace(/\./g, ''));
  } else if (/^[1-9]\d{0,2}(?:\.\d{3})+,\d+$/.test(s)) {
    value = Number(s.replace(/\./g, '').replace(',', '.'));
  } else if (/^\d+(?:[.,]\d+)?$/.test(s)) {
    value = Number(s.replace(',', '.'));
  }

  if (value === null || !isValidRate(value)) return null;
  return value;
}

/**
 * Format an exchange rate in Vietnamese style rounded to at most 2 decimals, omitting `,00`.
 */
export function formatExchangeRate(rate: number): string {
  if (!Number.isFinite(rate)) return '0₫';
  const sign = rate < 0 ? '-' : '';
  const rounded = Math.round(Math.abs(rate) * 100);
  const whole = Math.floor(rounded / 100);
  const frac = rounded % 100;
  const wholeFormatted = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (frac === 0) return `${sign}${wholeFormatted}₫`;
  return `${sign}${wholeFormatted},${String(frac).padStart(2, '0')}₫`;
}
