import { describe, expect, it } from 'vitest';
import { detectNumberStyle, parseAmount } from '../src/import/numbers';

describe('parseAmount', () => {
  it('parses Vietnamese thousands-dot format', () => {
    expect(parseAmount('1.245.000', 'VND', 'vi')).toEqual({
      ok: true,
      minor: 1245000,
      negative: false,
    });
  });

  it('parses English comma-thousands dot-decimal format for USD', () => {
    expect(parseAmount('1,245,000.50', 'USD', 'en')).toEqual({
      ok: true,
      minor: 124500050,
      negative: false,
    });
  });

  it('rejects too many decimals for 0-decimal currency', () => {
    expect(parseAmount('1,245,000.50', 'VND', 'en')).toEqual({
      ok: false,
      reason: 'too_many_decimals',
    });
  });

  it('parses negative sign with currency symbol', () => {
    expect(parseAmount('-120.000 ₫', 'VND', 'vi')).toEqual({
      ok: true,
      minor: 120000,
      negative: true,
    });
  });

  it('parses accounting parentheses as negative', () => {
    expect(parseAmount('(85.000)', 'VND', 'vi')).toEqual({
      ok: true,
      minor: 85000,
      negative: true,
    });
  });

  it('parses VND currency suffixes and USD prefix', () => {
    expect(parseAmount('85.000đ', 'VND', 'vi')).toEqual({
      ok: true,
      minor: 85000,
      negative: false,
    });
    expect(parseAmount('85.000 VND', 'VND', 'vi')).toEqual({
      ok: true,
      minor: 85000,
      negative: false,
    });
    expect(parseAmount('$5.99', 'USD', 'en')).toEqual({
      ok: true,
      minor: 599,
      negative: false,
    });
  });

  it('parses numeric inputs in currency minor units', () => {
    expect(parseAmount(5, 'USD')).toEqual({
      ok: true,
      minor: 500,
      negative: false,
    });
    expect(parseAmount(1245000, 'VND')).toEqual({
      ok: true,
      minor: 1245000,
      negative: false,
    });
  });

  it('handles empty and non-numeric strings', () => {
    expect(parseAmount('', 'VND')).toEqual({ ok: false, reason: 'empty' });
    expect(parseAmount('   ', 'VND')).toEqual({ ok: false, reason: 'empty' });
    expect(parseAmount('abc', 'VND')).toEqual({ ok: false, reason: 'not_number' });
  });

  it('supports auto number style', () => {
    expect(parseAmount('1.245.000', 'VND')).toEqual({
      ok: true,
      minor: 1245000,
      negative: false,
    });
    expect(parseAmount('1,245,000.50', 'USD')).toEqual({
      ok: true,
      minor: 124500050,
      negative: false,
    });
    expect(parseAmount('-$5.99', 'USD')).toEqual({
      ok: true,
      minor: 599,
      negative: true,
    });
  });
});

describe('detectNumberStyle', () => {
  it('detects vi style', () => {
    expect(detectNumberStyle(['1.245.000', '28.000'])).toBe('vi');
  });

  it('detects en style', () => {
    expect(detectNumberStyle(['1,245,000.50', '5.99'])).toBe('en');
  });

  it('defaults to vi when ambiguous or plain integers', () => {
    expect(detectNumberStyle(['120000'])).toBe('vi');
    expect(detectNumberStyle([])).toBe('vi');
  });
});
