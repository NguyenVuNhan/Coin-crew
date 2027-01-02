import type { BankLineInput, BankLinesInput, BankDoubt } from './bankImportApi';
import type { BankLine } from './lines';

/**
 * Accents folded away one character at a time. `at[i]` is the position in `s` that
 * the folded character `i` came from, so matches and certainties still line up.
 */
export function foldChars(s: string): { text: string; at: number[] } {
  let text = '';
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const folded = s[i]!
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .replace(/[\u2010-\u2015\u2212]/g, '-')
      .replace(/…/g, '...')
      .replace(/：/g, ':')
      .toLowerCase();
    text += folded;
    for (let k = 0; k < folded.length; k++) at.push(i);
  }
  return { text, at };
}

/** `··` and the last four digits, as an account number is shown anywhere outside the device. */
export const maskAccount = (digits: string): string => `··${digits.slice(-4)}`;

// A broken second anchor is still a boundary. Do this before removing spaces or shortening.
function beforeFinancialTail(value: string): string {
  const folded = foldChars(value);
  const marker = /tk\s*vcb|th\w?\s*vcb|vcb\s*digibank|s[o06]?\s*du|\bso\s*d\w?\s*:?\s*[+-]?\d|(?:^|[^a-z])sd(?![a-z])|han\s*muc|con\s*lai|[+-]?\s*\d[\d.,\s]*vnd/.exec(folded.text);
  return value.slice(0, marker ? folded.at[marker.index] : undefined).trim();
}

// The reader also mixes up `.`, `,` and `/`, and takes a digit inside a number for a letter.
// Treat punctuation and symbols as separators, except our own double-dot mask.
const digitGroups = /\d(?:[oOlIiSsBbZz]{0,2}(?:[^\p{L}\p{N}·]|·(?!·))*\d)*/gu;
const maskLong = (text: string) => text.replace(digitGroups, (token) => {
  const digits = token.replace(/\D/g, '');
  return digits.length >= 6 ? maskAccount(digits) : token;
});
// A reference is one word and its numbers. What follows was typed by a person, up to `.CT`.
const REFERENCE = /^\s*[a-z0-9-]*(?:\s*\.[\d\s·-]+)*/i;
type BankText = Pick<BankLine, 'code' | 'words' | 'last4'>;

/** Shared by the reader, outbound allowlist and server validation. No display limits here. */
export function cleanBankText(line: BankText, account?: string): Pick<BankLine, 'code' | 'words'> {
  const words = beforeFinancialTail(line.words);
  const code = beforeFinancialTail(line.code ?? '');
  const accounts = new Set<string>();
  if (account) accounts.add(account);
  // Include CTtu, and look for transfers even if the reader put them in the code.
  const transfer = /(?:ct\s*)?t(?:u|oi)\s*[:.]?\s*(\d(?:[\s.-]*\d){5,})/g;
  for (const match of foldChars(code + ' ' + words).text.matchAll(transfer)) {
    accounts.add(match[1]!.replace(/\D/g, ''));
  }
  let masked = code;
  for (const digits of accounts) {
    const pattern = digits.split('').join('[\\s.\\-\\u2010-\\u2015\\u2212]*');
    masked = masked.replace(new RegExp(pattern, 'g'), maskAccount(digits));
  }
  // On later passes only account suffixes remain. Skip previously masked digits.
  const safeWords = maskLong(words);
  const suffixes = [...safeWords.matchAll(/··(\d{4})/g)].map((m) => m[1]!);
  if (line.last4) suffixes.push(line.last4);
  masked = masked.replace(new RegExp('··\\d{4}|' + digitGroups.source, 'gu'), (token) => {
    const digits = token.replace(/\D/g, '');
    return digits.length >= 6 && suffixes.some((s) => digits.includes(s)) ? maskAccount(digits) : token;
  });
  const typed = REFERENCE.exec(masked)![0].length;
  masked = masked.slice(0, typed) + maskLong(masked.slice(typed));
  return {
    code: masked.replace(/\s+/g, '') || null,
    words: safeWords,
  };
}

export function wordsForSaving(line: BankLine): string {
  return cleanBankText(line).words.slice(0, 200);
}

export function referenceSource(line: BankLine): string {
  const { code, words } = cleanBankText(line);
  const amount = line.direction === null ? '?' + line.amount : line.direction === 'out' ? -line.amount : line.amount;
  return JSON.stringify(code
    ? [line.last4, code.toUpperCase(), line.date, amount]
    : [line.last4, line.kind, line.date, line.time, amount, foldChars(words).text.replace(/\s+/g, '')]);
}

export async function bankRefKey(line: BankLine): Promise<string> {
  const source = referenceSource(line);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  const hex = [...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `bank:VCB:${line.last4 ?? '-'}:${hex}`;
}

function field(doubt: BankLine['doubts'][number] | BankDoubt): BankDoubt {
  switch (doubt) {
    case 'direction':
    case 'moment':
    case 'account':
    case 'overlap':
    case 'partial': return doubt;
    case 'incomplete': return 'partial';
    default: return 'amount';
  }
}

export function lineForServer(line: BankLine | BankLineInput, refKey: string): BankLineInput {
  const { code, words } = cleanBankText(line);
  const doubts = new Set(line.doubts.map(field));
  if (!line.direction) doubts.add('direction');
  return {
    refKey, kind: line.kind, last4: line.last4, date: line.date, time: line.time,
    direction: line.direction, amount: line.amount, currency: line.currency,
    code: code?.slice(0, 64) ?? null, words: words.slice(0, 200), doubts: [...doubts],
  };
}

/** Assign ordinals once in bank order, before dividing the reading into requests. */
export async function linesForServer(lines: BankLine[]): Promise<BankLineInput[]> {
  const keys = await Promise.all(lines.map(bankRefKey));
  const first = new Map<string, BankLineInput>();
  const counts = new Map<string, number>();
  return lines.map((line, i) => {
    const key = keys[i]!;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    const result = lineForServer(line, n === 1 ? key : key + '#' + n);
    const previous = first.get(key);
    if (!previous) first.set(key, result);
    else for (const l of [previous, result]) if (!l.doubts.includes('overlap')) l.doubts.push('overlap');
    return result;
  });
}

export function bankRequest(input: BankLinesInput): BankLinesInput {
  return {
    lines: input.lines.map((line) => lineForServer(line, line.refKey)),
    gaps: input.gaps.map(({ id, last4, from, to, amount, hint }) => ({ id, last4, from, to, amount, hint })),
    unreadCards: input.unreadCards, unknownPictures: input.unknownPictures, complete: input.complete, last: input.last,
    ...(typeof input.baseRevision === 'string' ? { baseRevision: input.baseRevision } : {}),
  };
}
