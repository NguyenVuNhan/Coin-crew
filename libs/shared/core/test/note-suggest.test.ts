import { describe, expect, it } from 'vitest';
import { foldNote, suggestNotes, type NoteUse } from '../src/noteSuggest';

const TODAY = '2026-12-19';
const RECENT = '2026-12-10';
const OLD = '2026-06-01'; // > 90 days before 2026-12-19

function use(overrides: Partial<NoteUse> & { note: string }): NoteUse {
  return {
    categoryId: null,
    destinationId: null,
    date: RECENT,
    ...overrides,
  };
}

describe('foldNote', () => {
  it('normalises accents, maps đ/Đ, lower-cases, trims, and collapses spaces', () => {
    expect(foldNote('  Phở   Bò ')).toBe('pho bo');
    expect(foldNote('Đi chợ')).toBe('di cho');
  });
});

describe('suggestNotes', () => {
  it('matches accent-insensitive word starts and ignores mid-word matches', () => {
    const pool = [use({ note: 'phở bò' })];

    expect(
      suggestNotes({ pool, query: 'pho', categoryId: null, destinationId: null, today: TODAY }),
    ).toEqual([{ note: 'phở bò', uses: 1, categoryId: null }]);

    expect(
      suggestNotes({ pool, query: 'bo', categoryId: null, destinationId: null, today: TODAY }),
    ).toEqual([{ note: 'phở bò', uses: 1, categoryId: null }]);

    expect(
      suggestNotes({ pool, query: 'ho', categoryId: null, destinationId: null, today: TODAY }),
    ).toEqual([]);
  });

  it('drops notes equal to the query after folding', () => {
    const pool = [use({ note: 'Phở bò' }), use({ note: 'Phở bò tái' })];

    const res = suggestNotes({
      pool,
      query: 'pho bo',
      categoryId: null,
      destinationId: null,
      today: TODAY,
    });

    expect(res).toEqual([{ note: 'Phở bò tái', uses: 1, categoryId: null }]);
  });

  it('merges notes with identical folded form and uses the most recent spelling', () => {
    const pool = [
      use({ note: 'Phở Bò', date: '2026-12-01' }),
      use({ note: 'phở bò', date: '2026-12-10' }),
    ];

    expect(
      suggestNotes({ pool, query: 'pho', categoryId: null, destinationId: null, today: TODAY }),
    ).toEqual([{ note: 'phở bò', uses: 2, categoryId: null }]);

    // Tie in date: later in pool wins
    const tiedPool = [
      use({ note: 'phở bò', date: '2026-12-10' }),
      use({ note: 'Phở Bò', date: '2026-12-10' }),
    ];
    expect(
      suggestNotes({ pool: tiedPool, query: 'pho', categoryId: null, destinationId: null, today: TODAY }),
    ).toEqual([{ note: 'Phở Bò', uses: 2, categoryId: null }]);
  });

  it('ranks by count and recency', () => {
    const pool = [
      use({ note: 'cà phê', date: RECENT }),
      use({ note: 'cà phê', date: RECENT }),
      use({ note: 'cà phê', date: RECENT }),
      use({ note: 'cà rốt', date: RECENT }),
    ];

    const byCount = suggestNotes({
      pool,
      query: 'ca',
      categoryId: null,
      destinationId: null,
      today: TODAY,
    });
    expect(byCount.map((s) => s.note)).toEqual(['cà phê', 'cà rốt']);

    const recencyPool = [
      use({ note: 'cơm tấm', date: OLD }),
      use({ note: 'cơm gà', date: RECENT }),
    ];
    const byRecency = suggestNotes({
      pool: recencyPool,
      query: 'com',
      categoryId: null,
      destinationId: null,
      today: TODAY,
    });
    expect(byRecency.map((s) => s.note)).toEqual(['cơm gà', 'cơm tấm']);
  });

  it('boosts notes matching categoryId', () => {
    const pool = [
      use({ note: 'bún chả', categoryId: 'an', date: RECENT }),
      use({ note: 'bún chả', categoryId: 'an', date: RECENT }),
      use({ note: 'bún đậu', categoryId: 'xe', date: RECENT }),
      use({ note: 'bún đậu', categoryId: 'xe', date: RECENT }),
      use({ note: 'bún đậu', categoryId: 'xe', date: RECENT }),
    ];

    const res = suggestNotes({
      pool,
      query: 'bun',
      categoryId: 'an',
      destinationId: null,
      today: TODAY,
    });
    expect(res.map((s) => s.note)).toEqual(['bún chả', 'bún đậu']);
  });

  it('boosts notes matching destinationId', () => {
    const pool = [
      use({ note: 'bún chả', destinationId: 'trip-1', date: RECENT }),
      use({ note: 'bún chả', destinationId: 'trip-1', date: RECENT }),
      use({ note: 'bún đậu', destinationId: 'trip-2', date: RECENT }),
      use({ note: 'bún đậu', destinationId: 'trip-2', date: RECENT }),
      use({ note: 'bún đậu', destinationId: 'trip-2', date: RECENT }),
    ];

    const res = suggestNotes({
      pool,
      query: 'bun',
      categoryId: null,
      destinationId: 'trip-1',
      today: TODAY,
    });
    expect(res.map((s) => s.note)).toEqual(['bún chả', 'bún đậu']);
  });

  it('picks the majority non-null categoryId and breaks ties by recency', () => {
    const pool = [
      use({ note: 'trà sữa', categoryId: 'an', date: '2026-12-01' }),
      use({ note: 'trà sữa', categoryId: 'xe', date: '2026-12-02' }),
      use({ note: 'trà sữa', categoryId: 'an', date: '2026-12-03' }),
    ];

    expect(
      suggestNotes({ pool, query: 'tra', categoryId: null, destinationId: null, today: TODAY }),
    ).toEqual([{ note: 'trà sữa', uses: 3, categoryId: 'an' }]);

    const tiedPool = [
      use({ note: 'trà đào', categoryId: 'an', date: '2026-12-01' }),
      use({ note: 'trà đào', categoryId: 'xe', date: '2026-12-05' }),
    ];
    expect(
      suggestNotes({ pool: tiedPool, query: 'tra', categoryId: null, destinationId: null, today: TODAY }),
    ).toEqual([{ note: 'trà đào', uses: 2, categoryId: 'xe' }]);
  });

  it('filters empty query by categoryId and defaults limit to 5', () => {
    const pool = [
      use({ note: 'ăn sáng', categoryId: 'an' }),
      use({ note: 'ăn trưa', categoryId: 'an' }),
      use({ note: 'ăn tối', categoryId: 'an' }),
      use({ note: 'ăn vặt', categoryId: 'an' }),
      use({ note: 'ăn khuya', categoryId: 'an' }),
      use({ note: 'ăn nhẹ', categoryId: 'an' }),
      use({ note: 'đổ xăng', categoryId: 'xe' }),
      use({ note: '   ', categoryId: 'an' }),
    ];

    const res = suggestNotes({
      pool,
      query: '   ',
      categoryId: 'an',
      destinationId: null,
      today: TODAY,
    });

    expect(res).toHaveLength(5);
    expect(res.every((s) => s.categoryId === 'an')).toBe(true);
    expect(res.some((s) => s.note === 'đổ xăng')).toBe(false);
  });
});
