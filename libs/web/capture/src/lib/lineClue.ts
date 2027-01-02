// The one clue a line's sheet shows: the first that applies (design §7 and §8).
import type { PersonKey } from '@cc/core';
import { foldVi, type CheckedLine } from '@cc/core-capture';
import type { PersonSummary } from '@cc/core-groups';

export interface ClueDebt {
  name: string;
  personKey: PersonKey;
  tripId: string | null; // null: what the person owes over all groups together
  group: string | null;
  exact: boolean;
}

export type LineClue =
  | { kind: 'owes'; person: string; personKey: PersonKey; tripId: string | null; group: string | null }
  | { kind: 'maybe'; people: ClueDebt[] }
  | { kind: 'usual'; categoryId: string; count: number }
  | { kind: 'before'; title: string }
  | { kind: 'nearby'; entries: { title: string; time: string }[] }
  | { kind: 'nobody' }
  | null;

/** How far from the line's amount a debt may be and still be named, in đồng. */
const CLOSE = 1000;

/** Debts toward the caller that could be this money. */
function debts(line: CheckedLine, people: PersonSummary[]): ClueDebt[] {
  const words = ` ${foldVi(line.words).toLowerCase()} `;
  const inWords = (name: string) => words.includes(` ${foldVi(name).toLowerCase()} `);
  const found: (ClueDebt & { named: boolean })[] = [];
  for (const person of people) {
    const name = person.nickname ?? person.name;
    const named = inWords(person.name) || (!!person.nickname && inWords(person.nickname));
    const add = (tripId: string | null, group: string | null, amount: number) => {
      const off = Math.abs(amount - line.amount);
      if (off <= CLOSE) found.push({ name, personKey: person.key, tripId, group, exact: off === 0, named });
    };
    for (const item of person.items) {
      if (item.amount > 0) add(item.tripId, item.tripName, item.amount);
    }
    // A payment over several groups can only be recorded when every open item runs toward the caller.
    if (person.items.length > 1 && person.items.every((i) => i.amount > 0)) {
      const total = person.items.reduce((sum, i) => sum + i.amount, 0);
      if (total === line.amount) add(null, null, total);
    }
  }
  return found
    .sort((a, b) => Number(b.exact) - Number(a.exact) || Number(b.named) - Number(a.named))
    .map(({ named: _, ...debt }) => debt);
}

export function lineClue(line: CheckedLine, people: PersonSummary[]): LineClue {
  const moneyIn = line.direction === 'in' && line.currency === 'VND';
  if (moneyIn) {
    const found = debts(line, people);
    const exact = found.filter((d) => d.exact);
    const one = exact.length === 1 ? exact[0]! : null;
    if (one?.tripId) {
      return { kind: 'owes', person: one.name, personKey: one.personKey, tripId: one.tripId, group: one.group };
    }
    if (found.length) return { kind: 'maybe', people: found };
  }
  if (line.usual) return { kind: 'usual', ...line.usual };
  if (line.direction === 'in' && line.before) return { kind: 'before', title: line.before.title };
  if (line.nearby.length) return { kind: 'nearby', entries: line.nearby };
  return moneyIn ? { kind: 'nobody' } : null;
}
