import type { CurrencyCode, SplitMode } from '@cc/core';
import { CURRENCIES, parseMoney, parseVnd, formatVnd } from '@cc/core';

/** Money text in the box's currency to minor units; VND keeps its `k` / `tr` shorthand. */
const parseAmount = (s: string, currency: CurrencyCode): number | null =>
  currency === 'VND' ? parseVnd(s) : parseMoney(s, currency);

export function toEntryValue(mode: SplitMode, display: string, currency: CurrencyCode = 'VND'): number | null {
  switch (mode) {
    case 'equal':
      return 1;

    case 'amounts': {
      const s = display.trim();
      if (s === '' || s === '0') return 0;
      return parseAmount(s, currency);
    }

    case 'adjust': {
      const s = display.trim();
      let sign = 1;
      let rest = s;
      if (s.startsWith('+')) {
        sign = 1;
        rest = s.slice(1).trim();
      } else if (s.startsWith('-')) {
        sign = -1;
        rest = s.slice(1).trim();
      }
      if (rest === '' || rest === '0') return 0;
      const parsed = parseAmount(rest, currency);
      if (parsed === null) return null;
      return sign * parsed;
    }

    case 'percent':
    case 'shares': {
      const s = display.trim();
      if (!/^\d+([.,]\d{1,2})?$/.test(s)) return null;
      const normalised = s.replace(',', '.');
      return Math.round(Number(normalised) * 100);
    }
  }
}

/**
 * What one split box means. A blank exact-amount or percent box is automatic (`value: null`: it shares what the typed
 * boxes leave); a blank shares box is one share and a blank adjustment none. `ok: false` is text that doesn't parse.
 */
export function readSplitInput(
  mode: SplitMode,
  text: string,
  currency: CurrencyCode = 'VND',
): { ok: true; value: number | null } | { ok: false } {
  if (text.trim() === '') {
    switch (mode) {
      case 'amounts':
      case 'percent':
        return { ok: true, value: null };
      case 'shares':
        return { ok: true, value: 100 };
      case 'adjust':
        return { ok: true, value: 0 };
      case 'equal':
        return { ok: true, value: 1 };
    }
  }
  const value = toEntryValue(mode, text, currency);
  return value === null ? { ok: false } : { ok: true, value };
}

export function fromEntryValue(mode: SplitMode, value: number | null, currency: CurrencyCode = 'VND'): string {
  if (value === null) return '';
  switch (mode) {
    case 'equal':
      return '';

    case 'percent':
    case 'shares': {
      const whole = Math.trunc(value / 100);
      const frac = Math.abs(value % 100);
      if (frac === 0) return `${whole}`;
      if (frac % 10 === 0) return `${whole}.${frac / 10}`;
      return `${whole}.${String(frac).padStart(2, '0')}`;
    }

    case 'amounts':
    case 'adjust': {
      if (currency === 'VND') return formatVnd(value).replace(/₫$/, '');
      return formatMinor(value, currency);
    }
  }
}

function formatMinor(value: number, currency: CurrencyCode): string {
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  const group = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (CURRENCIES[currency].decimals === 0) return `${sign}${group(abs)}`;
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return frac === 0 ? `${sign}${group(whole)}` : `${sign}${group(whole)},${String(frac).padStart(2, '0')}`;
}
