// The Vietcombank "Biến động" list: one block of text per transaction.
import type { UnreadCard, LineDoubt, BankLine, PictureLines } from './lines';
import type { PictureText, Rect, TextBox } from './types';
import { cleanBankText, foldChars } from './words';

export const AMOUNT_CERTAINTY = 0.9;

// All patterns run on folded text. The reader loses letters and spaces, so both are optional.
const ANCHOR = /tk\s*vcb|\bth\w?\s*vcb/g;
// Only a space can start another run. Otherwise every comma can also start a new
// run and a missing currency makes the reader try every partition of the digits.
const NUMBER = String.raw`\d[\d.,]*(?:(?:\s+[.,]\s*|(?<=[.,])\s+)\d[\d.,]*)*`;
const DATE = String.raw`\d{2}\s*-\s*\d{2}\s*-\s*\d{4}`;
const TIME = String.raw`\d{2}\s*:\s*\d{2}\s*:\s*\d{2}`;
const AMOUNT = String.raw`(?<amount>${NUMBER})\s*vnd\s*l\w{0,2}c\s*(?<date>${DATE})\s*(?<time>${TIME})(?=$|\s|[.,](?!\d))`;
const ACCOUNT_START = String.raw`^tk\s*vcb\s*(?<account>\d{4,})(?:\s+|(?=[+-]))(?<sign>[+-])?\s*`;
// The English recogniser sometimes renders the accents in "sử" as a trailing r.
const USED = String.raw`s(?:ur|\w?)\s*d\w?ng`;
const CARD_NUMBER = String.raw`^th\w?\s*vcb\s*[a-z ]*?\d{6}\s*\.+\s*(?<card>\d{3,4})\s*`;
const CARD_START = String.raw`${CARD_NUMBER}${USED}\s*t\w?i\s*(?<words>.+?)\s*s\w?\s*ti\w?n\s*`;
const ACCOUNT = new RegExp(ACCOUNT_START + AMOUNT, 'd');
const CARD = new RegExp(CARD_START + AMOUNT, 'd');
const HAS_CARD_NUMBER = new RegExp(CARD_NUMBER);
const PREFIX = new RegExp(`(?:${ACCOUNT_START}|${CARD_START})`, 'd');
const VALUE = new RegExp(String.raw`^(?<amount>${NUMBER})\s*vnd\s*l\w{0,2}c`, 'd');
const PAYMENT = new RegExp(
  String.raw`(?:\d{4,}\s*[+-]?\s*|\.+\s*\d{3,4}\s*${USED}.{1,120}?)${NUMBER}\s*vnd\s*l\w{0,2}c\s*\d`,
  'g',
);
const ACCOUNT_ID = /^tk\s*vcb\s*(?<account>\d{4,})(?:\s+|(?=[+-]))/d;
const CARD_ID = new RegExp(CARD_NUMBER, 'd');
const SECOND_START = /\btk\s*[a-z]{2,4}\s*\d{4,}|\bth\w?\s*[a-z]{2,4}\s+[a-z ]*?\d{6}\s*\.+\s*\d{3,4}/;
const MASKED_CARD = /\b\d{6}\s*\.{2,}\s*\d{3,4}\b/;
const FAILED_PAYMENT = /\b(?:khong\s+thanh\s+cong|bi\s+tu\s+choi|that\s+bai)\b/;
const BALANCE_VALUE = new RegExp(String.raw`^([+-]?)\s*(${NUMBER})\s*vnd\b`, 'd');
const FULL_MOMENT = new RegExp(String.raw`${DATE}\s*${TIME}`);

interface Row {
  boxes: TextBox[];
  top: number;
  bottom: number;
}

function toRows(boxes: TextBox[]): Row[] {
  const rows: Row[] = [];
  for (const box of [...boxes].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))) {
    const row = rows[rows.length - 1];
    const first = row?.boxes[0];
    if (row && first && Math.min(first.y + first.h, box.y + box.h) - Math.max(first.y, box.y) >= box.h / 2) {
      row.boxes.push(box);
      row.top = Math.min(row.top, box.y);
      row.bottom = Math.max(row.bottom, box.y + box.h);
    } else rows.push({ boxes: [box], top: box.y, bottom: box.y + box.h });
  }
  for (const row of rows) row.boxes.sort((a, b) => a.x - b.x);
  return rows;
}

function union(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return {
    x,
    y,
    w: Math.max(...rects.map((r) => r.x + r.w)) - x,
    h: Math.max(...rects.map((r) => r.y + r.h)) - y,
  };
}

/** The whole picture as one string, and for each character where it came from. */
function joinRows(rows: Row[]) {
  let text = '';
  const from: { box: TextBox | null; row: number; certainty: number; lineBreak?: 'wrap' | 'gap' }[] = [];
  rows.forEach((row, r) => {
    row.boxes.forEach((box, b) => {
      if (text) {
        text += ' ';
        // A blank block can separate notifications. Never splice digits across it.
        const previous = rows[r - 1];
        const lineBreak = b === 0 && previous ? (row.top - previous.bottom <= box.h * 1.2 ? 'wrap' : 'gap') : undefined;
        from.push({ box: null, row: r, certainty: 1, lineBreak });
      }
      for (let i = 0; i < box.text.length; i++) from.push({ box, row: r, certainty: box.certainty[i] ?? 0 });
      text += box.text;
    });
  });
  return { text, from };
}

/** True when every whitespace run inside `[start, end)` is a line wrap between rows, never a same-line space. */
function onlyLineBreaks(block: string, start: number, end: number, isBreak: (i: number) => boolean): boolean {
  let inSpace = false;
  let hasBreak = false;
  for (let i = start; i < end; i++) {
    if (/\s/.test(block[i]!)) {
      inSpace = true;
      if (isBreak(i)) hasBreak = true;
    } else if (inSpace) {
      if (!hasBreak) return false;
      inSpace = false;
      hasBreak = false;
    }
  }
  return !inSpace || hasBreak;
}

/** Thousands groups of three digits; anything else may have been misread. */
function readNumber(token: string): { value: number; grouped: boolean } {
  const [head = '', ...rest] = token.split(/[.,]/);
  return {
    value: Number(token.replace(/\D/g, '')),
    grouped: head.length >= 1 && head.length <= 3 && rest.every((g) => g.length === 3),
  };
}

/** A wrapped number is accepted only when joining the lines gives one clear thousands-grouped figure. */
function readJoinedNumber(raw: string): { value: number; grouped: boolean } | null {
  const wrapped = /\s/.test(raw);
  const token = raw.replace(/\s+/g, '');
  if (wrapped && !/^\d{1,3}(?:[.,]\d{3})+$/.test(token)) return null;
  const parsed = readNumber(token);
  return Number.isSafeInteger(parsed.value) ? parsed : null;
}

function realMoment(date: string, time: string): boolean {
  const at = new Date(`${date}T${time}Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(`${date}T${time}`);
}

function readCode(rest: string, edge: boolean) {
  const folded = foldChars(rest);
  const ct = /\.\s*ct(?=\s|tu|$)/.exec(folded.text);
  const fragment = !ct && /^[\w-]+(?:\.[\d-]+)*\.?$/.test(folded.text) && (edge || folded.text.includes('.'));
  const dot = ct ? folded.at[ct.index]! : fragment ? -1 : rest.indexOf('.');
  return {
    code: dot < 0 ? rest : rest.slice(0, dot),
    words: dot < 0 ? '' : rest.slice(dot + 1).trim(),
    // At an edge the next row might have completed the reference.
    partial: fragment || (ct ? !/ct\s*(?:tu\s*\S+|\S+\s+\S+)/.test(folded.text.slice(ct.index)) : edge),
  };
}

function readBalance(
  after: string,
  foldedAt: number[],
  foldedOffset: number,
  block: string,
  isBreak: (i: number) => boolean,
) {
  const label = /(?:s[o06]?\s*du(?:\s+tk\s*trich\s*no\s*tam\s*tinh\s*\d+)?|sd|han\s*muc(?:\s*(?:con\s*lai|kha\s*dung\s*tam\s*tinh))?)\s*:?\s*/.exec(after);
  if (!label) return null;
  const valueStart = label.index + label[0].length;
  const value = BALANCE_VALUE.exec(after.slice(valueStart));
  if (!value) return null;
  const [rawStart, rawEnd] = value.indices![2]!;
  const origStart = foldedAt[foldedOffset + valueStart + rawStart]!;
  const origEnd = foldedAt[foldedOffset + valueStart + rawEnd - 1]! + 1;
  if (!onlyLineBreaks(block, origStart, origEnd, isBreak)) return null;
  const number = readJoinedNumber(value[2]!);
  if (!number || (!number.grouped && /[.,]/.test(value[2]!))) return null;
  return value[1] === '-' ? -number.value : number.value;
}

/** Read one notification from its anchor, or return the first failing check. */
function readCard(block: string, edge: boolean, certaintyAt: (i: number) => number, isBreak: (i: number) => boolean, blankAt: number) {
  const folded = foldChars(block);
  const account = ACCOUNT.exec(folded.text);
  const match = account ?? CARD.exec(folded.text);
  if (!match) {
    const prefix = PREFIX.exec(folded.text);
    if (!prefix) {
      if (folded.text.startsWith('tk')) return 'account';
      return HAS_CARD_NUMBER.test(folded.text) ? 'purchase' : 'card-ending';
    }
    return VALUE.test(folded.text.slice(prefix[0].length)) ? 'moment' : 'amount';
  }
  const groups = match.groups!;
  const spans = match.indices!.groups!;
  const original = ([start, end]: [number, number]): [number, number] => [folded.at[start]!, folded.at[end - 1]! + 1];
  if (blankAt >= 0 && blankAt < original(spans.time!)[1]) return 'gap';

  for (const span of [spans.amount!, spans.date!, spans.time!]) {
    const [start, end] = original(span);
    if (!onlyLineBreaks(block, start, end, isBreak)) return 'wrap';
  }

  const amount = readJoinedNumber(groups.amount!);
  if (!amount || amount.value <= 0) return 'amount';
  const [day, month, year] = groups.date!.replace(/\s+/g, '').split('-');
  const date = `${year}-${month}-${day}`;
  const time = groups.time!.replace(/\s+/g, '');

  if (!realMoment(date, time)) return 'moment';
  const amountSpans = [original(spans.amount!), ...(spans.sign ? [original(spans.sign)] : [])];
  function confidence(span: [number, number]) {
    const [start, end] = original(span);
    let lowest = 1;
    for (let i = start; i < end; i++) if (/[0-9+\-\u2010-\u2015\u2212]/.test(block[i]!)) lowest = Math.min(lowest, certaintyAt(i));
    return lowest;
  }
  const magnitude = confidence(spans.amount!);
  const sign = spans.sign ? confidence(spans.sign) : 1;
  const moment = Math.min(confidence(spans.date!), confidence(spans.time!));
  const number = confidence(spans.account ?? spans.card!);
  const doubts: LineDoubt[] = [];
  if (magnitude < AMOUNT_CERTAINTY) doubts.push('certainty');
  if (!amount.grouped) doubts.push('readings');
  if ((account && !groups.sign) || sign < AMOUNT_CERTAINTY) doubts.push('direction');
  if (moment < AMOUNT_CERTAINTY) doubts.push('moment');
  if (number < AMOUNT_CERTAINTY) doubts.push('account');

  const end = match[0].length;
  const ref = /ref\s*[:.]?\s*/.exec(folded.text.slice(end));
  const after = folded.text.slice(end, ref ? end + ref.index : undefined);
  const balanceAfter = readBalance(after, folded.at, end, block, isBreak);
  const digits = account ? groups.account! : groups.card!;
  const last4 = digits.length >= 4 ? digits.slice(-4) : null;
  const start = ref ? folded.at[end + ref.index + ref[0].length] ?? block.length : block.length;
  const tail = account ? readCode(block.slice(start).trim(), edge)
    : { words: block.slice(...original(spans.words!)).trim(), code: null, partial: false };
  const { code, words } = cleanBankText({ code: tail.code, words: tail.words, last4 }, groups.account);
  const idEnd = (spans.account ?? spans.card)![1];
  const spliced =
    SECOND_START.test(folded.text.slice(1)) ||
    MASKED_CARD.test(folded.text.slice(idEnd)) ||
    (folded.text.match(/\bs\w?\s*ti\w?n\b/g)?.length ?? 0) > 1 ||
    (folded.text.match(/\bvnd\s*l\w{0,2}c\b/g)?.length ?? 0) > 1;
  const failed = FAILED_PAYMENT.test(folded.text);
  if (spliced && !doubts.includes('account')) doubts.push('account');
  if (
    spliced ||
    failed ||
    (edge && tail.partial) ||
    (ref && (!code || tail.partial)) ||
    (balanceAfter === null && /s[o06]?\s*du|sd|han\s*muc/.test(after))
  ) {
    doubts.push('incomplete');
  }

  let certainty = 1;
  for (let i = 0; i < block.length; i++) certainty = Math.min(certainty, certaintyAt(i));
  return {
    amountSpans,
    line: {
      bank: 'VCB' as const,
      kind: account ? ('account' as const) : ('card' as const),
      last4,
      certainty,
      ...(failed || spliced ? { unsafeToMerge: true } : {}),
      cut: edge,
      date,
      time,
      // A card message has no sign: it reports a purchase.
      direction: account && !groups.sign ? null : groups.sign === '+' ? ('in' as const) : ('out' as const),
      amount: amount.value,
      currency: 'VND',
      balanceAfter,
      code,
      words,
      doubts,
    },
  };
}

// Only these independently verified fields may seed a manual entry. Never use a balance.
function manualFields(block: string, certaintyAt: (i: number) => number) {
  const { text, at } = foldChars(block);
  const certain = (start: number, end: number) => {
    for (let i = start; i < end; i++) {
      if (/[\d+-]/.test(text[i]!) && certaintyAt(at[i]!) < AMOUNT_CERTAINTY) return false;
    }
    return true;
  };
  const fields: Pick<UnreadCard, 'last4' | 'date' | 'time' | 'exactTime' | 'amount' | 'direction' | 'words'> = {};
  const accountId = ACCOUNT_ID.exec(text);
  const cardId = accountId ? null : CARD_ID.exec(text);
  if (accountId?.groups!.account && certain(...accountId.indices!.groups!.account!)) {
    fields.last4 = accountId.groups!.account.slice(-4);
  } else if (cardId?.groups!.card && cardId.groups!.card.length === 4 && certain(...cardId.indices!.groups!.card!)) {
    fields.last4 = cardId.groups!.card;
  }
  const moment = /vnd\s*l\w{0,2}c\s*(\d{2})-(\d{2})-(\d{4})(?:\s*(\d{2}:\d{2}:\d{2})(?!\d))?/d.exec(text);
  if (moment && certain(moment.indices![1]![0], moment.indices![3]![1])) {
    const date = `${moment[3]}-${moment[2]}-${moment[1]}`;
    if (realMoment(date, '00:00:00')) fields.date = date;
    if (moment[4] && realMoment(date, moment[4]) && certain(...moment.indices![4]!)) {
      fields.time = moment[4].slice(0, 5);
      fields.exactTime = moment[4];
    }
  }
  const prefix = PREFIX.exec(text);
  if (prefix?.indices!.groups!.words) {
    const [wStart, wEnd] = prefix.indices!.groups!.words;
    const rawWords = block.slice(at[wStart]!, at[wEnd - 1]! + 1).trim();
    if (rawWords) fields.words = rawWords;
  } else if (accountId) {
    const ref = /ref\s*[:.]?\s*/.exec(text);
    if (ref) {
      const start = at[ref.index + ref[0].length] ?? block.length;
      const tail = readCode(block.slice(start).trim(), false);
      if (tail.words) fields.words = tail.words;
    }
  }
  if (!prefix) return fields;
  const sign = prefix.indices!.groups!.sign;
  if (prefix.groups!.card) fields.direction = 'out';
  if (sign && certain(...sign)) fields.direction = prefix.groups!.sign === '+' ? 'in' : 'out';
  const offset = prefix[0].length;
  const raw = VALUE.exec(text.slice(offset))?.groups!.amount;
  if (raw && !/\s/.test(raw) && certain(offset, offset + raw.length)) {
    const amount = readJoinedNumber(raw);
    if (amount?.grouped && amount.value > 0) fields.amount = amount.value;
  }
  return fields;
}

export function parseVcbList(picture: PictureText, pictureIndex: number, identity?: string): PictureLines {
  const rows = toRows(picture.boxes);
  const { text, from } = joinRows(rows);
  const folded = foldChars(text);
  const anchors = [...folded.text.matchAll(ANCHOR)].map((m) => folded.at[m.index]!);
  const headers = [...folded.text.matchAll(/vcb\s*digibank|bien\s*d\w*ng\s*s[o6]?\s*du/g)].map((m) => folded.at[m.index]!);
  const heights = picture.boxes.map((b) => b.h).sort((a, b) => a - b);
  const rowHeight = heights[Math.floor(heights.length / 2)] ?? 0;

  const lines: BankLine[] = [];
  const unread: UnreadCard[] = [];
  const blocks: [number, number][] = [];
  anchors.forEach((start, i) => {
    const first = from[start]!.row;
    const next = anchors[i + 1] ?? text.length;
    let end = Math.min(next, headers.find((pos) => pos > start) ?? text.length);
    while (end > start && /\s/.test(text[end - 1]!)) end--;
    let last = from[end - 1]!.row;
    // A large blank is evidence only after a complete reference, never mid-value.
    for (let r = first + 1; r <= last; r++) {
      if (rows[r]!.top - rows[r - 1]!.bottom <= rowHeight * 1.2) continue;
      const boundary = from.findIndex((f) => f.row === r);
      const prefix = foldChars(text.slice(start, boundary)).text;
      if (/\.ct\s*tu\s+\S+.*\btoi\s+\S+/.test(prefix)) {
        last = r - 1;
        end = boundary;
        break;
      }
    }
    blocks.push([start, end]);
    const card = union(rows.slice(first, last + 1).flatMap((r) => r.boxes));
    const edge = card.y + card.h >= picture.height - rowHeight && next === text.length;
    const block = text.slice(start, end);
    const gap = from.slice(start, end).findIndex((f) => f.lineBreak === 'gap');
    const certaintyAt = (at: number) => from[start + at]!.certainty;
    const read = readCard(
      block,
      edge,
      certaintyAt,
      (at) => from[start + at]!.lineBreak === 'wrap',
      gap,
    );
    if (typeof read === 'string') {
      const cutOff = card.y <= rowHeight || card.y + card.h >= picture.height - rowHeight;
      const fullMoment = FULL_MOMENT.test(foldChars(text.slice(start, end)).text);
      if (!cutOff || fullMoment) {
        const fields = manualFields(gap < 0 ? block : block.slice(0, gap), certaintyAt);
        const kind = /^tk/i.test(block) ? 'account' : 'card';
        unread.push({ ...card, ...fields, kind, reason: read });
      }
      return;
    }
    const amountBoxes = read.amountSpans.flatMap(([a, b]) => from.slice(start + a, start + b).flatMap((f) => f.box ?? []));
    lines.push({
      id: `${pictureIndex}:${lines.length}`,
      ...read.line,
      seen: [{ picture: pictureIndex, card, amount: union(amountBoxes) }],
    });
  });
  // An amount beside its account number, but without a readable anchor, is still a payment.
  const payments = [...folded.text.matchAll(PAYMENT)].map((m) => folded.at[m.index]!);
  const own = blocks.map(([start, end]) => payments.find((at) => at >= start && at < end));
  for (const at of anchors.length ? payments : []) if (!own.includes(at)) {
    unread.push({ ...union(rows[from[at]!.row]!.boxes), kind: text[at] === '.' ? 'card' : 'account', reason: 'anchor' });
  }
  return { picture: pictureIndex, ...(identity === undefined ? {} : { identity }), known: anchors.length > 0, lines, unread };
}
