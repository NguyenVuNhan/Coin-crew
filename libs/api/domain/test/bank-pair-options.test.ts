import { expect, it } from 'vitest';
import type { BankCandidate } from '@cc/core-capture';
import { pairLines, type PairInput } from '../src';

it('a tie with another line cannot bring back a record rejected for this line', () => {
  const payment = { amount: 30000, currency: 'VND', direction: 'out' as const };
  const lines: PairInput[] = ['a', 'b'].map((id) => ({
    id, walletId: 'bank', chosen: null, keepMine: null, notSame: id === 'a' ? ['transaction:y'] : [],
    line: {
      ...payment, kind: 'account', last4: '2345', date: '2026-02-28', time: '12:00:30',
      refKey: id, code: id, words: '', doubts: [],
    },
  }));
  const records: BankCandidate[] = ['x', 'y'].map((id) => ({
    ...payment, id, kind: 'transaction', walletId: 'bank', at: '2026-02-28T12:00:00+07:00', hasTime: false,
    title: null, categoryId: null, walletName: null, group: null, editable: true,
  }));
  const results = pairLines(lines, records, new Map());
  expect(results.map((r) => r.options.map((c) => c.id))).toEqual([['x'], ['x', 'y']]);
});
