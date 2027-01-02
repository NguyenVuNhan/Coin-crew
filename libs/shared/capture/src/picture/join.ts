// Joins the lines of several pictures and checks them against the balances. Runs on the device.
import type { LineDoubt, BankGap, BankLine, PictureLines, Sighting, UnreadCard } from './lines';
import { cleanBankText, foldChars, referenceSource } from './words';

export type UnreadEntry = UnreadCard & { picture: number; position: number };

export interface JoinedLines {
  lines: BankLine[]; // newest first
  gaps: BankGap[];
  noBalance: string[]; // last four digits of the accounts, `-` when not shown
  unreadCards: number;
  unknownPictures: number[];
  confirmed?: string[]; // ids of lines whose amount the person confirmed
}

const moment = (l: BankLine) => `${l.date}T${l.time}`;
const signed = (l: BankLine) => (l.direction === 'out' ? -l.amount : l.amount);
const account = (l: BankLine) => `${l.kind}|${l.last4 ?? '-'}`;
const codeOf = (l: BankLine) => l.code?.toUpperCase().replace(/\s+/g, '') ?? null;

const wordsOf = (l: BankLine) => foldChars(l.words).text.replace(/\s+/g, '');
const sameAmount = (a: BankLine, b: BankLine) =>
  a.amount === b.amount && a.direction !== null && a.direction === b.direction;

function compatible(a: BankLine, b: BankLine): boolean {
  if (a.unsafeToMerge || b.unsafeToMerge) return false;
  if (!a.last4 || account(a) !== account(b) || moment(a) !== moment(b) || a.currency !== b.currency) return false;
  if (a.seen.some((s) => b.seen.some((t) => t.picture === s.picture))) return false;
  const [x, y] = [codeOf(a), codeOf(b)];
  const [u, v] = [wordsOf(a), wordsOf(b)];
  if (a.doubts.includes('incomplete')) return false;
  // A second payment would have changed the balance, so only the words were misread.
  if (x && x === y && sameAmount(a, b) && a.balanceAfter !== null && a.balanceAfter === b.balanceAfter &&
    !b.doubts.includes('incomplete')) return true;
  if (b.cut && !a.cut) {
    // What the edge took from the code or the words, the whole card has.
    const rest = x && y && x.startsWith(y + '.') ? wordsOf({ ...a, words: cleanBankText({ ...a, code: null, words: x.slice(y.length + 1) }).words }) : '';
    return sameAmount(a, b) && (!y || !!x?.startsWith(y)) && (!v || u.startsWith(v) || (rest !== '' && (rest + '.' + u).startsWith(v))) &&
      (a.balanceAfter === null || b.balanceAfter === null || a.balanceAfter === b.balanceAfter);
  }
  if (b.doubts.includes('incomplete')) return false;
  if (u && v && u !== v) return false;
  if (x && y) return x === y;
  return sameAmount(a, b) && a.balanceAfter !== null && a.balanceAfter === b.balanceAfter;
}

// Incomplete or absent identifiers cannot prove overlap. Surface both candidates.
function ambiguous(a: BankLine, b: BankLine) {
  if (account(a) !== account(b) || moment(a) !== moment(b)) return false;
  const apart = !a.seen.some((s) => b.seen.some((t) => t.picture === s.picture));
  // Seen in different pictures only: a misread copy, unless the balances show two payments.
  if (apart && (a.balanceAfter === null || a.balanceAfter === b.balanceAfter || b.balanceAfter === null)) return true;
  if (!sameAmount(a, b)) return false;
  const [x, y] = [codeOf(a), codeOf(b)];
  if (x && y && x !== y) {
    return (a.doubts.includes('incomplete') && y.startsWith(x)) ||
      (b.doubts.includes('incomplete') && x.startsWith(y));
  }
  const [u, v] = [wordsOf(a), wordsOf(b)];
  return !u || !v || u === v;
}

function mark(line: BankLine, doubt: LineDoubt) {
  if (!line.doubts.includes(doubt)) line.doubts.push(doubt);
}

function merge(a: BankLine, b: BankLine): BankLine {
  const preferB = b.certainty > a.certainty || (b.certainty === a.certainty && b.id < a.id);
  const best = preferB ? b : a;
  const balanceConflict = a.doubts.includes('balanceConflict') || b.doubts.includes('balanceConflict') ||
    (a.balanceAfter !== null && b.balanceAfter !== null && a.balanceAfter !== b.balanceAfter);
  const merged: BankLine = {
    ...best,
    id: a.id,
    code: a.code ?? b.code,
    // What the edge cut off is shorter, however certain it was read.
    words: b.cut && !a.cut ? a.words || b.words : best.words || a.words || b.words,
    cut: false,
    balanceAfter: balanceConflict ? null : a.balanceAfter ?? b.balanceAfter,
    doubts: best.doubts.filter((d) => d !== 'incomplete' || a.doubts.includes(d) && b.doubts.includes(d)),
    seen: [...a.seen, ...b.seen],
  };
  if (balanceConflict) mark(merged, 'balanceConflict');
  if (a.amount !== b.amount || a.doubts.includes('readings') || b.doubts.includes('readings')) mark(merged, 'readings');
  if (a.direction !== b.direction || a.doubts.includes('direction') || b.doubts.includes('direction')) mark(merged, 'direction');
  if (a.doubts.includes('overlap') || b.doubts.includes('overlap')) mark(merged, 'overlap');
  return merged;
}

/** Newest first; two lines of the same second keep the order the bank shows them in. */
function newestFirst(a: BankLine, b: BankLine): number {
  if (moment(a) !== moment(b)) return moment(a) < moment(b) ? 1 : -1;
  for (const s of a.seen) {
    const t = b.seen.find((o) => o.picture === s.picture);
    if (t) return s.card.y - t.card.y;
  }
  return 0;
}

/** Were the two cards neighbours in one picture, with nothing unreadable between them? */
function neighbours(a: BankLine, b: BankLine, pictures: PictureLines[]): boolean {
  return a.seen.some((s: Sighting) =>
    b.seen.some((t) => {
      if (s.picture !== t.picture) return false;
      const [top, bottom] = [Math.min(s.card.y, t.card.y), Math.max(s.card.y, t.card.y)];
      const unread = pictures.find((p) => p.picture === s.picture)?.unread ?? [];
      return !unread.some((u) => u.y > top && u.y < bottom);
    }),
  );
}

/** Adds the doubt `balance` to copies of the lines and returns them with the gaps. */
function checkBalances(lines: BankLine[], pictures: PictureLines[], confirmed: Set<string>) {
  const checked = lines.map((l) => ({
    ...l,
    doubts: l.doubts.filter((d) => d !== 'balance' &&
      !(confirmed.has(l.id) && (d === 'certainty' || d === 'readings' || d === 'balanceConflict'))),
  }));
  const gaps: BankGap[] = [];
  const noBalance = new Set<string>();
  const newer = new Map<string, BankLine>();
  for (const earlier of checked) {
    if (earlier.balanceAfter === null) noBalance.add(earlier.last4 ?? '-');
    if (!earlier.last4) continue;
    const later = newer.get(account(earlier));
    newer.set(account(earlier), earlier);
    if (!later || !later.direction || later.balanceAfter === null || earlier.balanceAfter === null) continue;
    const amount = later.balanceAfter - earlier.balanceAfter - signed(later);
    if (amount === 0) continue;
    const card = later.kind === 'card';
    if (!card && neighbours(later, earlier, pictures)) {
      for (const line of [later, earlier]) {
        if (!confirmed.has(line.id) && !line.doubts.includes('balance')) line.doubts.push('balance');
      }
    } else {
      const [from, to] = [moment(earlier), moment(later)];
      if (from === to) continue;
      gaps.push({ id: `${account(later)}|${from}|${to}`, last4: later.last4, from, to, amount, hint: card });
    }
  }
  return { lines: checked, gaps, noBalance: [...noBalance] };
}

const foldWords = (text: string) => foldChars(text).text.replace(/\s+/g, '');

/**
 * Unread notifications that are not already read in another picture, deduplicated only when
 * date, time to the second, and card or account ending were all read and nothing conflicts.
 */
export function unreadInPictures(pictures: PictureLines[], lines: BankLine[]): UnreadEntry[] {
  const unique = new Map<string | number, PictureLines>();
  for (const p of pictures) {
    const id = p.identity ?? p.picture;
    if (!unique.has(id)) unique.set(id, p);
  }
  const kept: { entry: UnreadEntry; card: UnreadCard; pictures: Set<number> }[] = [];
  for (const p of unique.values()) {
    const positions = [...p.lines.map((l) => l.seen[0]!.card), ...p.unread].sort((a, b) => a.y - b.y);
    const otherLines = lines.filter((l) => l.last4 && !l.seen.some((s) => s.picture === p.picture));
    const usedLines = new Set<number>();
    for (const card of p.unread) {
      const certainId = Boolean(card.kind && card.last4 && card.date && card.exactTime);
      if (certainId) {
        const covered = otherLines.findIndex(
          (l, idx) =>
            !usedLines.has(idx) &&
            l.doubts.length === 0 &&
            (!card.words || foldWords(cleanBankText({ code: null, words: card.words, last4: card.last4 ?? null }).words) === wordsOf(l)) &&
            l.kind === card.kind &&
            l.last4 === card.last4 &&
            l.date === card.date &&
            l.time === card.exactTime &&
            (card.amount === undefined || card.amount === l.amount) &&
            (card.direction === undefined || l.direction === null || card.direction === l.direction),
        );
        if (covered >= 0) {
          usedLines.add(covered);
          continue;
        }
        const duplicate = kept.find(
          (k) =>
            !k.pictures.has(p.picture) &&
            k.card.kind === card.kind &&
            k.card.last4 === card.last4 &&
            k.card.date === card.date &&
            k.card.exactTime === card.exactTime &&
            (!k.card.words || !card.words || foldWords(k.card.words) === foldWords(card.words)) &&
            (k.card.amount === undefined || card.amount === undefined || k.card.amount === card.amount) &&
            (k.card.direction === undefined || card.direction === undefined || k.card.direction === card.direction),
        );
        if (duplicate) {
          duplicate.pictures.add(p.picture);
          continue;
        }
      }
      kept.push({
        entry: { ...card, picture: p.picture + 1, position: positions.indexOf(card) + 1 },
        card,
        pictures: new Set([p.picture]),
      });
    }
  }
  return kept.map((k) => k.entry);
}

export function joinPictures(pictures: PictureLines[]): JoinedLines {
  const joined: BankLine[] = [];
  // Establish the whole cards first. A fragment must never choose between two wholes.
  const all = pictures.flatMap((p) => p.lines);
  const priority = (l: BankLine) => l.cut ? 2 : l.code ? 0 : 1;
  for (const line of all.sort((a, b) => priority(a) - priority(b) || a.id.localeCompare(b.id))) {
    const possible = joined.filter((j) => compatible(j, line));
    if (possible.length === 1) {
      const previous = possible[0]!;
      joined[joined.indexOf(previous)] = merge(previous, line);
    } else {
      const copy = { ...line, doubts: [...line.doubts] };
      for (const other of joined) {
        if (possible.includes(other) || ambiguous(other, copy)) {
          mark(copy, 'overlap');
          mark(other, 'overlap');
        }
      }
      joined.push(copy);
    }
  }
  joined.sort(newestFirst);
  const bySource = new Map<string, BankLine>();
  for (const line of joined) {
    const source = referenceSource(line);
    const previous = bySource.get(source);
    if (previous) {
      mark(line, 'overlap');
      mark(previous, 'overlap');
    }
    bySource.set(source, line);
  }
  return {
    ...checkBalances(joined, pictures, new Set()),
    unreadCards: unreadInPictures(pictures, joined).length,
    unknownPictures: pictures.filter((p) => !p.known).map((p) => p.picture),
  };
}

export function correctAmount(joined: JoinedLines, pictures: PictureLines[], lineId: string, amount: number): JoinedLines {
  const confirmed = [...new Set([...(joined.confirmed ?? []), lineId])];
  const lines = joined.lines.map((l) => (l.id === lineId ? { ...l, amount } : l));
  return { ...joined, ...checkBalances(lines, pictures, new Set(confirmed)), confirmed };
}
