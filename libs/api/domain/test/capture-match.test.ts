import { describe, it, expect } from 'vitest';
import {
  DUP_DAY_WINDOW_MS,
  DUP_TIME_WINDOW_MS,
  guessFromMemory,
  isLikelyDuplicate,
  looksFine,
  type MemoryRow,
  merchantKey,
} from '../src/capture/match';
import { type DupCandidate, timeBucket } from '@cc/core';

describe('merchantKey', () => {
  it('folds Vietnamese, upper-cases, strips digits, * and trailing city words', () => {
    expect(merchantKey('GRAB*FOOD 8821 HCM')).toBe('GRAB FOOD');
    expect(merchantKey('Highlands Coffee - Lê Lợi')).toBe('HIGHLANDS COFFEE');
  });
});

describe('timeBucket', () => {
  it('maps hours into morning, midday, evening and night buckets', () => {
    expect(timeBucket('05:00')).toBe('morning');
    expect(timeBucket('10:59')).toBe('morning');
    expect(timeBucket('11:00')).toBe('midday');
    expect(timeBucket('13:59')).toBe('midday');
    expect(timeBucket('14:00')).toBe('evening');
    expect(timeBucket('20:59')).toBe('evening');
    expect(timeBucket('21:00')).toBe('night');
    expect(timeBucket('04:59')).toBe('night');
    expect(timeBucket(null)).toBeNull();
  });
});

describe('guessFromMemory', () => {
  const rows: MemoryRow[] = [
    { bucket: 'morning', categoryId: 'cat-coffee', walletId: 'w-cash', count: 4 },
    { bucket: 'morning', categoryId: 'cat-food', walletId: 'w-vcb', count: 1 },
    { bucket: 'evening', categoryId: 'cat-food', walletId: 'w-vcb', count: 6 },
    { bucket: 'evening', categoryId: 'cat-food', walletId: 'w-momo', count: 2 },
  ];

  it('picks the top choice in the matching bucket', () => {
    expect(guessFromMemory(rows, 'morning')).toEqual({
      categoryId: 'cat-coffee',
      walletId: 'w-cash',
      clue: { total: 4, categoryId: 'cat-coffee', byBucket: true },
    });
  });

  it('falls back to overall counts when the bucket has no entries', () => {
    expect(guessFromMemory(rows, 'night')).toEqual({
      categoryId: 'cat-food',
      walletId: 'w-vcb',
      clue: { total: 9, categoryId: 'cat-food', byBucket: false },
    });
  });

  it('returns nulls when memory is empty', () => {
    expect(guessFromMemory([], 'morning')).toEqual({
      categoryId: null,
      walletId: null,
      clue: null,
    });
  });
});

describe('isLikelyDuplicate', () => {
  const baseItem: Omit<DupCandidate, 'kind' | 'id'> = {
    amount: 85000,
    currency: 'VND',
    walletId: 'w-vcb',
    at: '2026-11-29T12:00:00.000Z',
    hasTime: true,
    direction: 'out',
  };

  it('exports expected window constants', () => {
    expect(DUP_DAY_WINDOW_MS).toBe(86_400_000);
    expect(DUP_TIME_WINDOW_MS).toBe(600_000);
  });

  it('matches transactions at 23h apart and rejects at 25h apart', () => {
    const tx23h: DupCandidate = {
      kind: 'transaction',
      id: 'tx-1',
      amount: 85000,
      currency: 'VND',
      walletId: 'w-vcb',
      at: '2026-11-28T13:00:00.000Z',
      hasTime: true,
      direction: 'out',
    };
    const tx25h: DupCandidate = {
      ...tx23h,
      id: 'tx-2',
      at: '2026-11-28T11:00:00.000Z',
    };

    expect(isLikelyDuplicate(baseItem, tx23h)).toBe(true);
    expect(isLikelyDuplicate(baseItem, tx25h)).toBe(false);
  });

  it('applies the 10-minute window when both have time and both are from capture', () => {
    const item9m: DupCandidate = {
      kind: 'item',
      id: 'item-1',
      amount: 85000,
      currency: 'VND',
      walletId: 'w-vcb',
      at: '2026-11-29T12:09:00.000Z',
      hasTime: true,
      direction: 'out',
    };
    const item11m: DupCandidate = {
      ...item9m,
      id: 'item-2',
      at: '2026-11-29T12:11:00.000Z',
    };

    expect(isLikelyDuplicate(baseItem, item9m)).toBe(true);
    expect(isLikelyDuplicate(baseItem, item11m)).toBe(false);
  });

  it('never matches different currencies', () => {
    const usdTx: DupCandidate = {
      kind: 'transaction',
      id: 'tx-usd',
      amount: 85000,
      currency: 'USD',
      walletId: 'w-vcb',
      at: '2026-11-29T12:00:00.000Z',
      hasTime: true,
      direction: 'out',
    };
    expect(isLikelyDuplicate(baseItem, usdTx)).toBe(false);
  });

  it('matches group_expense only for outgoing items and group_payment only for incoming items', () => {
    const groupExpense: DupCandidate = {
      kind: 'group_expense',
      id: 'ge-1',
      amount: 85000,
      currency: 'VND',
      walletId: null,
      at: '2026-11-29T12:00:00.000Z',
      hasTime: false,
      direction: 'out',
    };
    const groupPayment: DupCandidate = {
      kind: 'group_payment',
      id: 'gp-1',
      amount: 85000,
      currency: 'VND',
      walletId: null,
      at: '2026-11-29T12:00:00.000Z',
      hasTime: false,
      direction: 'in',
    };

    const incomingItem = { ...baseItem, direction: 'in' as const };

    expect(isLikelyDuplicate(baseItem, groupExpense)).toBe(true);
    expect(isLikelyDuplicate(incomingItem, groupExpense)).toBe(false);
    expect(isLikelyDuplicate(incomingItem, groupPayment)).toBe(true);
    expect(isLikelyDuplicate(baseItem, groupPayment)).toBe(false);
  });
});

describe('looksFine', () => {
  const fineBase = {
    trusted: true,
    explicitFields: false,
    walletId: 'w-vcb',
    categoryId: 'cat-food',
    flagged: false,
    currency: 'VND',
    walletCurrency: 'VND',
    amount: 85000,
  };

  it('returns true when all I4 conditions hold', () => {
    expect(looksFine(fineBase)).toBe(true);
    expect(looksFine({ ...fineBase, trusted: false, explicitFields: true })).toBe(
      true,
    );
  });

  it('returns false for each failing I4 condition', () => {
    expect(
      looksFine({ ...fineBase, trusted: false, explicitFields: false }),
    ).toBe(false);
    expect(looksFine({ ...fineBase, walletId: null })).toBe(false);
    expect(looksFine({ ...fineBase, categoryId: null })).toBe(false);
    expect(looksFine({ ...fineBase, flagged: true })).toBe(false);
    expect(looksFine({ ...fineBase, walletCurrency: 'USD' })).toBe(false);
    expect(looksFine({ ...fineBase, walletCurrency: null })).toBe(false);
    expect(looksFine({ ...fineBase, amount: null })).toBe(false);
    expect(looksFine({ ...fineBase, amount: 0 })).toBe(false);
  });
});
