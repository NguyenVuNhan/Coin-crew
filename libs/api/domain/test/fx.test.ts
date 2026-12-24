import { describe, expect, it } from 'vitest';
import { computeFxShares } from '@cc/core-groups';
import {
  convertForeignToVnd,
  deriveRateFromVndTotal,
  evaluateVndExpression,
  formatExchangeRate,
  isForeignCurrencyCode,
  MAX_AMOUNT,
  MAX_EXCHANGE_RATE,
  parseExchangeRate,
} from '@cc/core';
import { isFxTotalConsistent } from '../src/fx';

describe('fx helpers', () => {
  it('validates foreign currency codes (excludes VND)', () => {
    expect(isForeignCurrencyCode('CNY')).toBe(true);
    expect(isForeignCurrencyCode('JPY')).toBe(true);
    expect(isForeignCurrencyCode('VND')).toBe(false);
    expect(isForeignCurrencyCode('XXX')).toBe(false);
    expect(isForeignCurrencyCode(null)).toBe(false);
    expect(isForeignCurrencyCode(123)).toBe(false);
  });

  it('converts 2-decimal (CNY/USD) and 0-decimal (JPY/KRW) foreign amounts to whole VND', () => {
    expect(convertForeignToVnd(18500, 'CNY', 3600)).toBe(666_000);
    expect(convertForeignToVnd(5000, 'JPY', 169.5)).toBe(847_500);
    expect(convertForeignToVnd(10000, 'KRW', 18.25)).toBe(182_500);
    expect(convertForeignToVnd(0, 'USD', 25000)).toBeNull();
    expect(convertForeignToVnd(100, 'USD', -1)).toBeNull();
    expect(convertForeignToVnd(100, 'USD', 0)).toBeNull();
    expect(convertForeignToVnd(100, 'USD', Number.NaN)).toBeNull();
    expect(convertForeignToVnd(100, 'USD', MAX_EXCHANGE_RATE + 1)).toBeNull();
    expect(convertForeignToVnd(1, 'USD', 0.1)).toBeNull();
    expect(convertForeignToVnd(1_000_000_00, 'USD', 25_000)).toBeNull();
    expect(convertForeignToVnd(100.5, 'USD', 25_000)).toBeNull();
  });

  it('derives rate rounded to 6 decimals from exact VND total without drift', () => {
    const rate = deriveRateFromVndTotal(668_450, 18500, 'CNY');
    expect(rate).toBe(3613.243243);
    expect(isFxTotalConsistent(668_450, 18500, 'CNY', rate!, 'total')).toBe(true);
    expect(isFxTotalConsistent(666_000, 18500, 'CNY', 3600, 'rate')).toBe(true);
    expect(isFxTotalConsistent(666_001, 18500, 'CNY', 3600, 'rate')).toBe(true);
    expect(isFxTotalConsistent(666_010, 18500, 'CNY', 3600, 'rate')).toBe(false);
    expect(isFxTotalConsistent(668_450, 18500, 'CNY', 4000, 'total')).toBe(false);
    expect(deriveRateFromVndTotal(0, 18500, 'CNY')).toBeNull();
    expect(deriveRateFromVndTotal(847_500, 5000, 'JPY')).toBe(169.5);
  });

  it('evaluates bank balance subtraction and VND shorthands', () => {
    expect(evaluateVndExpression('15000000-14331550')).toBe(668_450);
    expect(evaluateVndExpression('15000000\u221214331550')).toBe(668_450);
    expect(evaluateVndExpression('15tr-14,33tr')).toBe(670_000);
    expect(evaluateVndExpression('668.450')).toBe(668_450);
    expect(evaluateVndExpression('500k+168,45k')).toBe(668_450);
    expect(evaluateVndExpression('500k - 0')).toBe(500_000);
    expect(evaluateVndExpression('10000-20000')).toBeNull();
    expect(evaluateVndExpression('10000-10000')).toBeNull();
    expect(evaluateVndExpression('')).toBeNull();
    expect(evaluateVndExpression('-500k')).toBeNull();
    expect(evaluateVndExpression('500k+')).toBeNull();
    expect(evaluateVndExpression('10000000000+1')).toBeNull();
  });

  it('parses and formats exchange rates for large and small rates', () => {
    expect(parseExchangeRate('3.600')).toBe(3600);
    expect(parseExchangeRate('3613,24')).toBe(3613.24);
    expect(parseExchangeRate('3.613,24')).toBe(3613.24);
    expect(parseExchangeRate('169.5')).toBe(169.5);
    expect(parseExchangeRate('169,5')).toBe(169.5);
    expect(parseExchangeRate('3613,2432')).toBe(3613.2432);
    expect(parseExchangeRate('0.525')).toBe(0.525);
    expect(parseExchangeRate('0')).toBeNull();
    expect(parseExchangeRate('-100')).toBeNull();
    expect(parseExchangeRate(String(MAX_EXCHANGE_RATE + 1))).toBeNull();
    expect(parseExchangeRate('abc')).toBeNull();
    expect(formatExchangeRate(3600)).toBe('3.600₫');
    expect(formatExchangeRate(3613.243243)).toBe('3.613,24₫');
    expect(formatExchangeRate(1.58)).toBe('1,58₫');
    expect(formatExchangeRate(169.999)).toBe('170₫');
  });

  it('computes equal/percent/shares splits for both foreign minor units and exact VND', () => {
    const res = computeFxShares(668_450, 18500, 'equal', [
      { participantId: 'a', value: 1 },
      { participantId: 'b', value: 1 },
      { participantId: 'c', value: 1 },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.fxShares).toEqual([
      { participantId: 'a', amount: 6167 },
      { participantId: 'b', amount: 6167 },
      { participantId: 'c', amount: 6166 },
    ]);
    expect(res.vndShares.map((s) => s.amount)).toEqual([222_817, 222_817, 222_816]);
    expect(res.vndShares.reduce((sum, s) => sum + s.amount, 0)).toBe(668_450);

    const pct = computeFxShares(668_450, 10000, 'percent', [
      { participantId: 'a', value: 5000 },
      { participantId: 'b', value: null },
    ]);
    expect(pct.ok).toBe(true);
    if (pct.ok) {
      expect(pct.fxShares).toEqual([
        { participantId: 'a', amount: 5000 },
        { participantId: 'b', amount: 5000 },
      ]);
      expect(pct.vndShares.map((s) => s.amount)).toEqual([334_225, 334_225]);
    }
  });

  it('maps foreign amounts/adjust splits (including blanks and zero-share participants) to exact VND without giving 0-share a rounding dong', () => {
    const res = computeFxShares(668_451, 20000, 'amounts', [
      { participantId: 'zero', value: 0 },
      { participantId: 'a', value: 10000 },
      { participantId: 'b', value: null },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.fxShares).toEqual([
      { participantId: 'zero', amount: 0, inputValue: 0 },
      { participantId: 'a', amount: 10000, inputValue: 10000 },
      { participantId: 'b', amount: 10000, inputValue: null },
    ]);
    expect(res.vndShares).toEqual([
      { participantId: 'zero', amount: 0 },
      { participantId: 'a', amount: 334_226 },
      { participantId: 'b', amount: 334_225 },
    ]);
    expect(res.vndShares.reduce((sum, s) => sum + s.amount, 0)).toBe(668_451);
  });

  it('maps foreign adjust splits accurately and rejects negative foreign shares', () => {
    const ok = computeFxShares(360_000, 10000, 'adjust', [
      { participantId: 'a', value: 2000 },
      { participantId: 'b', value: 0 },
    ]);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.fxShares).toEqual([
        { participantId: 'a', amount: 6000, inputValue: 2000 },
        { participantId: 'b', amount: 4000, inputValue: 0 },
      ]);
      expect(ok.vndShares.map((s) => s.amount)).toEqual([216_000, 144_000]);
    }

    const adjZero = computeFxShares(668_451, 10000, 'adjust', [
      { participantId: 'zero', value: -5000 },
      { participantId: 'a', value: 0 },
      { participantId: 'b', value: 0 },
    ]);
    expect(adjZero.ok).toBe(true);
    if (adjZero.ok) {
      expect(adjZero.fxShares.map((s) => s.amount)).toEqual([0, 5000, 5000]);
      expect(adjZero.vndShares).toEqual([
        { participantId: 'zero', amount: 0 },
        { participantId: 'a', amount: 334_226 },
        { participantId: 'b', amount: 334_225 },
      ]);
    }

    const bad = computeFxShares(360_000, 10000, 'adjust', [
      { participantId: 'a', value: 12000 },
      { participantId: 'b', value: 0 },
    ]);
    expect(bad).toEqual({ ok: false, error: 'NEGATIVE_SHARE' });
  });

  it('validates totalVnd and fxAmount against 1..MAX_AMOUNT', () => {
    expect(
      computeFxShares(0, 1000, 'equal', [{ participantId: 'a', value: 1 }]),
    ).toEqual({ ok: false, error: 'INVALID_AMOUNT' });
    expect(
      computeFxShares(MAX_AMOUNT + 1, 1000, 'equal', [{ participantId: 'a', value: 1 }]),
    ).toEqual({ ok: false, error: 'INVALID_AMOUNT' });
    expect(
      computeFxShares(100_000, 0, 'equal', [{ participantId: 'a', value: 1 }]),
    ).toEqual({ ok: false, error: 'INVALID_AMOUNT' });
    expect(
      computeFxShares(100_000, MAX_AMOUNT + 1, 'equal', [{ participantId: 'a', value: 1 }]),
    ).toEqual({ ok: false, error: 'INVALID_AMOUNT' });
  });
});
