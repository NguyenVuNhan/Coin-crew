import { AMOUNT_CUES, BALANCE_CUES, MEMO_CUES } from './cues';
import { type CaptureToken, tokenizeCapture } from './tokens';

export const VN_SURNAMES: readonly string[] = [
  'NGUYEN',
  'TRAN',
  'LE',
  'PHAM',
  'HOANG',
  'HUYNH',
  'PHAN',
  'VU',
  'VO',
  'DANG',
  'BUI',
  'DO',
  'HO',
  'NGO',
  'DUONG',
  'LY',
  'TRUONG',
  'DINH',
  'LAM',
  'MAI',
  'TO',
  'TA',
  'CAO',
  'LUU',
  'QUACH',
];

const VN_SURNAME_SET = new Set<string>(VN_SURNAMES);

const MEMO_STOP_CUES: readonly string[] = [
  ...BALANCE_CUES,
  'so tien',
  'voi so tien',
  'ma giao dich',
  'transaction code',
  'so gd',
  'thanh cong',
  'qua',
  'kem',
];

function splitCueWords(cue: string): string[] {
  return cue.split(' ').filter((w) => w.length > 0);
}

const AMOUNT_CUE_WORDS = AMOUNT_CUES.map(splitCueWords);
const BALANCE_CUE_WORDS = BALANCE_CUES.map(splitCueWords);
const MEMO_CUE_WORDS = MEMO_CUES.map(splitCueWords);
const MEMO_STOP_CUE_WORDS = MEMO_STOP_CUES.map(splitCueWords);

function stripColon(s: string): string {
  return s.endsWith(':') ? s.slice(0, -1) : s;
}

function precedingWords(
  tokens: CaptureToken[],
  idx: number,
  maxWords: number,
): string[] {
  const out: string[] = [];
  for (let i = idx - 1; i >= 0 && out.length < maxWords; i--) {
    const tok = tokens[i];
    if (!tok) break;
    if (tok.type === 'WORD') {
      const w = stripColon(tok.folded);
      if (w.length > 0) {
        out.unshift(w);
      }
    } else if (tok.type === 'INT') {
      continue;
    } else {
      break;
    }
  }
  return out;
}

function closestCueMatch(
  words: string[],
  phrases: string[][],
): { endPos: number; len: number } | null {
  let best: { endPos: number; len: number } | null = null;
  for (const phrase of phrases) {
    const plen = phrase.length;
    if (plen === 0 || plen > words.length) continue;
    for (let start = 0; start <= words.length - plen; start++) {
      let ok = true;
      for (let k = 0; k < plen; k++) {
        if (words[start + k] !== phrase[k]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const endPos = start + plen;
        if (
          best === null ||
          endPos > best.endPos ||
          (endPos === best.endPos && plen > best.len)
        ) {
          best = { endPos, len: plen };
        }
      }
    }
  }
  return best;
}

function isBalanceMoney(tokens: CaptureToken[], idx: number): boolean {
  const words = precedingWords(tokens, idx, 8);
  if (words.length === 0) return false;
  const balMatch = closestCueMatch(words, BALANCE_CUE_WORDS);
  if (!balMatch) return false;
  const amtMatch = closestCueMatch(words, AMOUNT_CUE_WORDS);
  if (!amtMatch) return true;
  if (balMatch.endPos > amtMatch.endPos) return true;
  if (amtMatch.endPos > balMatch.endPos) return false;
  return balMatch.len >= amtMatch.len;
}

function matchPhraseAt(
  tokens: CaptureToken[],
  startIdx: number,
  phrase: string[],
): boolean {
  if (startIdx + phrase.length > tokens.length) return false;
  for (let k = 0; k < phrase.length; k++) {
    const tok = tokens[startIdx + k];
    if (!tok || tok.type !== 'WORD') return false;
    if (stripColon(tok.folded) !== phrase[k]) return false;
  }
  return true;
}

function longestCueMatchAt(
  tokens: CaptureToken[],
  startIdx: number,
  phrases: string[][],
): number {
  let best = 0;
  for (const phrase of phrases) {
    if (phrase.length > best && matchPhraseAt(tokens, startIdx, phrase)) {
      best = phrase.length;
    }
  }
  return best;
}

interface TokenSpan {
  start: number;
  end: number;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function locateTokens(
  text: string,
  tokens: CaptureToken[],
): Array<TokenSpan | null> {
  const spans: Array<TokenSpan | null> = [];
  let cursor = 0;

  for (const tok of tokens) {
    if (tok.type === 'SEP') {
      if (tok.text === '|') {
        const idx = text.indexOf('|', cursor);
        if (idx !== -1) {
          spans.push({ start: idx, end: idx + 1 });
          cursor = idx + 1;
          continue;
        }
      } else if (tok.text === '\n') {
        const idx = text.indexOf('\n', cursor);
        if (idx !== -1) {
          spans.push({ start: idx, end: idx + 1 });
          cursor = idx + 1;
          continue;
        }
      }
      spans.push(null);
      continue;
    }

    const idx = text.indexOf(tok.text, cursor);
    if (idx !== -1) {
      spans.push({ start: idx, end: idx + tok.text.length });
      cursor = idx + tok.text.length;
      continue;
    }

    if (tok.text.includes(' ')) {
      const pattern = tok.text
        .split(' ')
        .map(escapeRegExp)
        .join('[\\s\\u00A0\\u202F\\u2007]+');
      const re = new RegExp(pattern);
      const m = re.exec(text.slice(cursor));
      if (m && m.index !== undefined) {
        const start = cursor + m.index;
        const end = start + m[0].length;
        spans.push({ start, end });
        cursor = end;
        continue;
      }
    }

    spans.push(null);
  }

  return spans;
}

const UPPER_WORD_RE = /^\p{Lu}+$/u;

function isUpperNameWord(tok: CaptureToken): boolean {
  if (tok.type !== 'WORD') return false;
  return UPPER_WORD_RE.test(tok.text.normalize('NFC'));
}

function maskAccountLast4(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 4) {
    return `****${digits.slice(-4)}`;
  }
  return '****';
}

interface TextEdit {
  start: number;
  end: number;
  replacement: string;
}

/**
 * Mask sensitive parts of a capture notification before sending to AI ('ai')
 * or storing as an anonymous layout sample ('sample').
 * Idempotent for both modes.
 */
export function maskCaptureText(text: string, mode: 'ai' | 'sample'): string {
  const tokens = tokenizeCapture(text);
  if (tokens.length === 0) return text;

  const spans = locateTokens(text, tokens);
  const edits: TextEdit[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const span = spans[i];
    if (!tok || !span) continue;

    if (tok.type === 'ACCOUNT') {
      edits.push({
        start: span.start,
        end: span.end,
        replacement: maskAccountLast4(tok.text),
      });
    } else if (tok.type === 'MONEY' && isBalanceMoney(tokens, i)) {
      edits.push({
        start: span.start,
        end: span.end,
        replacement: '[SỐ DƯ]',
      });
    }
  }

  // Personal names: runs of 2-5 upper-case words starting with a VN surname.
  for (let i = 0; i < tokens.length; i++) {
    const first = tokens[i];
    const firstSpan = spans[i];
    if (!first || !firstSpan) continue;
    if (!isUpperNameWord(first)) continue;
    if (!VN_SURNAME_SET.has(first.folded.toUpperCase())) continue;

    let endIdx = i;
    let lastSpan = firstSpan;
    for (let j = i + 1; j < tokens.length && j < i + 5; j++) {
      const next = tokens[j];
      const nextSpan = spans[j];
      if (!next || !nextSpan || !isUpperNameWord(next)) break;
      const gap = text.slice(lastSpan.end, nextSpan.start);
      if (!/^[ \t\u00A0\u202F\u2007]+$/.test(gap)) break;
      endIdx = j;
      lastSpan = nextSpan;
    }

    if (endIdx > i) {
      edits.push({
        start: firstSpan.start,
        end: lastSpan.end,
        replacement: '[TÊN]',
      });
      i = endIdx;
    }
  }

  // In 'sample' mode, replace memo spans after MEMO_CUES with [NỘI DUNG].
  if (mode === 'sample') {
    for (let i = 0; i < tokens.length; i++) {
      const cueLen = longestCueMatchAt(tokens, i, MEMO_CUE_WORDS);
      if (cueLen === 0) continue;

      let firstMemoSpan: TokenSpan | null = null;
      let lastMemoSpan: TokenSpan | null = null;
      let j = i + cueLen;

      for (; j < tokens.length; j++) {
        const tok = tokens[j];
        if (!tok) break;
        if (
          tok.type === 'SEP' ||
          tok.type === 'MONEY' ||
          tok.type === 'DATE' ||
          tok.type === 'TIME' ||
          tok.type === 'ACCOUNT'
        ) {
          break;
        }
        if (longestCueMatchAt(tokens, j, MEMO_STOP_CUE_WORDS) > 0) {
          break;
        }
        const span = spans[j];
        if (span) {
          if (!firstMemoSpan) firstMemoSpan = span;
          lastMemoSpan = span;
        }
      }

      if (firstMemoSpan && lastMemoSpan) {
        edits.push({
          start: firstMemoSpan.start,
          end: lastMemoSpan.end,
          replacement: '[NỘI DUNG]',
        });
      }
      i = Math.max(i + cueLen - 1, j - 1);
    }
  }

  if (edits.length === 0) return text;

  // Sort by start ascending, then longest span first so outer spans (e.g. memo) win.
  edits.sort((a, b) => a.start - b.start || b.end - a.end);

  const nonOverlapping: TextEdit[] = [];
  let maxEnd = -1;
  for (const edit of edits) {
    if (edit.start < maxEnd) continue;
    nonOverlapping.push(edit);
    maxEnd = edit.end;
  }

  let result = text;
  for (let i = nonOverlapping.length - 1; i >= 0; i--) {
    const edit = nonOverlapping[i]!;
    result =
      result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  }
  return result;
}
