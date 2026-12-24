import { type CaptureToken, type CaptureTokenType, tokenizeCapture } from './tokens';
import { AMOUNT_CUES, BALANCE_CUES, BLOCKLIST_CUES, IN_DIRECTION_CUES, MEMO_CUES, OUT_DIRECTION_CUES } from './cues';
import { foldVi } from '@cc/core-capture';

export type CaptureRole =
  | 'amount'
  | 'balance'
  | 'available_credit'
  | 'account'
  | 'merchant'
  | 'date'
  | 'time';

export interface CaptureSlot {
  type: CaptureTokenType;
  fixed?: string;
  role?: CaptureRole;
}

export type CaptureKind = 'payment' | 'incoming' | 'not_payment';

export interface CaptureTemplate {
  id: string;
  source: string;
  fingerprint: string;
  slots: CaptureSlot[];
  kind: CaptureKind;
  uses: number;
  corrections: number;
  streak: number;
  dateOrder?: 'dmy' | 'mdy';
}

export interface ParsedCapture {
  amount: number | null;
  currency: string | null;
  direction: 'out' | 'in' | null;
  merchant: string | null;
  accountLast4: string | null;
  balance: number | null;
  date: string | null;
  time: string | null;
  notPayment: boolean;
  templateId: string | null;
  trusted: boolean;
}

export const TRUST_STREAK = 3;
export const ALIGN_THRESHOLD = 0.8;
export const MAX_TEMPLATES_PER_SOURCE = 20;

const FNV_OFFSET_64 = 0xcbf29ce484222325n;
const FNV_PRIME_64 = 0x100000001b3n;
const FNV_MASK_64 = 0xffffffffffffffffn;

const STRONG_MEMO_CUES: readonly string[] = [
  'nd',
  'noi dung',
  'noi dung giao dich',
  'mo ta',
  'dien giai',
  'loi nhan',
  'subject',
  'transaction note',
];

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

function stripColon(s: string): string {
  return s.endsWith(':') ? s.slice(0, -1) : s;
}

function extractAccountLast4(text: string): string | null {
  const digits = text.replace(/\D/g, '');
  if (digits.length < 4) return null;
  return digits.slice(-4);
}

function splitCueWords(cue: string): string[] {
  return cue.split(' ').filter((w) => w.length > 0);
}

const AMOUNT_CUE_WORDS = AMOUNT_CUES.map(splitCueWords);
const BALANCE_CUE_WORDS = BALANCE_CUES.map(splitCueWords);
const MEMO_CUE_WORDS = MEMO_CUES.map(splitCueWords);
const STRONG_MEMO_CUE_WORDS = STRONG_MEMO_CUES.map(splitCueWords);
const BLOCKLIST_CUE_WORDS = BLOCKLIST_CUES.map(splitCueWords);
const OUT_CUE_WORDS = OUT_DIRECTION_CUES.map(splitCueWords);
const IN_CUE_WORDS = IN_DIRECTION_CUES.map(splitCueWords);
const MEMO_STOP_CUE_WORDS = MEMO_STOP_CUES.map(splitCueWords);

/**
 * Convert typed tokens into a skeleton of slots (fixed folded text for WORD/SEP,
 * typed blanks for everything else).
 */
export function skeletonOf(tokens: CaptureToken[]): CaptureSlot[] {
  return tokens.map((tok): CaptureSlot => {
    if (tok.type === 'WORD' || tok.type === 'SEP') {
      return { type: tok.type, fixed: tok.folded };
    }
    return { type: tok.type };
  });
}

/**
 * FNV-1a 64-bit hex hash over `source + ' ' + slots` (ignoring roles so a raw
 * message skeleton matches the learned template's fingerprint).
 */
export function fingerprintOf(source: string, slots: CaptureSlot[]): string {
  const body = slots
    .map((s) => (s.fixed !== undefined ? `${s.type}:${s.fixed}` : s.type))
    .join(' ');
  const input = `${source} ${body}`;
  let hash = FNV_OFFSET_64;
  for (let i = 0; i < input.length; i++) {
    hash ^= BigInt(input.charCodeAt(i));
    hash = (hash * FNV_PRIME_64) & FNV_MASK_64;
  }
  return hash.toString(16).padStart(16, '0');
}

function splitSlotsBySep(slots: CaptureSlot[]): {
  seps: string[];
  segments: CaptureSlot[][];
} {
  const seps: string[] = [];
  const segments: CaptureSlot[][] = [[]];
  for (const slot of slots) {
    if (slot.type === 'SEP') {
      seps.push(slot.fixed ?? '');
      segments.push([]);
    } else {
      const cur = segments[segments.length - 1];
      if (cur) cur.push(slot);
    }
  }
  return { seps, segments };
}

function splitTokensBySep(tokens: CaptureToken[]): {
  seps: string[];
  segments: CaptureToken[][];
} {
  const seps: string[] = [];
  const segments: CaptureToken[][] = [[]];
  for (const tok of tokens) {
    if (tok.type === 'SEP') {
      seps.push(tok.folded);
      segments.push([]);
    } else {
      const cur = segments[segments.length - 1];
      if (cur) cur.push(tok);
    }
  }
  return { seps, segments };
}

function sepsMatch(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Compute LCS anchor pairs between fixed WORD slots in a segment and WORD
 * tokens in the corresponding token segment.
 */
function alignSegmentFixedWords(
  segSlots: CaptureSlot[],
  segTokens: CaptureToken[],
): { slotIdx: number; tokenIdx: number }[] {
  const slotWords: { slotIdx: number; word: string }[] = [];
  for (let i = 0; i < segSlots.length; i++) {
    const s = segSlots[i];
    if (s && s.type === 'WORD' && s.fixed !== undefined) {
      slotWords.push({ slotIdx: i, word: s.fixed });
    }
  }

  const tokWords: { tokenIdx: number; word: string }[] = [];
  for (let j = 0; j < segTokens.length; j++) {
    const t = segTokens[j];
    if (t && t.type === 'WORD') {
      tokWords.push({ tokenIdx: j, word: t.folded });
    }
  }

  const m = slotWords.length;
  const n = tokWords.length;
  if (m === 0 || n === 0) return [];

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );

  for (let i = m - 1; i >= 0; i--) {
    const sw = slotWords[i];
    const row = dp[i];
    const nextRow = dp[i + 1];
    if (!sw || !row || !nextRow) continue;
    for (let j = n - 1; j >= 0; j--) {
      const tw = tokWords[j];
      if (!tw) continue;
      if (sw.word === tw.word) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        const down = nextRow[j] ?? 0;
        const right = row[j + 1] ?? 0;
        row[j] = down >= right ? down : right;
      }
    }
  }

  const anchors: { slotIdx: number; tokenIdx: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    const sw = slotWords[i];
    const tw = tokWords[j];
    const nextRow = dp[i + 1];
    const curRow = dp[i];
    if (!sw || !tw || !nextRow || !curRow) break;
    if (sw.word === tw.word) {
      anchors.push({ slotIdx: sw.slotIdx, tokenIdx: tw.tokenIdx });
      i += 1;
      j += 1;
    } else if ((nextRow[j] ?? 0) >= (curRow[j + 1] ?? 0)) {
      i += 1;
    } else {
      j += 1;
    }
  }

  return anchors;
}

/**
 * Alignment score: fixed WORD tokens matched in order divided by fixed WORD
 * tokens in the template. Returns 0 on any SEP mismatch.
 */
export function alignScore(
  slots: CaptureSlot[],
  tokens: CaptureToken[],
): number {
  const slotSplit = splitSlotsBySep(slots);
  const tokSplit = splitTokensBySep(tokens);

  if (!sepsMatch(slotSplit.seps, tokSplit.seps)) {
    return 0;
  }

  let totalFixed = 0;
  let totalMatched = 0;

  for (let s = 0; s < slotSplit.segments.length; s++) {
    const segSlots = slotSplit.segments[s] ?? [];
    const segTokens = tokSplit.segments[s] ?? [];

    let segFixed = 0;
    for (const slot of segSlots) {
      if (slot.type === 'WORD' && slot.fixed !== undefined) {
        segFixed += 1;
      }
    }
    totalFixed += segFixed;

    if (segFixed > 0) {
      const anchors = alignSegmentFixedWords(segSlots, segTokens);
      totalMatched += anchors.length;
    }
  }

  if (totalFixed === 0) {
    // Template has no fixed WORDs (only typed blanks + SEPs): check typed slot compatibility per segment
    for (let s = 0; s < slotSplit.segments.length; s++) {
      const segSlots = slotSplit.segments[s] ?? [];
      const segTokens = tokSplit.segments[s] ?? [];
      for (const slot of segSlots) {
        if (slot.type === 'TEXT') continue;
        if (!segTokens.some((t) => t.type === slot.type)) return 0;
      }
    }
    return 1;
  }

  return totalMatched / totalFixed;
}

function readWithTemplate(
  template: CaptureTemplate,
  tokens: CaptureToken[],
): ParsedCapture {
  const trusted = template.streak >= TRUST_STREAK;

  if (template.kind === 'not_payment') {
    return {
      amount: null,
      currency: null,
      direction: null,
      merchant: null,
      accountLast4: null,
      balance: null,
      date: null,
      time: null,
      notPayment: true,
      templateId: template.id,
      trusted,
    };
  }

  const slotSplit = splitSlotsBySep(template.slots);
  const tokSplit = splitTokensBySep(tokens);

  let amount: number | null = null;
  let currency: string | null = null;
  let amountSign = 0 as -1 | 0 | 1;
  let merchant: string | null = null;
  let accountLast4: string | null = null;
  let balance: number | null = null;
  let date: string | null = null;
  let time: string | null = null;

  const applyRole = (role: CaptureRole | undefined, tok: CaptureToken) => {
    if (!role) return;
    if (role === 'amount' && tok.money) {
      amount = tok.money.value;
      currency = tok.money.currency;
      amountSign = tok.money.sign;
    } else if (
      (role === 'balance' || role === 'available_credit') &&
      tok.money
    ) {
      balance = tok.money.value;
    } else if (role === 'account') {
      accountLast4 = extractAccountLast4(tok.text);
    } else if (role === 'date' && tok.date) {
      date = tok.date;
    } else if (role === 'time' && tok.time) {
      time = tok.time;
    }
  };

  for (let s = 0; s < slotSplit.segments.length; s++) {
    const segSlots = slotSplit.segments[s] ?? [];
    const segTokens = tokSplit.segments[s] ?? [];

    const anchors = [
      { slotIdx: -1, tokenIdx: -1 },
      ...alignSegmentFixedWords(segSlots, segTokens),
      { slotIdx: segSlots.length, tokenIdx: segTokens.length },
    ];

    for (let a = 0; a < anchors.length - 1; a++) {
      const start = anchors[a];
      const end = anchors[a + 1];
      if (!start || !end) continue;

      const subSlots = segSlots.slice(start.slotIdx + 1, end.slotIdx);
      const subTokens = segTokens.slice(start.tokenIdx + 1, end.tokenIdx);
      if (subSlots.length === 0 || subTokens.length === 0) continue;

      const textPos = subSlots.findIndex((sl) => sl.type === 'TEXT');
      if (textPos === -1) {
        let tCursor = 0;
        for (const sl of subSlots) {
          if (sl.type === 'WORD') continue;
          for (let ti = tCursor; ti < subTokens.length; ti++) {
            const tok = subTokens[ti];
            if (tok && tok.type === sl.type) {
              applyRole(sl.role, tok);
              tCursor = ti + 1;
              break;
            }
          }
        }
      } else {
        let leftTok = 0;
        for (let si = 0; si < textPos; si++) {
          const sl = subSlots[si];
          if (!sl || sl.type === 'WORD') continue;
          for (let ti = leftTok; ti < subTokens.length; ti++) {
            const tok = subTokens[ti];
            if (tok && tok.type === sl.type) {
              applyRole(sl.role, tok);
              leftTok = ti + 1;
              break;
            }
          }
        }

        let rightTok = subTokens.length - 1;
        for (let si = subSlots.length - 1; si > textPos; si--) {
          const sl = subSlots[si];
          if (!sl || sl.type === 'WORD') continue;
          for (let ti = rightTok; ti >= leftTok; ti--) {
            const tok = subTokens[ti];
            if (tok && tok.type === sl.type) {
              applyRole(sl.role, tok);
              rightTok = ti - 1;
              break;
            }
          }
        }

        const textSlot = subSlots[textPos];
        if (textSlot?.role === 'merchant' && leftTok <= rightTok) {
          const span = subTokens
            .slice(leftTok, rightTok + 1)
            .map((t) => t.text)
            .join(' ')
            .trim();
          if (span.length > 0) {
            merchant = span;
          }
        }
      }
    }
  }

  let direction: 'out' | 'in' | null;
  if (amountSign === -1) {
    direction = 'out';
  } else if (amountSign === 1) {
    direction = 'in';
  } else {
    direction = template.kind === 'incoming' ? 'in' : 'out';
  }

  return {
    amount,
    currency,
    direction,
    merchant,
    accountLast4,
    balance,
    date,
    time,
    notPayment: false,
    templateId: template.id,
    trusted,
  };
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

function hasAnyPhrase(tokens: CaptureToken[], phrases: string[][]): boolean {
  for (let i = 0; i < tokens.length; i++) {
    for (const phrase of phrases) {
      if (matchPhraseAt(tokens, i, phrase)) return true;
    }
  }
  return false;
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

function classifyMoneyToken(
  tokens: CaptureToken[],
  idx: number,
): 'amount' | 'balance' | 'unknown' {
  const words = precedingWords(tokens, idx, 8);
  if (words.length === 0) return 'unknown';

  const balMatch = closestCueMatch(words, BALANCE_CUE_WORDS);
  const amtMatch = closestCueMatch(words, AMOUNT_CUE_WORDS);

  if (balMatch && amtMatch) {
    if (balMatch.endPos > amtMatch.endPos) return 'balance';
    if (amtMatch.endPos > balMatch.endPos) return 'amount';
    return balMatch.len >= amtMatch.len ? 'balance' : 'amount';
  }
  if (balMatch) return 'balance';
  if (amtMatch) return 'amount';
  return 'unknown';
}

function guessDirectionFromWords(tokens: CaptureToken[]): 'out' | 'in' | null {
  let bestIn: { idx: number; len: number } | null = null;
  let bestOut: { idx: number; len: number } | null = null;

  for (let i = 0; i < tokens.length; i++) {
    for (const phrase of IN_CUE_WORDS) {
      if (matchPhraseAt(tokens, i, phrase)) {
        if (
          bestIn === null ||
          i < bestIn.idx ||
          (i === bestIn.idx && phrase.length > bestIn.len)
        ) {
          bestIn = { idx: i, len: phrase.length };
        }
      }
    }
    for (const phrase of OUT_CUE_WORDS) {
      if (matchPhraseAt(tokens, i, phrase)) {
        if (
          bestOut === null ||
          i < bestOut.idx ||
          (i === bestOut.idx && phrase.length > bestOut.len)
        ) {
          bestOut = { idx: i, len: phrase.length };
        }
      }
    }
  }

  if (bestIn && bestOut) {
    if (bestIn.idx < bestOut.idx) return 'in';
    if (bestOut.idx < bestIn.idx) return 'out';
    return bestIn.len >= bestOut.len ? 'in' : 'out';
  }
  if (bestIn) return 'in';
  if (bestOut) return 'out';
  return null;
}

function extractMerchantAfterCue(
  tokens: CaptureToken[],
  phrases: string[][],
): string | null {
  for (let i = 0; i < tokens.length; i++) {
    let matchedLen = 0;
    for (const phrase of phrases) {
      if (phrase.length > matchedLen && matchPhraseAt(tokens, i, phrase)) {
        matchedLen = phrase.length;
      }
    }
    if (matchedLen === 0) continue;

    const collected: string[] = [];
    for (let j = i + matchedLen; j < tokens.length; j++) {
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
      let isStop = false;
      for (const stopPhrase of MEMO_STOP_CUE_WORDS) {
        if (matchPhraseAt(tokens, j, stopPhrase)) {
          isStop = true;
          break;
        }
      }
      if (isStop) break;
      collected.push(tok.text);
    }

    const joined = collected.join(' ').trim();
    if (joined.length > 0) return joined;
  }
  return null;
}

/**
 * First-guess parser when no template matches (spec §6.4).
 * Always returns `templateId: null, trusted: false`.
 */
export function guessCapture(tokens: CaptureToken[]): ParsedCapture {
  if (hasAnyPhrase(tokens, BLOCKLIST_CUE_WORDS)) {
    return {
      amount: null,
      currency: null,
      direction: null,
      merchant: null,
      accountLast4: null,
      balance: null,
      date: null,
      time: null,
      notPayment: true,
      templateId: null,
      trusted: false,
    };
  }

  const moneyEntries: {
    idx: number;
    tok: CaptureToken;
    kind: 'amount' | 'balance' | 'unknown';
  }[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok && tok.type === 'MONEY' && tok.money) {
      moneyEntries.push({
        idx: i,
        tok,
        kind: classifyMoneyToken(tokens, i),
      });
    }
  }

  const balanceEntry = moneyEntries.find((e) => e.kind === 'balance') ?? null;

  const nonBalance = moneyEntries.filter((e) => e.kind !== 'balance');
  const amountEntry =
    nonBalance.find((e) => e.kind === 'amount') ??
    nonBalance.find((e) => e.tok.money && e.tok.money.sign !== 0) ??
    nonBalance[0] ??
    null;

  const amount = amountEntry?.tok.money?.value ?? null;
  const currency = amountEntry?.tok.money?.currency ?? null;
  const balance = balanceEntry?.tok.money?.value ?? null;

  let direction: 'out' | 'in' | null = null;
  const sign = amountEntry?.tok.money?.sign ?? 0;
  if (sign === -1) {
    direction = 'out';
  } else if (sign === 1) {
    direction = 'in';
  } else {
    direction = guessDirectionFromWords(tokens);
  }

  const accountTok = tokens.find((t) => t.type === 'ACCOUNT');
  const accountLast4 = accountTok ? extractAccountLast4(accountTok.text) : null;

  const dateTok = tokens.find((t) => t.type === 'DATE');
  const date = dateTok?.date ?? null;

  const timeTok = tokens.find((t) => t.type === 'TIME');
  const time = timeTok?.time ?? null;

  const merchant =
    extractMerchantAfterCue(tokens, STRONG_MEMO_CUE_WORDS) ??
    extractMerchantAfterCue(tokens, MEMO_CUE_WORDS);

  return {
    amount,
    currency,
    direction,
    merchant,
    accountLast4,
    balance,
    date,
    time,
    notPayment: false,
    templateId: null,
    trusted: false,
  };
}

/**
 * Parse a capture notification using exact fingerprint match, best alignment
 * score (>= 0.8), or fallback to `guessCapture`.
 */
export function parseCapture(
  source: string,
  text: string,
  templates: CaptureTemplate[],
): ParsedCapture {
  const tokens = tokenizeCapture(text);
  const sourceTemplates = templates.filter((t) => t.source === source);

  if (sourceTemplates.length > 0) {
    const skel = skeletonOf(tokens);
    const fp = fingerprintOf(source, skel);

    const exact = sourceTemplates.find((t) => t.fingerprint === fp);
    if (exact) {
      const toks =
        exact.dateOrder && exact.dateOrder !== 'dmy'
          ? tokenizeCapture(text, { dateOrder: exact.dateOrder })
          : tokens;
      return readWithTemplate(exact, toks);
    }

    let best: CaptureTemplate | null = null;
    let bestScore = -1;
    for (const tpl of sourceTemplates) {
      const score = alignScore(tpl.slots, tokens);
      if (
        score > bestScore ||
        (score === bestScore &&
          best !== null &&
          (tpl.uses > best.uses ||
            (tpl.uses === best.uses && tpl.streak > best.streak)))
      ) {
        best = tpl;
        bestScore = score;
      }
    }

    if (best !== null && bestScore >= ALIGN_THRESHOLD) {
      const toks =
        best.dateOrder && best.dateOrder !== 'dmy'
          ? tokenizeCapture(text, { dateOrder: best.dateOrder })
          : tokens;
      return readWithTemplate(best, toks);
    }
  }

  return guessCapture(tokens);
}

function findMerchantSpan(
  tokens: CaptureToken[],
  merchant: string,
): { start: number; end: number } | null {
  const trimmed = merchant.trim();
  if (trimmed.length === 0) return null;

  const mTokens = tokenizeCapture(trimmed);
  const mLen = mTokens.length;
  const targetFolded = foldVi(trimmed);

  // 1. Exact token-folded sequence match (within a single SEP segment)
  if (mLen > 0) {
    const candidates: { start: number; end: number; afterMemo: boolean }[] = [];
    for (let i = 0; i <= tokens.length - mLen; i++) {
      let ok = true;
      for (let k = 0; k < mLen; k++) {
        const tok = tokens[i + k];
        const mTok = mTokens[k];
        if (!tok || !mTok || tok.type === 'SEP' || tok.folded !== mTok.folded) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const prev = precedingWords(tokens, i, 4);
        const afterMemo = closestCueMatch(prev, MEMO_CUE_WORDS) !== null;
        candidates.push({ start: i, end: i + mLen - 1, afterMemo });
      }
    }
    const preferred = candidates.find((c) => c.afterMemo) ?? candidates[0];
    if (preferred) return { start: preferred.start, end: preferred.end };
  }

  // 2. Fallback: joined text folded comparison within a single SEP segment
  for (let i = 0; i < tokens.length; i++) {
    const startTok = tokens[i];
    if (!startTok || startTok.type === 'SEP') continue;
    let joined = '';
    for (let j = i; j < tokens.length; j++) {
      const tok = tokens[j];
      if (!tok || tok.type === 'SEP') break;
      joined = joined.length === 0 ? tok.text : `${joined} ${tok.text}`;
      const foldedJoined = foldVi(joined);
      if (foldedJoined === targetFolded) {
        return { start: i, end: j };
      }
      if (foldedJoined.length > targetFolded.length + 4) break;
    }
  }

  return null;
}

function buildBoundSlots(
  tokens: CaptureToken[],
  confirmed: {
    amount: number;
    currency: string;
    direction: 'out' | 'in';
    merchant: string | null;
  },
  walletHasLimit: boolean,
): CaptureSlot[] {
  const merchantSpan =
    confirmed.merchant !== null
      ? findMerchantSpan(tokens, confirmed.merchant)
      : null;

  const inMerchant = (idx: number): boolean =>
    merchantSpan !== null && idx >= merchantSpan.start && idx <= merchantSpan.end;

  // Locate MONEY tokens outside the merchant span
  const moneyIndices: {
    idx: number;
    tok: CaptureToken;
    kind: 'amount' | 'balance' | 'unknown';
  }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (inMerchant(i)) continue;
    const tok = tokens[i];
    if (tok && tok.type === 'MONEY' && tok.money) {
      moneyIndices.push({
        idx: i,
        tok,
        kind: classifyMoneyToken(tokens, i),
      });
    }
  }

  // Bind amount role: match confirmed.amount, preferring non-balance MONEY
  const matchingAmount = moneyIndices.filter(
    (e) => e.tok.money?.value === confirmed.amount,
  );
  const amountEntry =
    matchingAmount.find((e) => e.kind === 'amount') ??
    matchingAmount.find((e) => e.kind !== 'balance') ??
    matchingAmount[0] ??
    // Foreign-currency confirmation where confirmed.amount is in wallet currency
    moneyIndices.find(
      (e) =>
        e.kind !== 'balance' &&
        e.tok.money?.currency !== null &&
        e.tok.money?.currency !== confirmed.currency,
    ) ??
    moneyIndices.find((e) => e.kind !== 'balance') ??
    null;

  const amountIdx = amountEntry?.idx ?? -1;

  // Bind balance / available_credit role
  const remainingMoney = moneyIndices.filter((e) => e.idx !== amountIdx);
  const balanceEntry =
    remainingMoney.find((e) => e.kind === 'balance') ?? null;
  const balanceIdx = balanceEntry?.idx ?? -1;

  // First ACCOUNT, DATE, TIME outside merchant span
  let accountIdx = -1;
  let dateIdx = -1;
  let timeIdx = -1;
  for (let i = 0; i < tokens.length; i++) {
    if (inMerchant(i)) continue;
    const tok = tokens[i];
    if (!tok) continue;
    if (accountIdx === -1 && tok.type === 'ACCOUNT') accountIdx = i;
    if (dateIdx === -1 && tok.type === 'DATE') dateIdx = i;
    if (timeIdx === -1 && tok.type === 'TIME') timeIdx = i;
  }

  const slots: CaptureSlot[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (merchantSpan !== null && i === merchantSpan.start) {
      slots.push({ type: 'TEXT', role: 'merchant' });
      i = merchantSpan.end;
      continue;
    }

    const tok = tokens[i];
    if (!tok) continue;

    if (tok.type === 'WORD' || tok.type === 'SEP') {
      slots.push({ type: tok.type, fixed: tok.folded });
      continue;
    }

    const slot: CaptureSlot = { type: tok.type };
    if (i === amountIdx) {
      slot.role = 'amount';
    } else if (i === balanceIdx) {
      slot.role = walletHasLimit ? 'available_credit' : 'balance';
    } else if (i === accountIdx) {
      slot.role = 'account';
    } else if (i === dateIdx) {
      slot.role = 'date';
    } else if (i === timeIdx) {
      slot.role = 'time';
    }
    slots.push(slot);
  }

  return slots;
}

/**
 * Widen `existingSlots` against `tokens` when matched by alignment: any stretch
 * of unmatched fixed WORDs between matched anchors collapses into a single TEXT
 * slot (preserving any merchant role).
 */
function widenSlots(
  existingSlots: CaptureSlot[],
  tokens: CaptureToken[],
): CaptureSlot[] {
  const slotSplit = splitSlotsBySep(existingSlots);
  const tokSplit = splitTokensBySep(tokens);
  if (!sepsMatch(slotSplit.seps, tokSplit.seps)) {
    return existingSlots;
  }

  const widened: CaptureSlot[] = [];

  for (let s = 0; s < slotSplit.segments.length; s++) {
    if (s > 0) {
      const sep = slotSplit.seps[s - 1] ?? '\n';
      widened.push({ type: 'SEP', fixed: sep });
    }

    const segSlots = slotSplit.segments[s] ?? [];
    const segTokens = tokSplit.segments[s] ?? [];

    const anchors = [
      { slotIdx: -1, tokenIdx: -1 },
      ...alignSegmentFixedWords(segSlots, segTokens),
      { slotIdx: segSlots.length, tokenIdx: segTokens.length },
    ];

    for (let a = 0; a < anchors.length - 1; a++) {
      const start = anchors[a];
      const end = anchors[a + 1];
      if (!start || !end) continue;

      if (start.slotIdx >= 0) {
        const anchorSlot = segSlots[start.slotIdx];
        if (anchorSlot) widened.push(anchorSlot);
      }

      const subSlots = segSlots.slice(start.slotIdx + 1, end.slotIdx);
      const subTokens = segTokens.slice(start.tokenIdx + 1, end.tokenIdx);

      const hasUnmatchedFixedWord = subSlots.some((sl) => sl.type === 'WORD');
      const hasExtraTokensWithoutText =
        subTokens.some((t) => t.type === 'WORD') &&
        !subSlots.some((sl) => sl.type === 'TEXT');

      if (hasUnmatchedFixedWord || hasExtraTokensWithoutText) {
        const hasMerchantRole = subSlots.some((sl) => sl.role === 'merchant');
        let emittedText = false;
        for (const sl of subSlots) {
          if (sl.type === 'WORD' || sl.type === 'TEXT') {
            if (!emittedText) {
              widened.push(
                hasMerchantRole
                  ? { type: 'TEXT', role: 'merchant' }
                  : { type: 'TEXT' },
              );
              emittedText = true;
            }
          } else {
            widened.push(sl);
          }
        }
        if (!emittedText) {
          widened.push({ type: 'TEXT' });
        }
      } else {
        for (const sl of subSlots) {
          widened.push(sl);
        }
      }
    }
  }

  return widened;
}

function sameMerchant(a: string | null, b: string | null): boolean {
  const na = foldVi((a ?? '').trim());
  const nb = foldVi((b ?? '').trim());
  return na === nb;
}

/**
 * Learn or update a template from a confirmed transaction (spec §6.5).
 */
export function learnCapture(args: {
  source: string;
  text: string;
  existing: CaptureTemplate | null;
  confirmed: {
    amount: number;
    currency: string;
    direction: 'out' | 'in';
    merchant: string | null;
  };
  walletHasLimit: boolean;
}): { template: Omit<CaptureTemplate, 'id'>; corrected: boolean } {
  const tokens = tokenizeCapture(
    args.text,
    args.existing?.dateOrder ? { dateOrder: args.existing.dateOrder } : undefined,
  );

  const builtSlots = buildBoundSlots(tokens, args.confirmed, args.walletHasLimit);
  const kind: CaptureKind =
    args.confirmed.direction === 'in' ? 'incoming' : 'payment';

  if (args.existing === null) {
    return {
      template: {
        source: args.source,
        fingerprint: fingerprintOf(args.source, builtSlots),
        slots: builtSlots,
        kind,
        uses: 1,
        corrections: 0,
        streak: 1,
      },
      corrected: false,
    };
  }

  const existing = args.existing;
  const rawFp = fingerprintOf(args.source, skeletonOf(tokens));
  const exactMatch = existing.fingerprint === rawFp;
  const alignedMatch =
    !exactMatch && alignScore(existing.slots, tokens) >= ALIGN_THRESHOLD;

  const parsed =
    exactMatch || alignedMatch ? readWithTemplate(existing, tokens) : null;

  const corrected =
    parsed === null ||
    parsed.notPayment ||
    parsed.amount !== args.confirmed.amount ||
    parsed.direction !== args.confirmed.direction ||
    !sameMerchant(parsed.merchant, args.confirmed.merchant);

  let finalSlots: CaptureSlot[];
  if (corrected) {
    finalSlots = builtSlots;
  } else if (alignedMatch) {
    finalSlots = widenSlots(existing.slots, tokens);
  } else {
    finalSlots = existing.slots;
  }

  const template: Omit<CaptureTemplate, 'id'> = {
    source: args.source,
    fingerprint: fingerprintOf(args.source, finalSlots),
    slots: finalSlots,
    kind: corrected ? kind : existing.kind,
    uses: existing.uses + 1,
    corrections: corrected ? existing.corrections + 1 : existing.corrections,
    streak: corrected ? 0 : existing.streak + 1,
    ...(existing.dateOrder ? { dateOrder: existing.dateOrder } : {}),
  };

  return { template, corrected };
}

/**
 * Learn or update a `not_payment` template when the user dismisses an item as
 * "Không phải giao dịch" (spec §6.5).
 */
export function learnNotPayment(
  source: string,
  text: string,
  existing: CaptureTemplate | null,
): Omit<CaptureTemplate, 'id'> {
  const tokens = tokenizeCapture(text);
  const slots = skeletonOf(tokens);
  const fingerprint = fingerprintOf(source, slots);

  return {
    source,
    fingerprint,
    slots,
    kind: 'not_payment',
    uses: (existing?.uses ?? 0) + 1,
    corrections: existing?.corrections ?? 0,
    streak: (existing?.streak ?? 0) + 1,
  };
}
