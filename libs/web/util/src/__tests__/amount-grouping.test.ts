import { describe, expect, it } from 'vitest';
import type { CurrencyCode } from '@cc/core';
import { caretAfterGrouping, groupAmountInput, isPlainAmountText, regroupForCurrency } from '../amountInput';

/** Types the keys one by one at the end; `<` is Backspace. */
function type(keys: string, currency: CurrencyCode = 'VND', start = ''): string {
  return [...keys].reduce(
    (text, key) => groupAmountInput(key === '<' ? text.slice(0, -1) : text + key, text, currency),
    start,
  );
}

describe('groupAmountInput', () => {
  it.each([
    ['200', '200'],
    ['2000000', '2.000.000'],
    ['-500000', '-500.000'],
    ['0500', '500'],
    ['2.000.000', '2.000.000'],
    ['2000000<', '200.000'],
    ['2000<', '200'],
  ])('groups typed digits: %s -> %s', (keys, shown) => {
    expect(type(keys)).toBe(shown);
  });

  it.each([
    ['50k', '50k'],
    ['1,5tr', '1,5tr'],
    ['1.5tr', '1.5tr'],
    ['0.5tr', '0.5tr'],
    ['1000000k', '1000000k'],
    ['1200k<', '1.200'],
  ])('keeps shorthand meaning the same amount: %s -> %s', (keys, shown) => {
    expect(type(keys)).toBe(shown);
  });

  it('leaves currencies with cents alone, where a dot can be the decimal mark', () => {
    expect(type('1234.56', 'USD')).toBe('1234.56');
  });

  it('puts a deleted dot back', () => {
    expect(groupAmountInput('2000.000', '2.000.000', 'VND')).toBe('2.000.000');
  });
});

describe('caretAfterGrouping', () => {
  it('keeps the caret beside the digit just typed', () => {
    // a 5 typed after the leading 2
    expect(caretAfterGrouping('25.000.000', 2, '25.000.000')).toBe(2);
    expect(caretAfterGrouping('2000000', 7, '2.000.000')).toBe(9);
  });

  it('steps over a dot that was put back, so the next Backspace removes a digit', () => {
    expect(caretAfterGrouping('2000.000', 1, '2.000.000')).toBe(1);
  });
});

describe('isPlainAmountText', () => {
  it.each(['200', '2.000.000', '-500.000', '12.05', '1.234,56'])('%s is a plain number', (text) => {
    expect(isPlainAmountText(text)).toBe(true);
  });
  it.each(['50k', '1,5tr', ''])('%s is not', (text) => {
    expect(isPlainAmountText(text)).toBe(false);
  });
});

describe('regroupForCurrency', () => {
  it('drops the dots for a cents currency and adds them for a whole one', () => {
    expect(regroupForCurrency('2.000', 'VND', 'USD')).toBe('2000');
    expect(regroupForCurrency('2000', 'USD', 'VND')).toBe('2.000');
    expect(regroupForCurrency('12.05', 'USD', 'VND')).toBe('12.05');
  });
});
