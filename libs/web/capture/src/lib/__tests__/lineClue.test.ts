import { describe, expect, it } from 'vitest';
import type { PersonSummary } from '@cc/core-groups';
import { checkedLine } from '../../test/pictures';
import { lineClue } from '../lineClue';

const person = (name: string, ...amounts: number[]): PersonSummary => ({
  key: `p:${name}`, name, nickname: null, userId: null, groupLabel: null, total: 0, waiting: [], linked: [],
  items: amounts.map((amount, i) => ({ tripId: `t${i}`, tripName: `Group ${i}`, kind: 'group', amount, oldestOpenAt: '2026-08-01' })),
});
const money = (over = {}) => checkedLine('a', { direction: 'in', amount: 240_000, words: 'CK tu NGUYEN AN', ...over });

describe('lineClue', () => {
  it('names the one person and group owing exactly this amount, before anything else', () => {
    const clue = lineClue(money({ before: { title: 'Lunch' } }), [person('Minh', 240_000), person('Lan', -240_000)]);
    expect(clue).toMatchObject({ kind: 'owes', person: 'Minh', tripId: 't0', group: 'Group 0' });
  });

  it('several with this amount, or one person over several groups, are only possibilities', () => {
    expect(lineClue(money(), [person('Minh', 240_000), person('An', 240_000)])).toMatchObject({
      kind: 'maybe', people: [{ name: 'An' }, { name: 'Minh' }],
    });
    expect(lineClue(money(), [person('Minh', 140_000, 100_000)])).toMatchObject({
      kind: 'maybe', people: [{ name: 'Minh', tripId: null, exact: true }],
    });
    // A debt the other way could not be recorded as one payment.
    expect(lineClue(money(), [person('Minh', 340_000, -100_000)])).toEqual({ kind: 'nobody' });
  });

  it('names a debt within 1.000 as close, never as exact', () => {
    expect(lineClue(money(), [person('Minh', 239_000)])).toMatchObject({ kind: 'maybe', people: [{ exact: false }] });
    expect(lineClue(money(), [person('Minh', 238_999)])).toEqual({ kind: 'nobody' });
  });

  it('falls to the usual category, the sender before, the entries nearby, then nothing', () => {
    const nearby = [{ title: 'Parking', time: '17:45' }];
    const out = { direction: 'out' as const };
    expect(lineClue(money({ ...out, usual: { categoryId: 'food', count: 4 }, nearby }), [])).toMatchObject({ kind: 'usual' });
    expect(lineClue(money({ before: { title: 'Lunch' }, nearby }), [])).toEqual({ kind: 'before', title: 'Lunch' });
    expect(lineClue(money({ ...out, nearby }), [])).toEqual({ kind: 'nearby', entries: nearby });
    expect(lineClue(money(out), [])).toBeNull();
    expect(lineClue(money(), [])).toEqual({ kind: 'nobody' });
  });
});
