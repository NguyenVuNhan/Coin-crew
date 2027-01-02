import { describe, it, expect } from 'vitest';
import { depositRefOf, foldDepositReturns, unfoldDepositReturns, newestListRows } from '../src/depositRows';
import { matchesListQuery } from '../src/listFilter';
import type { EntryView, ListRow } from '../src/api-types';

const entry = (id: string, extra: Partial<EntryView> = {}): EntryView => ({
  id, walletId: 'sav', type: 'income', amount: 100, currency: 'VND', categoryId: null, transferId: null,
  counterpartWalletId: null, date: '2026-06-11', time: null, note: null, tags: [], excludeFromReports: false,
  source: 'manual', beforeStart: false, createdAt: '2026-06-11T00:00:00Z', ...extra,
});
const principal = (extra: Partial<EntryView> = {}) =>
  entry('p', { excludeFromReports: true, deposit: { part: 'principal', id: 'd1' }, ...extra });
const interest = (extra: Partial<EntryView> = {}) => entry('i', { amount: 5, deposit: { part: 'interest', id: 'd1' }, ...extra });
const row = (e: EntryView): ListRow => ({ kind: 'entry', entry: e });
const ids = (rows: ListRow[]) => rows.map((r) => (r.kind === 'entry' ? [r.entry.id, r.interest?.id ?? null] : r.id));

describe('depositRefOf', () => {
  const base = { type: 'income' as const, categoryId: 'u:interest', excludeFromReports: false, externalRef: null };
  it('reads the two returned parts from their reference', () => {
    expect(depositRefOf({ ...base, externalRef: 'deposit:d1:principal' })).toEqual({ part: 'principal', id: 'd1' });
    expect(depositRefOf({ ...base, externalRef: 'deposit:d1:interest' })).toEqual({ part: 'interest', id: 'd1' });
  });
  it('knows the first payment by its category', () => {
    expect(depositRefOf({ ...base, type: 'expense', categoryId: 'u:term-deposit', excludeFromReports: true }))
      .toEqual({ part: 'opening' });
  });
  it('leaves ordinary entries alone', () => {
    expect(depositRefOf(base)).toBeUndefined();
    expect(depositRefOf({ ...base, externalRef: 'rule:2026-06-11' })).toBeUndefined();
  });
});

describe('foldDepositReturns', () => {
  it('folds the interest into the principal row, wherever the two stand', () => {
    const other = row(entry('x'));
    expect(ids(foldDepositReturns([row(interest()), other, row(principal())]))).toEqual([['x', null], ['p', 'i']]);
  });
  it('keeps a part shown alone when only it matched', () => {
    expect(ids(foldDepositReturns([row(interest())]))).toEqual([['i', null]]);
    expect(ids(foldDepositReturns([row(principal())]))).toEqual([['p', null]]);
  });
  it('keeps apart an interest that was moved by hand', () => {
    expect(ids(foldDepositReturns([row(principal()), row(interest({ date: '2026-06-12' }))]))).toHaveLength(2);
    expect(ids(foldDepositReturns([row(principal()), row(interest({ walletId: 'bank' }))]))).toHaveLength(2);
  });
  it('unfolds back into both parts', () => {
    const rows = foldDepositReturns([row(principal()), row(interest())]);
    expect(ids(unfoldDepositReturns(rows))).toEqual([['p', null], ['i', null]]);
  });
  it('ranks a recent pair by its newer part', () => {
    const rows = [row(interest()), row(entry('x')), row(principal())];
    expect(ids(newestListRows(rows, 1))).toEqual([['p', null], ['i', null]]);
  });
  it('counts a pair once when cutting to the newest rows', () => {
    const rows = [row(principal()), row(interest()), row(entry('x')), row(entry('y'))];
    expect(ids(newestListRows(rows, 2))).toEqual([['p', null], ['i', null], ['x', null]]);
  });
});

describe('type filters with savings', () => {
  const ctx = { period: { from: '2026-06-01', to: '2026-06-30' }, tagIdsOf: () => [], categoryParentOf: () => null, defaultWalletId: null };
  const opening = row(entry('o', { type: 'expense', excludeFromReports: true, deposit: { part: 'opening' } }));
  const matching = (type: 'expense' | 'income' | 'transfer') =>
    [opening, row(principal()), row(interest())].filter((r) => matchesListQuery(r, { type }, ctx))
      .map((r) => (r.kind === 'entry' ? r.entry.id : r.id));
  it('shows own money moving under transfers, and only the interest under income', () => {
    expect(matching('expense')).toEqual([]);
    expect(matching('income')).toEqual(['i']);
    expect(matching('transfer')).toEqual(['o', 'p']);
  });
});
