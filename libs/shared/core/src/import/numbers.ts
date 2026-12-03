import { CURRENCIES, CURRENCY_CODES, isCurrencyCode } from '../currency';

export type NumberStyle = 'vi' | 'en' | 'auto';

export type ParseAmountResult =
  | { ok: true; minor: number; negative: boolean }
  | { ok: false; reason: 'empty' | 'not_number' | 'too_many_decimals' };

const EXTRA_CURRENCY_TOKENS = ['vnđ', 'đ', 'us$', 'au$'];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const CURRENCY_TOKENS: string[] = Array.from(
  new Set([
    ...CURRENCY_CODES,
    ...Object.values(CURRENCIES).map((info) => info.symbol),
    ...EXTRA_CURRENCY_TOKENS,
  ]),
).sort((a, b) => b.length - a.length);

const CURRENCY_PREFIX_RE = new RegExp(
  `^(?:${CURRENCY_TOKENS.map(escapeRegex).join('|')})(?=[\\s\\d+-.,]|$)`,
  'i',
);
const CURRENCY_SUFFIX_RE = new RegExp(
  `(?:^|[\\s\\d])${''}(${CURRENCY_TOKENS.map(escapeRegex).join('|')})$`,
  'i',
);

function getCurrencyDecimals(currency: string): 0 | 2 {
  const upper = currency.trim().toUpperCase();
  return isCurrencyCode(upper) ? CURRENCIES[upper].decimals : 2;
}

function stripLeadingCurrency(s: string, extraToken?: string): string {
  if (extraToken) {
    const extraRe = new RegExp(`^${escapeRegex(extraToken)}(?=[\\s\\d+-.,]|$)`, 'i');
    const m = extraRe.exec(s);
    if (m) return s.slice(m[0].length).trim();
  }
  const m = CURRENCY_PREFIX_RE.exec(s);
  return m ? s.slice(m[0].length).trim() : s;
}

function stripTrailingCurrency(s: string, extraToken?: string): string {
  if (extraToken) {
    const extraRe = new RegExp(`(${escapeRegex(extraToken)})$`, 'i');
    const m = extraRe.exec(s);
    if (m && (m.index === 0 || /[\s\d.,]/.test(s[m.index - 1] ?? ''))) {
      return s.slice(0, m.index).trim();
    }
  }
  const m = CURRENCY_SUFFIX_RE.exec(s);
  if (!m) return s;
  const token = m[1] ?? '';
  return s.slice(0, s.length - token.length).trim();
}

function cleanNumberString(raw: string, currency: string): { body: string; negative: boolean } | null {
  let s = raw.replace(/\u00A0/g, ' ').trim();
  if (!s) return null;

  let negative = false;
  let hasSign = false;

  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    hasSign = true;
    s = s.slice(1, -1).trim();
  }

  const extraToken = currency.trim() || undefined;

  if (!hasSign && (s.startsWith('-') || s.startsWith('+'))) {
    negative = s.startsWith('-');
    hasSign = true;
    s = s.slice(1).trim();
  }

  s = stripLeadingCurrency(s, extraToken);

  if (!hasSign && (s.startsWith('-') || s.startsWith('+'))) {
    negative = s.startsWith('-');
    hasSign = true;
    s = s.slice(1).trim();
  }

  s = stripTrailingCurrency(s, extraToken);

  if (!hasSign && (s.endsWith('-') || s.endsWith('+'))) {
    negative = s.endsWith('-');
    hasSign = true;
    s = s.slice(0, -1).trim();
  }

  return { body: s, negative };
}

function extractParts(
  body: string,
  style: NumberStyle,
  decimals: 0 | 2,
): { whole: string; frac: string } | null {
  // Allow space-grouped thousands like "1 245 000" or "1 245 000,50".
  const normalized = /^\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/.test(body) ? body.replace(/ /g, '') : body;

  if (!/^\d+(?:[.,]\d+)*$/.test(normalized)) return null;

  const hasDot = normalized.includes('.');
  const hasComma = normalized.includes(',');

  if (!hasDot && !hasComma) {
    return { whole: normalized, frac: '' };
  }

  let effectiveStyle: 'vi' | 'en';
  if (style === 'vi' || style === 'en') {
    effectiveStyle = style;
  } else if (hasDot && hasComma) {
    effectiveStyle = normalized.lastIndexOf('.') > normalized.lastIndexOf(',') ? 'en' : 'vi';
  } else if (hasDot) {
    const dotCount = normalized.split('.').length - 1;
    if (dotCount > 1) {
      effectiveStyle = 'vi';
    } else {
      const [left = '', right = ''] = normalized.split('.');
      effectiveStyle =
        right.length === 3 && decimals === 0 && left.length <= 3 && !left.startsWith('0')
          ? 'vi'
          : 'en';
    }
  } else {
    const commaCount = normalized.split(',').length - 1;
    if (commaCount > 1) {
      effectiveStyle = 'en';
    } else {
      const [left = '', right = ''] = normalized.split(',');
      effectiveStyle =
        right.length === 3 && left.length <= 3 && !left.startsWith('0') ? 'en' : 'vi';
    }
  }

  if (effectiveStyle === 'vi') {
    const parts = normalized.split(',');
    if (parts.length > 2) return null;
    const [intPart = '', frac = ''] = parts;
    if (intPart.includes('.') && !/^\d{1,3}(?:\.\d{3})+$/.test(intPart)) return null;
    return { whole: intPart.replace(/\./g, ''), frac };
  }

  const parts = normalized.split('.');
  if (parts.length > 2) return null;
  const [intPart = '', frac = ''] = parts;
  if (intPart.includes(',') && !/^\d{1,3}(?:,\d{3})+$/.test(intPart)) return null;
  return { whole: intPart.replace(/,/g, ''), frac };
}

export function parseAmount(
  raw: string | number,
  currency: string,
  style: NumberStyle = 'auto',
): ParseAmountResult {
  const decimals = getCurrencyDecimals(currency);

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { ok: false, reason: 'not_number' };
    const negative = raw < 0;
    const abs = Math.abs(raw);
    const scale = 10 ** decimals;
    const scaled = abs * scale;
    const rounded = Math.round(scaled);
    if (Math.abs(scaled - rounded) > 1e-6) {
      return { ok: false, reason: 'too_many_decimals' };
    }
    if (!Number.isSafeInteger(rounded)) return { ok: false, reason: 'not_number' };
    return { ok: true, minor: rounded, negative: rounded === 0 ? false : negative };
  }

  if (raw.replace(/\u00A0/g, ' ').trim() === '') {
    return { ok: false, reason: 'empty' };
  }

  const cleaned = cleanNumberString(raw, currency);
  if (!cleaned) return { ok: false, reason: 'empty' };

  const parts = extractParts(cleaned.body, style, decimals);
  if (!parts) return { ok: false, reason: 'not_number' };

  const significantFrac = parts.frac.replace(/0+$/, '');
  if (significantFrac.length > decimals) {
    return { ok: false, reason: 'too_many_decimals' };
  }

  const fracMinor =
    decimals === 0 ? 0 : Number(parts.frac.slice(0, decimals).padEnd(decimals, '0') || '0');
  const minor = Number(parts.whole) * 10 ** decimals + fracMinor;
  if (!Number.isSafeInteger(minor)) return { ok: false, reason: 'not_number' };

  return {
    ok: true,
    minor,
    negative: minor === 0 ? false : cleaned.negative,
  };
}

export function detectNumberStyle(samples: string[]): 'vi' | 'en' {
  let viScore = 0;
  let enScore = 0;

  for (const sample of samples) {
    const cleaned = cleanNumberString(sample, '');
    if (!cleaned) continue;
    const body = cleaned.body.replace(/ /g, '');

    if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)$/.test(body)) {
      viScore += 3;
    } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)$/.test(body)) {
      enScore += 3;
    } else if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(body)) {
      viScore += 2;
    } else if (/^\d{1,3}(?:,\d{3}){2,}$/.test(body)) {
      enScore += 2;
    } else if (/^\d+\.\d{1,2}$/.test(body)) {
      enScore += 2;
    } else if (/^\d+,\d{1,2}$/.test(body)) {
      viScore += 2;
    } else if (/^\d{1,3}\.\d{3}$/.test(body)) {
      viScore += 1;
    } else if (/^\d{1,3},\d{3}$/.test(body)) {
      enScore += 1;
    }
  }

  return enScore > viScore ? 'en' : 'vi';
}
