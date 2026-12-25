import { CURRENCIES, type CurrencyCode } from '@cc/core';

const OPERATOR_SPLIT_RE = /([+\-\u2212])/;

function parseTermMinor(term: string, decimals: 0 | 2): number | null {
  if (decimals === 0) {
    if (!/^\d+$/.test(term)) return null;
    const value = Number(term);
    return Number.isSafeInteger(value) ? value : null;
  }

  const match = /^(\d+)(?:,(\d{1,2}))?$/.exec(term);
  if (!match) return null;
  const whole = Number(match[1]);
  const frac = Number((match[2] ?? '').padEnd(2, '0'));
  const minor = whole * 100 + frac;
  return Number.isSafeInteger(minor) ? minor : null;
}

/**
 * Evaluates a keypad amount expression (e.g. '120000+35000' or '10,00−2,50')
 * into minor units (VND whole đồng; USD/USDT cents), or null if invalid, <= 0, or above max.
 */
export function evaluateAmountExpression(expr: string, code: CurrencyCode): number | null {
  if (!expr) return null;

  const info = CURRENCIES[code];
  const parts = expr.split(OPERATOR_SPLIT_RE);
  if (parts.length % 2 === 0) return null;

  const first = parseTermMinor(parts[0] ?? '', info.decimals);
  if (first === null) return null;

  let total = first;
  for (let i = 1; i < parts.length; i += 2) {
    const op = parts[i];
    const rhs = parseTermMinor(parts[i + 1] ?? '', info.decimals);
    if (rhs === null) return null;

    total = op === '+' ? total + rhs : total - rhs;
    if (!Number.isSafeInteger(total)) return null;
  }

  if (total <= 0 || total > info.max) return null;
  return total;
}

/**
 * Returns up to 3 scaled amount suggestions in minor units when expr is a single
 * positive integer with no operator and no decimal mark.
 */
export function amountSuggestions(expr: string, code: CurrencyCode): number[] {
  if (!/^\d+$/.test(expr)) return [];

  const typed = Number(expr);
  if (!Number.isSafeInteger(typed) || typed <= 0) return [];

  const { decimals, max } = CURRENCIES[code];
  // Only small typed numbers look like a dropped "000"; big ones would offer absurd tỷ values.
  if (typed >= (decimals === 0 ? 1000 : 100)) return [];
  const multipliers = decimals === 0 ? [1_000, 10_000, 100_000] : [100, 1_000];

  const results: number[] = [];
  for (const mult of multipliers) {
    const scaled = typed * mult;
    if (Number.isSafeInteger(scaled) && scaled !== typed && scaled <= max) {
      results.push(scaled);
    }
  }

  return results.slice(0, 3);
}

/** Formats a minor-unit amount back into keypad input form. */
export function formatKeypadValue(minor: number, code: CurrencyCode): string {
  if (CURRENCIES[code].decimals === 0) {
    return String(Math.trunc(minor));
  }
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${whole},${frac}`;
}

export function applyKeypadDigit(value: string, digit: string): string {
  return value + digit;
}

export function applyKeypadTripleZero(value: string): string {
  const currentTerm = value.split(OPERATOR_SPLIT_RE).pop() ?? '';
  if (currentTerm.length === 0 || currentTerm === '0' || currentTerm.includes(',')) {
    return value;
  }
  return value + '000';
}

export function applyKeypadOperator(value: string, op: '+' | '−'): string {
  if (value.length === 0) return value;
  const last = value.slice(-1);
  if (last === '+' || last === '-' || last === '−' || last === ',') {
    return value;
  }
  return value + op;
}

export function applyKeypadComma(value: string, code: CurrencyCode): string {
  if (CURRENCIES[code].decimals === 0) return value;
  const currentTerm = value.split(OPERATOR_SPLIT_RE).pop() ?? '';
  if (currentTerm.includes(',')) return value;
  if (currentTerm.length === 0) return value + '0,';
  return value + ',';
}

/** A stored amount as plain field text: `''` for zero, `1234` for VND, `12.05` for cents currencies. */
export function formatMinorInput(minor: number, currency: CurrencyCode): string {
  const abs = Math.abs(Math.trunc(minor));
  if (abs === 0) return '';
  const sign = minor < 0 ? '-' : '';
  if (CURRENCIES[currency].decimals === 0) return `${sign}${abs}`;
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return frac === 0 ? `${sign}${whole}` : `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}

const GROUPED_RE = /^[-\u2212]?\d{1,3}(?:\.\d{3})+$/;

function groupDigits(text: string): string {
  return text
    .replace(/\./g, '')
    .replace(/^([-\u2212]?)0+(?=\d)/, '$1')
    .replace(/\B(?=(\d{3})+$)/g, '.');
}

/**
 * Free-text amount fields: groups a plain number as it is typed (`2000000` -> `2.000.000`).
 * Shorthand such as `1.5tr` stays as typed, so its dot is never taken for a thousands dot.
 * `previous` tells a dot we added (`2.000` -> `2.00`) from one the person typed (`1.` -> `1.5`).
 */
export function groupAmountInput(next: string, previous: string, code: CurrencyCode): string {
  if (CURRENCIES[code].decimals > 0) return next;
  if (/^[-\u2212]?\d+$/.test(next)) return groupDigits(next);
  if (!GROUPED_RE.test(previous) || GROUPED_RE.test(next)) return next;

  if (/^[-\u2212]?[\d.]+$/.test(next)) {
    const singleEdit = Math.abs(next.length - previous.length) === 1;
    return singleEdit && next !== `${previous}.` ? groupDigits(next) : next;
  }
  // A suffix after a grouped number: `1.000.000k` does not parse, `1000000k` does.
  const suffix = next.startsWith(previous) ? next.slice(previous.length) : '';
  return /^[\skt]/i.test(suffix) ? previous.replace(/\./g, '') + suffix : next;
}

/** Where the caret goes after grouping: the same digits stay on its right, and it sits before a dot, not after. */
export function caretAfterGrouping(raw: string, caret: number, grouped: string): number {
  let digitsRight = raw.slice(caret).replace(/\D/g, '').length;
  let position = grouped.length;
  while (digitsRight > 0 && position > 0) {
    position -= 1;
    if (/\d/.test(grouped.charAt(position))) digitsRight -= 1;
  }
  return grouped.charAt(position - 1) === '.' ? position - 1 : position;
}

/** True for a number written out in full, which needs no preview; false for shorthand (`50k`, `1,5tr`). */
export function isPlainAmountText(text: string): boolean {
  return /^[-\u2212]?\s*\d[\d.,\s]*$/.test(text.trim());
}

/** Moves a typed amount to another currency: thousands dots only stay where a dot can't be a decimal mark. */
export function regroupForCurrency(text: string, from: CurrencyCode, to: CurrencyCode): string {
  const plain = CURRENCIES[from].decimals === 0 && GROUPED_RE.test(text) ? text.replace(/\./g, '') : text;
  return groupAmountInput(plain, '', to);
}
