import { describe, expect, it } from 'vitest';
import type { BankGap, BankLineInput, LineState, SavedGap } from '@cc/core-capture';
import { checkedUpTo, settleGaps } from '../src';

const at = (time: string) => `2026-08-30T${time}`;
const gap = (from: string, to: string, amount: number, over: Partial<BankGap> = {}): BankGap => ({
  id: `7890|${at(from)}|${at(to)}`, last4: '7890', from: at(from), to: at(to), amount, hint: false, ...over,
});
const line = (time: string, amount: number, over: Partial<BankLineInput> = {}): BankLineInput => ({
  refKey: time, kind: 'account', last4: '7890', date: '2026-08-30', time,
  direction: 'out', amount, currency: 'VND', code: null, words: '', doubts: [], ...over,
});
const saved = (g: BankGap, accepted = false): SavedGap => ({ ...g, accepted });

describe('settleGaps', () => {
  const open = saved(gap('09:00:00', '12:00:00', -120000));

  it('pictures added later close a gap of 120000 when their lines add up to it, and shrink it otherwise', () => {
    const all = [line('10:00:00', 80000), line('11:00:00', 40000)];
    const inside = [gap('10:00:00', '11:00:00', -5)];
    expect(settleGaps([open], inside, all, false)).toEqual([]);
    expect(settleGaps([open], [], [all[0]!], false)).toEqual([{ ...open, amount: -40000 }]);
    // Lines of another account, or on the edges, change nothing.
    const others = [line('10:00:00', 80000, { last4: '1111' }), line('09:00:00', 80000), line('12:00:00', 80000)];
    expect(settleGaps([open], [], others, false)).toEqual([open]);
  });

  it('adds an incoming gap outside the saved ones', () => {
    const later = gap('13:00:00', '14:00:00', -7000);
    expect(settleGaps([open], [later], [], false)).toEqual([open, saved(later)]);
  });

  it('a complete reading replaces the gaps and keeps the accepted ones', () => {
    const kept = gap('13:00:00', '14:00:00', -7000);
    const before = [open, saved(kept, true)];
    const fresh = gap('15:00:00', '16:00:00', -1);
    expect(settleGaps(before, [kept, fresh], [], true)).toEqual([saved(kept, true), saved(fresh)]);
  });
});

describe('checkedUpTo', () => {
  const checked = (time: string, state: LineState = 'matched', walletId: string | null = 'bank', done = false) => ({
    id: time, state, match: null, options: [], line: line(time, 1000), walletId, done,
  });

  it('is the newest line with everything older matched or done', () => {
    const lines = [checked('09:00:00'), checked('10:00:00', 'missing', 'bank', true), checked('11:00:00'), checked('12:00:00', 'missing')];
    expect(checkedUpTo(lines, [], 0)).toEqual([{ walletId: 'bank', at: at('11:00:00') }]);
  });

  it('checked up to never passes an open gap, a missing line or an unread card', () => {
    const lines = [checked('09:00:00'), checked('12:00:00'), checked('13:00:00')];
    const hole = gap('09:00:00', '12:00:00', -1);
    expect(checkedUpTo(lines, [saved(hole)], 0)).toEqual([{ walletId: 'bank', at: at('09:00:00') }]);
    expect(checkedUpTo(lines, [saved(hole, true)], 0)).toEqual([{ walletId: 'bank', at: at('13:00:00') }]);
    expect(checkedUpTo([checked('09:00:00', 'unsure'), checked('12:00:00')], [], 0)).toEqual([]);
    expect(checkedUpTo(lines, [], 1)).toEqual([]);
  });

  it('keeps wallets apart; an open line of no known wallet holds all of them', () => {
    const lines = [checked('09:00:00'), checked('10:00:00', 'missing', 'card'), checked('11:00:00')];
    expect(checkedUpTo(lines, [], 0)).toEqual([{ walletId: 'bank', at: at('11:00:00') }]);
    expect(checkedUpTo([...lines, checked('10:30:00', 'missing', null)], [], 0)).toEqual([{ walletId: 'bank', at: at('09:00:00') }]);
  });
});

it('a partial refill cannot move the mark past the start or affect a card with the same digits', () => {
  const open = saved(gap('11:00:00', '13:00:00', -50000));
  const lines = ['11:00:00', '12:00:30', '13:00:00'].map((time) => ({
    id: time, state: 'matched' as const, match: null, options: [], line: line(time, 30000), walletId: 'bank', done: true,
  }));
  const rest = settleGaps([open], [], [lines[1]!.line], false);
  expect(checkedUpTo(lines, rest, 0)).toEqual([{ walletId: 'bank', at: open.from }]);
  const card = gap('11:00:00', '13:00:00', -50000, { hint: true });
  expect(settleGaps([saved(open, true)], [card], [], true)).toEqual([saved(card)]);
  expect(settleGaps([open], [card], [], false)).toEqual([open, saved(card)]);
  expect(checkedUpTo(lines, [saved(card)], 0)).toEqual([{ walletId: 'bank', at: open.to }]);
});
