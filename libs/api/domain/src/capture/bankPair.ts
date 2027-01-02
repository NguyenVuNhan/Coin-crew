// Pairs the lines of a bank list with CoinCrew's records, one to one, best evidence first.
import type { BankCandidate, BankLineInput, LineState } from '@cc/core-capture';

export interface PairInput {
  id: string;
  line: BankLineInput;
  walletId: string | null;
  notSame: string[]; // `${kind}:${id}`
  keepMine: string | null; // accepted kind:id
  chosen: string | null; // `${kind}:${id}`
}

export interface PairResult {
  id: string;
  state: LineState;
  match: BankCandidate | null;
  options: BankCandidate[];
}

export function walletForLine(
  line: Pick<BankLineInput, 'last4'>,
  accounts: { source: string; last4: string; walletId: string }[],
): string | null {
  const same = accounts.filter((a) => a.last4 === line.last4);
  const own = same.filter((a) => a.source === 'picture:VCB');
  const wallets = new Set((own.length ? own : same.filter((a) => a.source.includes('VCB'))).map((a) => a.walletId));
  return wallets.size === 1 ? [...wallets][0]! : null;
}

const keyOf = (c: BankCandidate) => `${c.kind}:${c.id}`;
const dayOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

interface Line extends PairInput {
  day: number;
  ms: number;
  result: PairResult | null;
}

interface Entry {
  c: BankCandidate;
  day: number;
  ms: number;
  used: boolean;
}

/** Does this line and record qualify for the rank? A line without a wallet takes any wallet. */
const RANKS: { rank: 2 | 3 | 4 | 5; state: LineState; fits: (l: Line, r: Entry) => boolean }[] = [
  { rank: 2, state: 'matched', fits: (l, r) => sameWallet(l, r) && r.c.hasTime && Math.abs(l.ms - r.ms) <= 600_000 },
  { rank: 3, state: 'matched', fits: (l, r) => sameWallet(l, r) && l.day === r.day },
  { rank: 4, state: 'different_date', fits: (l, r) => sameWallet(l, r) && Math.abs(l.day - r.day) === 1 },
  { rank: 5, state: 'different_wallet', fits: (l, r) => l.walletId !== null && l.walletId !== r.c.walletId && l.day === r.day },
];

function sameWallet(l: Line, r: Entry): boolean {
  return l.walletId === null || l.walletId === r.c.walletId;
}

function take(line: Line, record: Entry, state: LineState): void {
  record.used = true;
  let settled: LineState = record.c.kind === 'item' ? 'waiting' : state;
  const key = keyOf(record.c);
  const accepted = line.keepMine === key || line.chosen === key;
  if (accepted && (settled === 'different_date' || settled === 'different_wallet')) settled = 'matched';
  if (settled === 'matched' && (!line.walletId || !line.line.time)) settled = 'unsure';
  line.result = { id: line.id, state: settled, match: record.c, options: [] };
}

function agrees(line: BankLineInput, c: BankCandidate, anyAmount = false): boolean {
  return (anyAmount || c.amount === line.amount) && c.currency === line.currency && c.direction === line.direction;
}

/** Each unused line with the unused records it could be. */
function edges(lines: Line[], records: Entry[], fits: (l: Line, r: Entry) => boolean): Map<Line, Entry[]> {
  const found = new Map<Line, Entry[]>();
  for (const l of lines) {
    if (l.result) continue;
    const near = records.filter(
      (r) =>
        !r.used &&
        agrees(l.line, r.c) &&
        fits(l, r) &&
        !l.notSame.includes(keyOf(r.c)),
    );
    if (near.length) found.set(l, near);
  }
  return found;
}

function only<T>(items: T[], distance: (item: T) => number): T | null {
  const best = Math.min(...items.map(distance));
  const nearest = items.filter((i) => distance(i) === best);
  return nearest.length === 1 ? nearest[0]! : null;
}

/** Lines and records that are each other's single nearest in time are paired, again and again. */
function takeNearest(lines: Line[], records: Entry[], fits: (l: Line, r: Entry) => boolean): void {
  for (let found = true; found; ) {
    found = false;
    const graph = edges(lines, records, fits);
    const back = new Map<Entry, Line[]>();
    for (const [l, near] of graph) for (const r of near) back.set(r, [...(back.get(r) ?? []), l]);
    for (const [l, near] of graph) {
      if (l.walletId === null) continue;
      const r = only(near, (x) => Math.abs(l.ms - x.ms));
      if (!r || r.used || only(back.get(r)!, (x) => Math.abs(x.ms - r.ms)) !== l) continue;
      take(l, r, 'matched');
      found = true;
    }
  }
}

function settleRank(lines: Line[], records: Entry[], { rank, state, fits }: (typeof RANKS)[number]): void {
  if (rank === 2) takeNearest(lines, records, fits);
  const graph = edges(lines, records, fits);
  const back = new Map<Entry, Line[]>();
  for (const [l, near] of graph) for (const r of near) back.set(r, [...(back.get(r) ?? []), l]);
  const seen = new Set<Line>();
  for (const start of graph.keys()) {
    if (seen.has(start)) continue;
    const group: Line[] = [start];
    const theirs = new Set<Entry>();
    seen.add(start);
    for (let i = 0; i < group.length; i++) {
      for (const r of graph.get(group[i]!)!) {
        theirs.add(r);
        for (const l of back.get(r)!) {
          if (!seen.has(l)) {
            seen.add(l);
            group.push(l);
          }
        }
      }
    }
    if (group.length === 1 && theirs.size === 1) {
      take(start, [...theirs][0]!, state);
      continue;
    }
    // Still tied: as many lines as there are records are unsure, oldest first.
    const options = [...theirs].sort((a, b) => a.ms - b.ms);
    for (const l of group.sort((a, b) => a.ms - b.ms).slice(0, options.length)) {
      const eligible = new Set(graph.get(l)!);
      l.result = { id: l.id, state: 'unsure', match: null, options: options.filter((r) => eligible.has(r)).map((r) => r.c) };
    }
    for (const r of options) r.used = true;
  }
}

export interface SavedReference {
  key: string; // kind:id
  origin: 'inbox' | 'history'; // inbox only for this line's own waiting item or its confirmed transaction
}

export function pairLines(lines: PairInput[], candidates: BankCandidate[], savedRefs: Map<string, SavedReference>): PairResult[] {
  const all: Line[] = lines.map((l) => ({
    ...l,
    day: dayOf(l.line.date),
    ms: Date.parse(`${l.line.date}T${l.line.time}+07:00`),
    result: null,
  }));
  const unique = new Map(candidates.map((c) => [keyOf(c), c]));
  const records: Entry[] = [...unique.values()].map((c) => ({ c, day: dayOf(c.at.slice(0, 10)), ms: Date.parse(c.at), used: false }));
  const byKey = new Map(records.map((r) => [keyOf(r.c), r]));
  const own = new Set<Line>();

  function claim(l: Line, key: string) {
    const r = byKey.get(key);
    const ref = savedRefs.get(l.line.refKey);
    const isOwn = ref?.origin === 'inbox' && ref.key === key && (r?.c.kind === 'item' || r?.c.kind === 'transaction');
    // The person may have typed the right amount into the line's own item, or that item still waits for one.
    if (!r || r.used || !agrees(l.line, r.c, isOwn && (l.line.doubts.includes('amount') || (r.c.kind === 'item' && !r.c.amount)))) {
      l.result = { id: l.id, state: 'unsure', match: null, options: [] };
      return;
    }
    if (isOwn) own.add(l);
    take(l, r, 'matched');
  }
  for (const l of all) {
    if (l.chosen && !l.notSame.includes(l.chosen)) claim(l, l.chosen);
  }
  for (const l of all) {
    const ref = savedRefs.get(l.line.refKey);
    if (!l.result && ref && !l.notSame.includes(ref.key)) claim(l, ref.key);
  }
  for (const rank of RANKS) settleRank(all, records, rank);

  return all.map((l) => {
    const result = l.result ?? { id: l.id, state: 'missing' as const, match: null, options: [] };
    return l.line.doubts.length && !own.has(l) ? { ...result, state: 'unsure' as const } : result;
  });
}
