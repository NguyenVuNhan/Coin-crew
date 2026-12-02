import type { ExpenseFxShare, ForeignCurrencyCode, FxRateMode } from './api-types';
import { CURRENCIES, type CurrencyCode, isCurrencyCode, isValidAmount } from './currency';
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

function isValidTargetAmount(amount: number): boolean {
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 1 && amount <= MAX_AMOUNT;
}

const isValidVndAmount = isValidTargetAmount;

/**
 * Round a number to 8 significant digits.
 */
export function roundSig8(x: number): number {
  if (!Number.isFinite(x)) return x;
  if (x === 0) return 0;
  return Number(x.toPrecision(8));
}

function toMajor(minor: number, code: CurrencyCode): number {
  return minor / 10 ** CURRENCIES[code].decimals;
}

function computeRawFxRate(
  targetMinor: number,
  paidMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
): number | null {
  if (!isCurrencyCode(from) || !isCurrencyCode(to) || from === to) return null;
  if (!isValidTargetAmount(targetMinor) || !isValidAmount(paidMinor, from)) return null;
  return toMajor(targetMinor, to) / toMajor(paidMinor, from);
}

/**
 * Convert a minor-unit amount in `from` currency to minor units in `to` currency using `rate`
 * (`to` major units per 1 `from` major unit).
 */
export function convertFx(
  paidMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rate: number,
): number | null {
  if (!isCurrencyCode(from) || !isCurrencyCode(to) || from === to) return null;
  if (!isValidAmount(paidMinor, from) || !isValidRate(rate)) return null;
  const targetMinor = Math.round(toMajor(paidMinor, from) * rate * 10 ** CURRENCIES[to].decimals);
  return isValidTargetAmount(targetMinor) ? targetMinor : null;
}

/**
 * Derive an exchange rate (rounded to 8 significant digits) from exact target and paid minor amounts.
 */
export function deriveFxRate(
  targetMinor: number,
  paidMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
): number | null {
  const raw = computeRawFxRate(targetMinor, paidMinor, from, to);
  if (raw === null) return null;
  const rate = roundSig8(raw);
  return isValidRate(rate) ? rate : null;
}

/**
 * Check whether exact target/paid minor amounts and `rate` match according to `rateMode`.
 */
export function isFxConsistent(
  targetMinor: number,
  paidMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rate: number,
  rateMode: FxRateMode,
): boolean {
  if (!isCurrencyCode(from) || !isCurrencyCode(to) || from === to) return false;
  if (!isValidTargetAmount(targetMinor) || !isValidAmount(paidMinor, from) || !isValidRate(rate)) {
    return false;
  }
  if (rateMode === 'rate') {
    const computed = Math.round(toMajor(paidMinor, from) * rate * 10 ** CURRENCIES[to].decimals);
    return Math.abs(targetMinor - computed) <= 1;
  }
  const derived = deriveFxRate(targetMinor, paidMinor, from, to);
  return derived !== null && roundSig8(rate) === derived;
}

export interface FxRateDisplay {
  left: CurrencyCode;
  right: CurrencyCode;
  value: number;
  text: string;
}

function formatDisplayRate4(value: number): string {
  const sign = value < 0 ? '-' : '';
  const scaled = Math.round(Math.abs(value) * 10_000);
  const whole = Math.floor(scaled / 10_000);
  const frac = scaled % 10_000;
  const wholeFormatted = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (frac === 0) return `${sign}${wholeFormatted}`;
  const fracStr = String(frac).padStart(4, '0').replace(/0+$/, '');
  return `${sign}${wholeFormatted},${fracStr}`;
}

/**
 * Format a stored pair rate (`to` per 1 `from`) for display.
 * When `to === 'VND'`, keeps the `1 <from> = <vnd>₫` orientation and `#167` formatting.
 * Otherwise picks the `>= 1` direction and formats up to 4 decimals in Vietnamese style.
 */
export function fxRateDisplay(rate: number, from: CurrencyCode, to: CurrencyCode): FxRateDisplay {
  if (!Number.isFinite(rate) || rate <= 0) {
    return { left: from, right: to, value: 0, text: to === 'VND' ? '0₫' : '0' };
  }
  if (to === 'VND') {
    return { left: from, right: 'VND', value: rate, text: formatExchangeRate(rate) };
  }
  const forward = rate >= 1;
  const left = forward ? from : to;
  const right = forward ? to : from;
  const raw = forward ? rate : 1 / rate;
  const value = Math.round(raw * 10_000) / 10_000;
  return { left, right, value, text: formatDisplayRate4(value) };
}

/**
 * Convert a user-entered display rate (in the `left` → `right` direction) back to the stored
 * `from` → `to` rate rounded to 8 significant digits.
 */
export function rateFromDisplay(
  value: number,
  left: CurrencyCode,
  from: CurrencyCode,
  _to: CurrencyCode,
): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return left === from ? roundSig8(value) : roundSig8(1 / value);
}

/**
 * Convert a foreign minor-unit amount to whole VND using `rate` (VND per 1 major unit).
 */
export function convertForeignToVnd(
  foreignMinor: number,
  currency: ForeignCurrencyCode,
  rate: number,
): number | null {
  if (!isForeignCurrencyCode(currency)) return null;
  return convertFx(foreignMinor, currency, 'VND', rate);
}

/**
 * Derive an exchange rate (rounded to 6 decimal places) from an exact VND total and foreign minor amount.
 */
export function deriveRateFromVndTotal(
  vndTotal: number,
  foreignMinor: number,
  currency: ForeignCurrencyCode,
): number | null {
  if (!isForeignCurrencyCode(currency)) return null;
  const raw = computeRawFxRate(vndTotal, foreignMinor, currency, 'VND');
  if (raw === null) return null;
  const rate = Math.round(raw * 1_000_000) / 1_000_000;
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
  if (!isForeignCurrencyCode(currency)) return false;
  if (rateMode === 'rate') {
    return isFxConsistent(vndTotal, foreignMinor, currency, 'VND', rate, 'rate');
  }
  if (!isValidRate(rate)) return false;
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
