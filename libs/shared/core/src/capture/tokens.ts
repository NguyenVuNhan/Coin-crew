import { CURRENCIES, CURRENCY_CODES, isCurrencyCode } from '../currency';

export type CaptureTokenType =
  | 'WORD'
  | 'SEP'
  | 'MONEY'
  | 'INT'
  | 'ACCOUNT'
  | 'DATE'
  | 'TIME'
  | 'TEXT';

export interface CaptureMoney {
  value: number;
  currency: string | null;
  sign: -1 | 0 | 1;
  decimals: boolean;
}

export interface CaptureToken {
  type: CaptureTokenType;
  text: string;
  folded: string;
  money?: CaptureMoney;
  date?: string;
  time?: string;
}

/**
 * Lower-case, strip combining diacritics, and map đ/Đ → d.
 */
export function foldVi(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

const DATE_TIME_SEMI_RE =
  /(\d{1,2}[/-]\d{1,2}[/-]\d{2,4});(\d{1,2}:\d{2}(?::\d{2})?)/g;
const TIME_DATE_SEMI_RE =
  /(\d{1,2}:\d{2}(?::\d{2})?);(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/g;
const TRAILING_HOTLINE_RE = /(?:\.\s*|\s+)LH\s+\d.*$/i;

/**
 * Normalise raw capture notification text (title + body):
 * - join non-empty title and body with '\n'
 * - NFC Unicode normalisation
 * - replace NBSP (U+00A0), narrow NBSP (U+202F), figure space (U+2007) with ASCII space
 * - split ';' between a date and a time
 * - drop known footer noise (lines starting 'LH ', trailing hotline 'LH <digits>...', and '║ ...')
 * - collapse runs of horizontal whitespace and trim each line
 */
export function normaliseCaptureText(title: string | null, body: string): string {
  const joined =
    title !== null && title.trim().length > 0 ? `${title}\n${body}` : body;

  const normalised = joined
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00A0\u202F\u2007]/g, ' ')
    .replace(DATE_TIME_SEMI_RE, '$1 $2')
    .replace(TIME_DATE_SEMI_RE, '$1 $2');

  const lines: string[] = [];
  for (const rawLine of normalised.split('\n')) {
    const cleaned = rawLine
      .replace(/\s*║.*$/, '')
      .replace(TRAILING_HOTLINE_RE, '')
      .replace(/[ \t]+/g, ' ')
      .trim();
    if (cleaned.length === 0) continue;
    if (/^LH\s+/i.test(cleaned)) continue;
    lines.push(cleaned);
  }

  return lines.join('\n');
}

const CURRENCY_CODE_SET = new Set<string>(CURRENCY_CODES);

const SYMBOL_TO_CURRENCY: Record<string, string> = {
  'đ': 'VND',
  'Đ': 'VND',
  '₫': 'VND',
  '$': 'USD',
  'US$': 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '¥': 'JPY',
  '₩': 'KRW',
  '฿': 'THB',
};

function resolveCurrency(raw: string): string | null {
  const direct = SYMBOL_TO_CURRENCY[raw];
  if (direct !== undefined) return direct;
  const upper = raw.toUpperCase();
  if (upper === 'VNĐ' || upper === 'VND') return 'VND';
  if (CURRENCY_CODE_SET.has(upper)) return upper;
  return null;
}

function currencyDecimals(code: string | null): 0 | 2 {
  if (code !== null && isCurrencyCode(code)) {
    return CURRENCIES[code].decimals;
  }
  return 0;
}

const ISO_CODES_PATTERN = [...CURRENCY_CODES, 'VNĐ', 'vnd', 'vnđ']
  .sort((a, b) => b.length - a.length)
  .join('|');

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})(?![\dA-Za-zÀ-ỹ])/;
const DMY_DATE_RE = /^(\d{1,2})([/-])(\d{1,2})\2(\d{2,4})(?![\dA-Za-zÀ-ỹ])/;
const TIME_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?![\dA-Za-zÀ-ỹ:])/;

// Masked account/card numbers (unconditional)
const MASKED_ACCOUNT_RE =
  /^(?:•{2,}\s*\d{4}|\d{2,6}(?:\*{2,}|[xX]{2,}|\.{3})\d{3,6}|(?:\*{2,}|[xX]{2,})\d{4,8}|\d{4,8}\.{3})(?![\dA-Za-zÀ-ỹ])/;

// Unmasked account/card digit run when preceded by an account cue
const UNMASKED_ACCOUNT_RE =
  /^(\d{6,20}(?:\(VND\)|VND)?)(?![\dA-Za-zÀ-ỹ.,])/;

// Currency before number: e.g. "- VND 45,000", "+VND 2,000,000", "VND 2,345,000", "$12.50"
const MONEY_PREFIX_RE = new RegExp(
  `^([+-])?\\s*(${ISO_CODES_PATTERN}|US\\$|₫|\\$|€|£|¥|₩|฿)(?:\\s+|(?=\\d))(\\d{1,3}(?:,\\d{3})+\\.\\d{2}|\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d{1,3}(?:,\\d{3})+|\\d{1,3}(?:\\.\\d{3})+|\\d+[.,]\\d{2}|\\d+)(?![\\dA-Za-zÀ-ỹ/:-])`,
);

// Number with spaced currency after: e.g. "-50 000 VND", "7.30 USD", "1,234,567.00 VND", "+1 VND", "10.000 đ"
const MONEY_SUFFIX_SPACED_RE = new RegExp(
  `^([+-])?\\s*(\\d{1,3}(?:,\\d{3})+\\.\\d{2}|\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d{1,3}(?:,\\d{3})+|\\d{1,3}(?:\\.\\d{3})+|\\d{1,3}(?: \\d{3})+|\\d+[.,]\\d{2}|\\d+)\\s+(${ISO_CODES_PATTERN}|đ|Đ|₫|€|£|¥|₩|฿)(?![\\dA-Za-zÀ-ỹ])`,
);

// Number with glued currency after: e.g. "-85,000VND", "75.000đ", "- 55.000VND", "7.30USD"
// Rejects ungrouped unsigned letter-code runs like "023901788VND" (handled in code below).
const MONEY_SUFFIX_GLUED_RE = new RegExp(
  `^([+-])?\\s*(\\d{1,3}(?:,\\d{3})+\\.\\d{2}|\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d{1,3}(?:,\\d{3})+|\\d{1,3}(?:\\.\\d{3})+|\\d+[.,]\\d{2}|\\d+)(${ISO_CODES_PATTERN}|đ|Đ|₫|€|£|¥|₩|฿)(?![\\dA-Za-zÀ-ỹ])`,
);

const SPACED_CURRENCY_AFTER_RE = new RegExp(
  `^\\s+(?:${ISO_CODES_PATTERN}|đ|Đ|₫)(?![\\dA-Za-zÀ-ỹ])`,
);

// Signed grouped number without currency: e.g. "+ 1,247,272", "- 175,000", "+2,500,000"
const MONEY_SIGNED_GROUPED_RE =
  /^([+-])\s*(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d{1,3}(?:\.\d{3})+(?:,\d{2})?)(?![\dA-Za-zÀ-ỹ/:-])/;

// Unsigned number without currency when preceded by an amount/balance cue
const MONEY_CUED_RE =
  /^(\d{1,3}(?:,\d{3})+(?:\.\d{2})?|\d{1,3}(?:\.\d{3})+(?:,\d{2})?|\d+[.,]\d{2}|\d+)(?![\dA-Za-zÀ-ỹ/:-])/;

const PLAIN_INT_RE = /^\d+(?![\dA-Za-zÀ-ỹ])/;

const ACCOUNT_SINGLE_CUES = new Set([
  'tk',
  'stk',
  'account',
  'accounts',
  'acct',
  'the',
  'card',
  'tktt',
]);

const ACCOUNT_PAIR_CUES = new Set([
  'tai khoan',
  'so tk',
  'so the',
  'thanh toan',
]);

const MONEY_SINGLE_CUES = new Set([
  'gd',
  'ps',
  'giatri',
  'amount',
  'charged',
  'sd',
  'sdc',
  'sdkd',
  'balance',
  'giam',
  'fee',
]);

const MONEY_PAIR_CUES = new Set([
  'phat sinh',
  'so tien',
  'giao dich',
  'gia tri',
  'thay doi',
  'thanh toan',
  'da nhan',
  'vua nhan',
  'nhan duoc',
  'da chuyen',
  'vua chuyen',
  'ghi co',
  'ghi no',
  'so du',
  'du cuoi',
  'hien tai',
  'kha dung',
  'du vi',
  'ending balance',
  'spent',
  'chi tieu',
  'tien gd',
]);

function stripColon(s: string): string {
  return s.endsWith(':') ? s.slice(0, -1) : s;
}

function recentWords(tokens: CaptureToken[], count: number): string[] {
  const out: string[] = [];
  for (let i = tokens.length - 1; i >= 0 && out.length < count; i--) {
    const tok = tokens[i];
    if (!tok || tok.type === 'SEP') break;
    if (tok.type === 'WORD') {
      out.unshift(stripColon(tok.folded));
    } else {
      break;
    }
  }
  return out;
}

function hasAccountCue(tokens: CaptureToken[]): boolean {
  const words = recentWords(tokens, 3);
  if (words.length === 0) return false;
  const last = words[words.length - 1] ?? '';
  const prev = words.length >= 2 ? (words[words.length - 2] ?? '') : '';
  const prev2 = words.length >= 3 ? (words[words.length - 3] ?? '') : '';

  if (ACCOUNT_SINGLE_CUES.has(last)) return true;
  if (prev && ACCOUNT_SINGLE_CUES.has(prev)) {
    // e.g. "TK VCB 0011001234567" or "The VCB Visa ..."
    return true;
  }
  if (prev && ACCOUNT_PAIR_CUES.has(`${prev} ${last}`)) return true;
  if (prev2 && prev && ACCOUNT_PAIR_CUES.has(`${prev2} ${prev}`)) return true;
  return false;
}

function hasMoneyCue(tokens: CaptureToken[]): boolean {
  const words = recentWords(tokens, 2);
  if (words.length === 0) return false;
  const last = words[words.length - 1] ?? '';
  const prev = words.length >= 2 ? (words[words.length - 2] ?? '') : '';

  if (MONEY_SINGLE_CUES.has(last)) return true;
  if (prev && MONEY_PAIR_CUES.has(`${prev} ${last}`)) return true;
  return false;
}

function parseTokenNumber(
  numStr: string,
  currency: string | null,
): { value: number; decimals: boolean } | null {
  const curDec = currencyDecimals(currency);

  // 1. Comma thousands + dot 2-digit decimals: 1,234,567.00
  let m = /^(\d{1,3}(?:,\d{3})+)\.(\d{2})$/.exec(numStr);
  if (m) {
    const whole = Number((m[1] ?? '').replace(/,/g, ''));
    const frac = Number(m[2] ?? '0');
    const value = curDec === 2 ? whole * 100 + frac : whole;
    if (!Number.isSafeInteger(value)) return null;
    return { value, decimals: true };
  }

  // 2. Dot thousands + comma 2-digit decimals: 1.234.567,00
  m = /^(\d{1,3}(?:\.\d{3})+),(\d{2})$/.exec(numStr);
  if (m) {
    const whole = Number((m[1] ?? '').replace(/\./g, ''));
    const frac = Number(m[2] ?? '0');
    const value = curDec === 2 ? whole * 100 + frac : whole;
    if (!Number.isSafeInteger(value)) return null;
    return { value, decimals: true };
  }

  // 3. Comma thousands (no decimals): 85,000
  if (/^\d{1,3}(?:,\d{3})+$/.test(numStr)) {
    const whole = Number(numStr.replace(/,/g, ''));
    const value = curDec === 2 ? whole * 100 : whole;
    if (!Number.isSafeInteger(value)) return null;
    return { value, decimals: false };
  }

  // 4. Dot thousands (no decimals): 65.000
  if (/^\d{1,3}(?:\.\d{3})+$/.test(numStr)) {
    const whole = Number(numStr.replace(/\./g, ''));
    const value = curDec === 2 ? whole * 100 : whole;
    if (!Number.isSafeInteger(value)) return null;
    return { value, decimals: false };
  }

  // 5. Space thousands (no decimals): 50 000
  if (/^\d{1,3}(?: \d{3})+$/.test(numStr)) {
    const whole = Number(numStr.replace(/ /g, ''));
    const value = curDec === 2 ? whole * 100 : whole;
    if (!Number.isSafeInteger(value)) return null;
    return { value, decimals: false };
  }

  // 6. Simple 2-digit decimal: 7.30 or 12,50
  m = /^(\d+)[.,](\d{2})$/.exec(numStr);
  if (m) {
    const whole = Number(m[1] ?? '0');
    const frac = Number(m[2] ?? '0');
    const value =
      curDec === 2 || currency === null ? whole * 100 + frac : whole;
    if (!Number.isSafeInteger(value)) return null;
    return { value, decimals: true };
  }

  // 7. Plain integer: 1, 50000
  if (/^\d+$/.test(numStr)) {
    const whole = Number(numStr);
    const value = curDec === 2 ? whole * 100 : whole;
    if (!Number.isSafeInteger(value)) return null;
    return { value, decimals: false };
  }

  return null;
}

function toSign(s: string | undefined): -1 | 0 | 1 {
  if (s === '-') return -1;
  if (s === '+') return 1;
  return 0;
}

function isValidDateParts(year: number, month: number, day: number): boolean {
  if (year < 1970 || year > 2199) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  return true;
}

function formatDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Tokenise a normalised bank/wallet notification into typed tokens.
 */
export function tokenizeCapture(
  text: string,
  opts?: { dateOrder?: 'dmy' | 'mdy' },
): CaptureToken[] {
  const norm = normaliseCaptureText(null, text);
  if (norm.length === 0) return [];

  const dateOrder = opts?.dateOrder ?? 'dmy';
  const tokens: CaptureToken[] = [];

  let pos = 0;
  const len = norm.length;

  while (pos < len) {
    const ch = norm[pos] ?? '';

    // Skip spaces
    if (ch === ' ' || ch === '\t') {
      pos += 1;
      continue;
    }

    // Structural separators: newline and pipe
    if (ch === '\n' || ch === '|') {
      tokens.push({ type: 'SEP', text: ch, folded: ch });
      pos += 1;
      continue;
    }

    // Skip bare punctuation separators
    if (ch === ',' || ch === ';' || ch === '.') {
      pos += 1;
      continue;
    }

    const rest = norm.slice(pos);

    // 1. DATE (ISO YYYY-MM-DD)
    const isoDate = ISO_DATE_RE.exec(rest);
    if (isoDate) {
      const y = Number(isoDate[1]);
      const m = Number(isoDate[2]);
      const d = Number(isoDate[3]);
      if (isValidDateParts(y, m, d)) {
        const raw = isoDate[0];
        tokens.push({
          type: 'DATE',
          text: raw,
          folded: raw,
          date: formatDate(y, m, d),
        });
        pos += raw.length;
        continue;
      }
    }

    // 1b. DATE (DD/MM/YYYY, DD-MM-YYYY, DD/MM/YY, or MM/DD/YYYY when dateOrder === 'mdy')
    const dmyDate = DMY_DATE_RE.exec(rest);
    if (dmyDate) {
      const p1 = Number(dmyDate[1]);
      const p2 = Number(dmyDate[3]);
      const rawYear = Number(dmyDate[4]);
      const year = (dmyDate[4]?.length ?? 4) === 2 ? 2000 + rawYear : rawYear;
      const month = dateOrder === 'mdy' ? p1 : p2;
      const day = dateOrder === 'mdy' ? p2 : p1;
      if (isValidDateParts(year, month, day)) {
        const raw = dmyDate[0];
        tokens.push({
          type: 'DATE',
          text: raw,
          folded: raw,
          date: formatDate(year, month, day),
        });
        pos += raw.length;
        continue;
      }
    }

    // 2. TIME (HH:MM or HH:MM:SS)
    const timeMatch = TIME_RE.exec(rest);
    if (timeMatch) {
      const hh = Number(timeMatch[1]);
      const mm = Number(timeMatch[2]);
      const ss = timeMatch[3] !== undefined ? Number(timeMatch[3]) : 0;
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59) {
        const raw = timeMatch[0];
        tokens.push({
          type: 'TIME',
          text: raw,
          folded: raw,
          time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
        });
        pos += raw.length;
        continue;
      }
    }

    // 3. ACCOUNT (masked patterns)
    const maskedAcc = MASKED_ACCOUNT_RE.exec(rest);
    if (maskedAcc) {
      const raw = maskedAcc[0];
      tokens.push({
        type: 'ACCOUNT',
        text: raw,
        folded: foldVi(raw),
      });
      pos += raw.length;
      continue;
    }

    // 4. ACCOUNT (unmasked digit run after an account cue)
    if (hasAccountCue(tokens)) {
      const unmaskedAcc = UNMASKED_ACCOUNT_RE.exec(rest);
      if (unmaskedAcc) {
        const raw = unmaskedAcc[0];
        // Avoid swallowing a number followed by a spaced currency (e.g. "100000 VND")
        const after = norm.slice(pos + raw.length);
        const followedBySpacedCurrency = SPACED_CURRENCY_AFTER_RE.test(after);
        if (!followedBySpacedCurrency) {
          tokens.push({
            type: 'ACCOUNT',
            text: raw,
            folded: foldVi(raw),
          });
          pos += raw.length;
          continue;
        }
      }
    }

    // 5a. MONEY: currency before number (e.g. "- VND 45,000", "+VND 2,000,000", "$12.50")
    const prefixMoney = MONEY_PREFIX_RE.exec(rest);
    if (prefixMoney) {
      const sign = toSign(prefixMoney[1]);
      const currency = resolveCurrency(prefixMoney[2] ?? '');
      const numStr = prefixMoney[3] ?? '';
      const parsed = currency !== null ? parseTokenNumber(numStr, currency) : null;
      if (parsed && currency !== null) {
        const raw = prefixMoney[0];
        tokens.push({
          type: 'MONEY',
          text: raw,
          folded: foldVi(raw),
          money: {
            value: parsed.value,
            currency,
            sign,
            decimals: parsed.decimals,
          },
        });
        pos += raw.length;
        continue;
      }
    }

    // 5b. MONEY: number with spaced currency after (e.g. "-50 000 VND", "7.30 USD", "10.000 đ")
    const spacedMoney = MONEY_SUFFIX_SPACED_RE.exec(rest);
    if (spacedMoney) {
      const sign = toSign(spacedMoney[1]);
      const numStr = spacedMoney[2] ?? '';
      const currency = resolveCurrency(spacedMoney[3] ?? '');
      const parsed = currency !== null ? parseTokenNumber(numStr, currency) : null;
      if (parsed && currency !== null) {
        const raw = spacedMoney[0];
        tokens.push({
          type: 'MONEY',
          text: raw,
          folded: foldVi(raw),
          money: {
            value: parsed.value,
            currency,
            sign,
            decimals: parsed.decimals,
          },
        });
        pos += raw.length;
        continue;
      }
    }

    // 5c. MONEY: number with glued currency after (e.g. "-85,000VND", "75.000đ")
    const gluedMoney = MONEY_SUFFIX_GLUED_RE.exec(rest);
    if (gluedMoney) {
      const signStr = gluedMoney[1];
      const numStr = gluedMoney[2] ?? '';
      const curRaw = gluedMoney[3] ?? '';
      const isGroupedOrDecimal = /[.,]/.test(numStr);
      const isSymbolCurrency = /^[đĐ₫€£¥₩฿]$/.test(curRaw);
      if (isGroupedOrDecimal || signStr !== undefined || isSymbolCurrency) {
        const currency = resolveCurrency(curRaw);
        const parsed =
          currency !== null ? parseTokenNumber(numStr, currency) : null;
        if (parsed && currency !== null) {
          const raw = gluedMoney[0];
          tokens.push({
            type: 'MONEY',
            text: raw,
            folded: foldVi(raw),
            money: {
              value: parsed.value,
              currency,
              sign: toSign(signStr),
              decimals: parsed.decimals,
            },
          });
          pos += raw.length;
          continue;
        }
      }
    }

    // 5d. MONEY: signed number with grouped thousands (no currency)
    const signedGrouped = MONEY_SIGNED_GROUPED_RE.exec(rest);
    if (signedGrouped) {
      const sign = toSign(signedGrouped[1]);
      const numStr = signedGrouped[2] ?? '';
      const parsed = parseTokenNumber(numStr, null);
      if (parsed) {
        const raw = signedGrouped[0];
        tokens.push({
          type: 'MONEY',
          text: raw,
          folded: foldVi(raw),
          money: {
            value: parsed.value,
            currency: null,
            sign,
            decimals: parsed.decimals,
          },
        });
        pos += raw.length;
        continue;
      }
    }

    // 5e. MONEY: unsigned number after an amount or balance cue (no currency)
    if (hasMoneyCue(tokens)) {
      const cuedMoney = MONEY_CUED_RE.exec(rest);
      if (cuedMoney) {
        const numStr = cuedMoney[1] ?? '';
        const parsed = parseTokenNumber(numStr, null);
        if (parsed) {
          const raw = cuedMoney[0];
          tokens.push({
            type: 'MONEY',
            text: raw,
            folded: foldVi(raw),
            money: {
              value: parsed.value,
              currency: null,
              sign: 0,
              decimals: parsed.decimals,
            },
          });
          pos += raw.length;
          continue;
        }
      }
    }

    // 6. INT: plain digits
    const intMatch = PLAIN_INT_RE.exec(rest);
    if (intMatch) {
      const raw = intMatch[0];
      tokens.push({
        type: 'INT',
        text: raw,
        folded: raw,
      });
      pos += raw.length;
      continue;
    }

    // 7. WORD: read up to whitespace, '|', or right after ':'
    const wordMatch = /^[^\s|:]+:?/.exec(rest);
    if (wordMatch && wordMatch[0].length > 0) {
      let raw = wordMatch[0];
      // Strip trailing punctuation ('.', ',', ';') while preserving internal dots/commas
      const trimmed = raw.replace(/[,;.]+$/, '');
      if (trimmed.length > 0) {
        raw = trimmed;
        tokens.push({
          type: 'WORD',
          text: raw,
          folded: foldVi(raw),
        });
      }
      pos += raw.length;
      continue;
    }

    // Fallback: consume single character (e.g. lone ':') to guarantee progress
    tokens.push({
      type: 'WORD',
      text: ch,
      folded: foldVi(ch),
    });
    pos += 1;
  }

  return tokens;
}

/**
 * Parse an explicit amount field (from the capture endpoint JSON) into
 * an integer in the currency's smallest unit.
 * Supports Vietnamese thousands separators ('85.000', '85,000', '1.234.567')
 * as well as decimal currencies ('12.50' USD -> 1250), and allows 0.
 */
export function parseAmountField(
  v: string | number,
  currency: string,
): number | null {
  const code = currency.trim().toUpperCase();
  const dec = isCurrencyCode(code) ? CURRENCIES[code].decimals : 0;
  const max = isCurrencyCode(code)
    ? CURRENCIES[code].max
    : Number.MAX_SAFE_INTEGER;

  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v) || v < 0 || v > max) return null;
    return v;
  }

  if (typeof v !== 'string') return null;

  const s = v
    .replace(/[\u00A0\u202F\u2007]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (s.length === 0) return null;

  if (dec === 0) {
    let val: number | null = null;
    if (/^\d+$/.test(s)) {
      val = Number(s);
    } else if (/^\d{1,3}([., ])\d{3}(?:\1\d{3})*$/.test(s)) {
      val = Number(s.replace(/[., ]/g, ''));
    } else if (/^\d{1,3}(?:,\d{3})+\.00$/.test(s)) {
      val = Number(s.slice(0, -3).replace(/,/g, ''));
    } else if (/^\d{1,3}(?:\.\d{3})+,00$/.test(s)) {
      val = Number(s.slice(0, -3).replace(/\./g, ''));
    } else if (/^\d+[.,]00$/.test(s)) {
      val = Number(s.slice(0, -3));
    }
    if (val === null || !Number.isSafeInteger(val) || val < 0 || val > max) {
      return null;
    }
    return val;
  }

  // 2-decimal currency (e.g. USD, EUR)
  let wholeStr: string | null = null;
  let fracStr = '';

  let m = /^(\d+)$/.exec(s);
  if (m) {
    wholeStr = m[1] ?? null;
  } else if ((m = /^(\d+)[.,](\d{1,2})$/.exec(s))) {
    wholeStr = m[1] ?? null;
    fracStr = m[2] ?? '';
  } else if ((m = /^(\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(s))) {
    wholeStr = (m[1] ?? '').replace(/,/g, '');
    fracStr = m[2] ?? '';
  } else if ((m = /^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(s))) {
    wholeStr = (m[1] ?? '').replace(/\./g, '');
    fracStr = m[2] ?? '';
  }

  if (wholeStr === null) return null;
  const minor = Number(wholeStr) * 100 + Number(fracStr.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor) || minor < 0 || minor > max) return null;
  return minor;
}
