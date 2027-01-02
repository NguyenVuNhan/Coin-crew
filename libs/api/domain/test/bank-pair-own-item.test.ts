import { describe, expect, it } from 'vitest';
import type { BankCandidate, BankDoubt, BankLineInput } from '@cc/core-capture';
import { pairLines, type SavedReference } from '../src';

const line = (doubts: BankDoubt[]): BankLineInput => ({
  refKey: 'bank:VCB:7890:a', kind: 'account', last4: '7890', date: '2026-08-30', time: '12:00:00',
  direction: 'out', amount: 30000, currency: 'VND', code: null, words: 'CT', doubts,
});
const record = (over: Partial<BankCandidate> = {}): BankCandidate => ({
  kind: 'item', id: 'own', amount: 35000, currency: 'VND', walletId: 'bank', direction: 'out',
  at: '2026-08-30T12:00:00+07:00', hasTime: true,
  title: null, categoryId: null, walletName: null, group: null, editable: true, ...over,
});
const pair = (doubts: BankDoubt[], r: BankCandidate, origin: SavedReference['origin'] = 'inbox') =>
  pairLines(
    [{ id: 'a', line: line(doubts), walletId: 'bank', notSame: [], keepMine: null, chosen: null }],
    [r],
    new Map([['bank:VCB:7890:a', { key: `${r.kind}:${r.id}`, origin }]]),
  )[0]!;

describe('a doubtful amount and the line’s own item', () => {
  it('keeps the pair after the amount was corrected, or while it is still empty', () => {
    expect(pair(['amount'], record())).toMatchObject({ state: 'waiting', match: { id: 'own' } });
    expect(pair(['amount'], record({ amount: 0 }))).toMatchObject({ state: 'waiting', match: { id: 'own' } });
  });

  it('still needs currency and direction', () => {
    for (const r of [record({ currency: 'USD' }), record({ direction: 'in' })]) {
      expect(pair(['amount'], r)).toMatchObject({ state: 'unsure', match: null });
    }
  });

  it('checks the amount without an amount doubt, and always for history', () => {
    const confirmed = record({ kind: 'transaction' });
    expect(pair([], confirmed)).toMatchObject({ state: 'unsure', match: null });
    expect(pair(['amount'], confirmed, 'history')).toMatchObject({ state: 'unsure', match: null });
    expect(pair([], record())).toMatchObject({ state: 'unsure', match: null });
    expect(pair(['amount'], record(), 'history')).toMatchObject({ state: 'unsure', match: null });
  });
});
