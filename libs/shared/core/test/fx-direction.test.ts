import { describe, expect, it } from 'vitest';
import { CURRENCY_CODES } from '../src/currency';
import { APPROX_UNITS_PER_USD, fxDisplayLeft, fxRateDisplay } from '../src/fx';

describe('stable FX display direction', () => {
  it('covers every supported currency code in APPROX_UNITS_PER_USD', () => {
    for (const code of CURRENCY_CODES) {
      expect(APPROX_UNITS_PER_USD[code]).toBeGreaterThan(0);
    }
    expect(APPROX_UNITS_PER_USD.USDT).toBe(1);
    expect(APPROX_UNITS_PER_USD.USDC).toBe(1);
    expect(APPROX_UNITS_PER_USD.DAI).toBe(1);
    expect(APPROX_UNITS_PER_USD.EURC).toBeCloseTo(APPROX_UNITS_PER_USD.EUR!, 2);
  });

  it('picks the stronger currency (fewer units per USD) on the left via fxDisplayLeft', () => {
    expect(fxDisplayLeft('CNY', 'USD')).toBe('USD');
    expect(fxDisplayLeft('USD', 'CNY')).toBe('USD');
    expect(fxDisplayLeft('VND', 'USD')).toBe('USD');
    expect(fxDisplayLeft('JPY', 'EUR')).toBe('EUR');
    expect(fxDisplayLeft('EUR', 'USD')).toBe('EUR');
  });

  it('keeps fxRateDisplay direction stable for CNY→USD regardless of whether rate is < 1 or > 1', () => {
    const normal = fxRateDisplay(0.13843, 'CNY', 'USD');
    expect(normal).toEqual({
      left: 'USD',
      right: 'CNY',
      value: 7.2239,
      text: '7,2239',
    });

    const flipped = fxRateDisplay(7.2239, 'CNY', 'USD');
    expect(flipped).toEqual({
      left: 'USD',
      right: 'CNY',
      value: 0.1384,
      text: '0,1384',
    });
  });

  it('keeps VND target direction unchanged (1 <from> = …₫)', () => {
    const vnd = fxRateDisplay(3600, 'CNY', 'VND');
    expect(vnd.left).toBe('CNY');
    expect(vnd.right).toBe('VND');
  });
});
