import { describe, expect, it } from 'vitest';
import type { BankCandidate, BankLineInput } from '@cc/core-capture';
import { pairLines, walletForLine, type PairInput, type SavedReference } from '../src';

const DAY = '2026-08-30';
const line = (id: string, time = '12:00:00', over: Partial<BankLineInput> = {}, pair: Partial<PairInput> = {}): PairInput => ({
  id,
  line: {
    refKey: `bank:VCB:7890:${id}`, kind: 'account', last4: '7890', date: DAY, time,
    direction: 'out', amount: 35000, currency: 'VND', code: null, words: 'CT', doubts: [], ...over,
  },
  walletId: 'bank', notSame: [], keepMine: null, chosen: null, ...pair,
});
const record = (id: string, at = '12:00', over: Partial<BankCandidate> = {}): BankCandidate => ({
  kind: 'transaction', id, amount: 35000, currency: 'VND', walletId: 'bank', direction: 'out',
  at: `${DAY}T${at}:00+07:00`, hasTime: true,
  title: null, categoryId: null, walletName: null, group: null, editable: true, ...over,
});
const pair = (lines: PairInput[], records: BankCandidate[], refs: [string, SavedReference][] = []) =>
  pairLines(lines, records, new Map(refs));
const brief = (results: ReturnType<typeof pair>) => results.map((r) => [r.id, r.state, r.match?.id ?? null]);

describe('pairLines', () => {
  it('two equal payments on one day with one record: one unsure or matched, one missing', () => {
    const results = pair([line('a', '18:00:00'), line('b', '08:00:00')], [record('t', '12:00', { hasTime: false })]);
    expect(results.map((r) => [r.id, r.state])).toEqual([['a', 'missing'], ['b', 'unsure']]);
    expect(results[1]!.options.map((o) => o.id)).toEqual(['t']);
  });

  it('two coffees at 12:00 and 12:05 pair with records at 12:00 and 12:05', () => {
    const results = pair([line('b', '12:05:00'), line('a', '12:00:00')], [record('t0', '12:00'), record('t5', '12:05')]);
    expect(brief(results)).toEqual([['b', 'matched', 't5'], ['a', 'matched', 't0']]);
  });

  it('two equal lines and two equal records without times are both unsure with two options', () => {
    const results = pair(
      [line('a', '18:00:00'), line('b', '08:00:00')],
      [record('t1', '00:00', { hasTime: false }), record('t2', '00:00', { hasTime: false })],
    );
    for (const r of results) {
      expect([r.state, r.match, r.options.map((o) => o.id)]).toEqual(['unsure', null, ['t1', 't2']]);
    }
  });

  it('needs the same amount, currency and direction', () => {
    const others = [
      record('a', '12:00', { amount: 35001 }),
      record('c', '12:00', { currency: 'USD' }),
      record('d', '12:00', { direction: 'in' }),
    ];
    expect(brief(pair([line('l')], others))).toEqual([['l', 'missing', null]]);
  });

  it('a group expense matches on the full amount, not the share', () => {
    const group = record('g', '12:00', { kind: 'group_expense', amount: 300000, group: { tripId: 'x', name: 'Cau long', share: 75000 } });
    expect(brief(pair([line('l', '12:00:00', { amount: 300000 })], [group]))).toEqual([['l', 'matched', 'g']]);
    expect(brief(pair([line('l', '12:00:00', { amount: 75000 })], [group]))).toEqual([['l', 'missing', null]]);
  });

  it('a group payment received matches a line of money in', () => {
    const paid = record('p', '12:00', { kind: 'group_payment', direction: 'in' });
    expect(brief(pair([line('l', '12:00:00', { direction: 'in' })], [paid]))).toEqual([['l', 'matched', 'p']]);
  });

  it('one day apart is different_date; another wallet or none is different_wallet', () => {
    expect(brief(pair([line('l')], [record('t', '12:00', { at: '2026-08-31T12:00:00+07:00' })]))).toEqual([['l', 'different_date', 't']]);
    expect(brief(pair([line('l')], [record('t', '12:00', { walletId: 'cash' })]))).toEqual([['l', 'different_wallet', 't']]);
    expect(brief(pair([line('l')], [record('t', '12:00', { walletId: null })]))).toEqual([['l', 'different_wallet', 't']]);
    expect(brief(pair([line('l')], [record('t', '12:00', { at: '2026-09-01T12:00:00+07:00' })]))).toEqual([['l', 'missing', null]]);
  });

  it('a rank 2 match is not taken away by an earlier line with rank 3', () => {
    const results = pair([line('early', '08:00:00'), line('near', '12:03:00')], [record('t', '12:00')]);
    expect(brief(results)).toEqual([['early', 'missing', null], ['near', 'matched', 't']]);
  });

  it('a saved reference wins over a nearer record; a waiting inbox item gives waiting', () => {
    const saved = record('old', '20:00');
    const results = pair([line('l')], [record('near', '12:00'), saved], [['bank:VCB:7890:l', { key: 'transaction:old', origin: 'history' }]]);
    expect(brief(results)).toEqual([['l', 'matched', 'old']]);
    const item = record('i', '12:00', { kind: 'item' });
    expect(brief(pair([line('l')], [item]))).toEqual([['l', 'waiting', 'i']]);
  });

  it('a doubtful amount is unsure even with a perfect match', () => {
    const doubtful = line('l', '12:00:00', { doubts: ['amount'] });
    expect(brief(pair([doubtful], [record('t')]))).toEqual([['l', 'unsure', 't']]);
    expect(brief(pair([doubtful], []))).toEqual([['l', 'unsure', null]]);
    // Its own inbox item: there the person types the amount.
    const own: [string, SavedReference][] = [['bank:VCB:7890:l', { key: 'item:i', origin: 'inbox' }]];
    expect(brief(pair([doubtful], [record('i', '12:00', { kind: 'item' })], own))).toEqual([['l', 'waiting', 'i']]);
    const confirmed: [string, SavedReference][] = [['bank:VCB:7890:l', { key: 'transaction:t', origin: 'inbox' }]];
    expect(brief(pair([doubtful], [record('t')], confirmed))).toEqual([['l', 'matched', 't']]);
  });

  it('not the same: takes the next candidate, or is missing; keep mine: matched', () => {
    const refused = { notSame: ['transaction:t0'] };
    expect(brief(pair([line('l', '12:00:00', {}, refused)], [record('t0'), record('t1', '12:02')]))).toEqual([['l', 'matched', 't1']]);
    expect(brief(pair([line('l', '12:00:00', {}, refused)], [record('t0')], [['bank:VCB:7890:l', { key: 'transaction:t0', origin: 'history' }]]))).toEqual([['l', 'missing', null]]);
    const elsewhere = record('t', '12:00', { walletId: 'cash' });
    expect(brief(pair([line('l', '12:00:00', {}, { keepMine: 'transaction:t' })], [elsewhere]))).toEqual([['l', 'matched', 't']]);
  });

  it('a chosen record is matched before any rank', () => {
    const results = pair([line('other', '12:00:00'), line('l', '09:00:00', {}, { chosen: 'transaction:t' })], [record('t')]);
    expect(brief(results)).toEqual([['other', 'missing', null], ['l', 'matched', 't']]);
  });

  it('without a wallet, even a sole record is unsure', () => {
    const unknown = line('l', '12:00:00', {}, { walletId: null });
    expect(brief(pair([unknown], [record('t', '12:00', { walletId: 'cash' })]))).toEqual([['l', 'unsure', 't']]);
    const two = pair([unknown], [record('t', '12:00'), record('u', '12:03', { walletId: 'cash' })]);
    expect([two[0]!.state, two[0]!.options.length]).toEqual(['unsure', 2]);
  });

  it('is quick: 200 lines and 600 candidates in under 200 ms', () => {
    const clock = (i: number) => `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`;
    const lines = Array.from({ length: 200 }, (_, i) => line(`l${i}`, `${clock(i * 7)}:00`));
    const records = Array.from({ length: 600 }, (_, i) => record(`t${i}`, clock((i * 7) % 1440)));
    const start = performance.now();
    expect(pair(lines, records)).toHaveLength(200);
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe('walletForLine', () => {
  const account = (source: string, walletId: string, last4 = '7890') => ({ source, last4, walletId });

  it('takes the picture source first, then any VCB source', () => {
    expect(walletForLine({ last4: '7890' }, [account('android:com.VCB', 'a'), account('picture:VCB', 'b')])).toBe('b');
    expect(walletForLine({ last4: '7890' }, [account('android:com.VCB', 'a'), account('android:com.tpb', 'c')])).toBe('a');
  });

  it('gives null for two answers, another number or no number', () => {
    expect(walletForLine({ last4: '7890' }, [account('android:com.VCB', 'a'), account('sms:VCB', 'b')])).toBeNull();
    expect(walletForLine({ last4: '1111' }, [account('picture:VCB', 'a')])).toBeNull();
    expect(walletForLine({ last4: null }, [account('picture:VCB', 'a')])).toBeNull();
  });
});

describe('saved targets', () => {
  const debit = line('a', '12:00:30', { amount: 30000, doubts: ['amount'] });
  const key = 'transaction:x';
  const saved = record('x', '12:00', { amount: 30000 });
  const history = { key, origin: 'history' as const };
  it('only skips amount on the doubtful line’s own confirmed transaction', () => {
    for (const changes of [{ amount: 55555, direction: 'in' as const }, { amount: 55555 }, { direction: 'in' as const }, { currency: 'USD' }]) {
      const other = { ...saved, ...changes };
      const own = pairLines([debit], [other], new Map([[debit.line.refKey, { key, origin: 'inbox' }]]));
      expect(brief(own)).toEqual(other.direction === 'out' && other.currency === 'VND'
        ? [['a', 'matched', 'x']] : [['a', 'unsure', null]]);
      expect(brief(pair([{ ...line('b', '12:00:30', { amount: 30000 }), chosen: key }], [other]))).toEqual([['b', 'unsure', null]]);
    }
  });
  it('only its own inbox target can override doubts', () => {
    expect(brief(pairLines([debit], [saved], new Map([[debit.line.refKey, history]])))).toEqual([['a', 'unsure', 'x']]);
  });
  it('leaves an absent or already reserved target unsure', () => {
    const lines = ['a', 'b'].map((id) => line(id, '12:00:30', { amount: 30000 }));
    const refs = new Map(lines.map((l) => [l.line.refKey, history]));
    expect(brief(pairLines(lines, [], refs))).toEqual([['a', 'unsure', null], ['b', 'unsure', null]]);
    expect(brief(pairLines(lines, [saved, saved], refs))).toEqual([['a', 'matched', 'x'], ['b', 'unsure', null]]);
  });
  it('keep mine cannot transfer to a new candidate', () => {
    expect(brief(pair([line('a', undefined, {}, { keepMine: key })], [record('y', undefined, { walletId: 'cash' })])))
      .toEqual([['a', 'different_wallet', 'y']]);
  });
  it('requires a wallet and a time on the line to match automatically', () => {
    for (const input of [line('a', undefined, {}, { walletId: null }), line('a', '')]) {
      expect(pair([input], [record('x', undefined, { hasTime: false })])[0]!.state).toBe('unsure');
    }
  });
  it('matches the only record of that day, amount and wallet, also when the record has no time', () => {
    const shared = record('x', undefined, { kind: 'group_expense', hasTime: false });
    expect(brief(pair([line('a', '20:00:00')], [shared]))).toEqual([['a', 'matched', 'x']]);
  });
});

it('an explicit decision can accept an untimed candidate, but cannot migrate to its replacement', () => {
  const accepted = record('accepted', '00:00', { hasTime: false, walletId: 'other' });
  const replacement = { ...accepted, id: 'other' };
  const decision = line('a', undefined, {}, { keepMine: 'transaction:accepted' });
  expect(brief(pair([decision], [accepted]))).toEqual([['a', 'matched', 'accepted']]);
  expect(brief(pair([decision], [replacement]))).toEqual([['a', 'different_wallet', 'other']]);
  const chosen = line('b', undefined, {}, { chosen: 'transaction:accepted' });
  expect(brief(pair([chosen], [accepted]))).toEqual([['b', 'matched', 'accepted']]);
});
