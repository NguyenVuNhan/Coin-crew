import { describe, expect, it } from 'vitest';
import { formatMoney, formatMoneyCode } from '../src/currency';

describe('formatMoneyCode', () => {
  it('names a foreign currency by its ISO code, so CNY and JPY never both read ¥', () => {
    expect(formatMoneyCode(6167, 'CNY')).toBe('61,67 CNY');
    expect(formatMoneyCode(1200, 'USD')).toBe('12,00 USD');
    expect(formatMoneyCode(1200, 'JPY')).toBe('1.200 JPY');
    expect(formatMoneyCode(123456789, 'USDT')).toBe('1.234.567,89 USDT');
  });

  it('keeps the sign', () => {
    expect(formatMoneyCode(-6167, 'CNY')).toBe('-61,67 CNY');
  });

  it('leaves VND as "668.450₫"', () => {
    expect(formatMoneyCode(668450, 'VND')).toBe('668.450₫');
    expect(formatMoneyCode(668450, 'VND')).toBe(formatMoney(668450, 'VND'));
  });
});
