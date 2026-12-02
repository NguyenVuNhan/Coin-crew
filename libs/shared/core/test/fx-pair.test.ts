import { describe, expect, it } from 'vitest';
import {
  MAX_EXCHANGE_RATE,
  convertFx,
  deriveFxRate,
  formatExchangeRate,
  fxRateDisplay,
  isFxConsistent,
  rateFromDisplay,
  roundSig8,
} from '../src/fx';
import { MAX_AMOUNT } from '../src/money';

describe('pair-aware fx helpers', () => {
  it('rounds to 8 significant digits', () => {
    expect(roundSig8(0.13841666666666668)).toBe(0.13841667);
    expect(roundSig8(3613.2432432432433)).toBe(3613.2432);
    expect(roundSig8(0)).toBe(0);
    expect(roundSig8(-0)).toBe(0);
  });

  it('converts between any currency pair using each side decimals', () => {
    expect(convertFx(12000, 'CNY', 'VND', 3600)).toBe(432_000);
    expect(convertFx(12000, 'CNY', 'USD', 0.13843)).toBe(1661);
    expect(convertFx(400_000, 'VND', 'USD', 0.00003937)).toBe(1575);
    expect(convertFx(10_000, 'USD', 'JPY', 150.25)).toBe(15_025);
  });

  it('rejects same-currency, invalid amounts, invalid rates, and out-of-range targets in convertFx', () => {
    expect(convertFx(10_000, 'USD', 'USD', 1)).toBeNull();
    expect(convertFx(10_000, 'VND', 'VND', 1)).toBeNull();
    expect(convertFx(0, 'CNY', 'USD', 0.14)).toBeNull();
    expect(convertFx(100, 'CNY', 'USD', 0)).toBeNull();
    expect(convertFx(100, 'CNY', 'USD', -1)).toBeNull();
    expect(convertFx(100, 'CNY', 'USD', MAX_EXCHANGE_RATE + 1)).toBeNull();
    expect(convertFx(1, 'USD', 'JPY', 0.01)).toBeNull();
    expect(convertFx(MAX_AMOUNT, 'USD', 'VND', 25_000)).toBeNull();
  });

  it('derives 8-significant-digit rate from exact target and paid minor amounts', () => {
    expect(deriveFxRate(1661, 12000, 'CNY', 'USD')).toBe(0.13841667);
    expect(deriveFxRate(668_450, 18500, 'CNY', 'VND')).toBe(3613.2432);
    expect(deriveFxRate(100, 100, 'USD', 'USD')).toBeNull();
    expect(deriveFxRate(0, 12000, 'CNY', 'USD')).toBeNull();
    expect(deriveFxRate(1661, 0, 'CNY', 'USD')).toBeNull();
  });

  it('checks consistency in rate mode (±1 target minor unit) and total mode (8 sig digits)', () => {
    expect(isFxConsistent(1662, 12000, 'CNY', 'USD', 0.13843, 'rate')).toBe(true);
    expect(isFxConsistent(1661, 12000, 'CNY', 'USD', 0.13843, 'rate')).toBe(true);
    expect(isFxConsistent(1660, 12000, 'CNY', 'USD', 0.13843, 'rate')).toBe(true);
    expect(isFxConsistent(1663, 12000, 'CNY', 'USD', 0.13843, 'rate')).toBe(false);

    expect(isFxConsistent(1661, 12000, 'CNY', 'USD', 0.13841667, 'total')).toBe(true);
    expect(isFxConsistent(1661, 12000, 'CNY', 'USD', 0.1385, 'total')).toBe(false);

    expect(isFxConsistent(100, 100, 'USD', 'USD', 1, 'rate')).toBe(false);
    expect(isFxConsistent(100, 100, 'USD', 'USD', 1, 'total')).toBe(false);
  });

  it('formats display rates for VND targets (#167) and non-VND pairs (>=1 direction, 4dp Vietnamese style)', () => {
    expect(fxRateDisplay(0.13843, 'CNY', 'USD')).toEqual({
      left: 'USD',
      right: 'CNY',
      value: 7.2239,
      text: '7,2239',
    });

    const vndDisplay = fxRateDisplay(3600, 'CNY', 'VND');
    expect(vndDisplay).toEqual({
      left: 'CNY',
      right: 'VND',
      value: 3600,
      text: formatExchangeRate(3600),
    });

    const invVnd = fxRateDisplay(0.00003937, 'VND', 'USD');
    expect(invVnd.left).toBe('USD');
    expect(invVnd.right).toBe('VND');
    expect(invVnd.value).toBeCloseTo(25400.05, 1);
    expect(invVnd.value).toBe(25400.0508);
    expect(invVnd.text).toBe('25.400,0508');

    expect(fxRateDisplay(1.5, 'EUR', 'USD')).toEqual({
      left: 'EUR',
      right: 'USD',
      value: 1.5,
      text: '1,5',
    });

    expect(fxRateDisplay(1 / 25400.05, 'VND', 'USD').text).toBe('25.400,05');
  });

  it('converts display rate back to stored rate with inversion when left !== from', () => {
    expect(rateFromDisplay(7.2239, 'USD', 'CNY', 'USD')).toBe(0.13842938);
    expect(rateFromDisplay(3600, 'CNY', 'CNY', 'VND')).toBe(3600);
    expect(rateFromDisplay(1.5, 'EUR', 'EUR', 'USD')).toBe(1.5);
  });
});
