import {
  CURRENCIES,
  type CurrencyCode,
  deriveFxRate,
  deriveRateFromVndTotal,
  type ForeignCurrencyCode,
  type FxRateMode,
  isCurrencyCode,
  isForeignCurrencyCode,
  isValidAmount,
  isValidRate,
  isValidTargetAmount,
  roundSig8,
  toMajor,
} from '@cc/core';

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
  return (
    derived !== null &&
    (roundSig8(rate) === derived || Math.abs(rate - derived) <= derived * 1e-6)
  );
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
