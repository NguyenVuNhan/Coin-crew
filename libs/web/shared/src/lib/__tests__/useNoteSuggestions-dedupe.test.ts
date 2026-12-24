import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { GroupRow, NoteUse } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { useNoteSuggestions } from '../useNoteSuggestions';

const mockUseTxCopy = vi.fn();
const mockUseCopyGroupRows = vi.fn();

vi.mock('@cc/web-data-access/txCopy/hooks', () => ({
  useTxCopy: () => mockUseTxCopy(),
}));

vi.mock('@cc/web-data-access/txCopy/groupCopy', () => ({
  useCopyGroupRows: (...args: unknown[]) => mockUseCopyGroupRows(...args),
}));

function makeGroupRow(overrides: Partial<GroupRow> = {}): GroupRow {
  return {
    kind: 'group',
    id: 'g-1',
    rootId: 'r-1',
    tripId: 'trip-1',
    tripName: 'Đà Lạt',
    isDirect: false,
    source: 'expense',
    date: '2026-12-17',
    title: 'Lẩu gà lá é',
    total: 300_000,
    myShare: 100_000,
    iPaid: true,
    payerName: 'Bạn',
    counterpartName: null,
    people: ['Bạn', 'Minh'],
    pending: false,
    link: {
      walletId: 'w-1',
      categoryId: 'cat-food',
      tagIds: [],
      intent: 'shared',
      excludeFromReports: false,
    },
    createdAt: '2026-12-17T12:00:00.000Z',
    activityAt: '2026-12-17T12:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  setLang('vi', false);
  mockUseTxCopy.mockReset();
  mockUseCopyGroupRows.mockReset();

  mockUseTxCopy.mockReturnValue({
    status: 'ready',
    snapshot: {
      state: { format: 1, epoch: '1', version: 1, ledgerVersion: 1, ready: true },
      entries: [],
      ledger: [],
    },
  });

  mockUseCopyGroupRows.mockReturnValue({
    ready: true,
    groupRows: [makeGroupRow()],
  });
});

describe('useNoteSuggestions deduplication', () => {
  it('counts an expense present in both groupRows and extraPool only once', () => {
    const extraPool: NoteUse[] = [
      {
        note: 'Lẩu gà lá é',
        categoryId: 'cat-food',
        destinationId: 'trip-1',
        date: '2026-12-17',
      },
      {
        note: 'Bánh tráng nướng',
        categoryId: 'cat-food',
        destinationId: 'trip-1',
        date: '2026-12-18',
      },
    ];

    const { result } = renderHook(() =>
      useNoteSuggestions({
        query: '',
        categoryId: null,
        categoryName: null,
        destinationId: 'trip-1',
        destinationName: 'Đà Lạt',
        enabled: true,
        extraPool,
      }),
    );

    const hotpot = result.current.suggestions.find((s) => s.note === 'Lẩu gà lá é');
    const snack = result.current.suggestions.find((s) => s.note === 'Bánh tráng nướng');

    expect(hotpot).toEqual({ note: 'Lẩu gà lá é', uses: 1, categoryId: 'cat-food' });
    expect(snack).toEqual({ note: 'Bánh tráng nướng', uses: 1, categoryId: 'cat-food' });
  });

  it('keeps distinct same-day expenses with the same note when both pools have two', () => {
    mockUseCopyGroupRows.mockReturnValue({
      ready: true,
      groupRows: [
        makeGroupRow({ id: 'g-1', rootId: 'r-1', title: 'Cà phê', date: '2026-12-18' }),
        makeGroupRow({ id: 'g-2', rootId: 'r-2', title: 'Cà phê', date: '2026-12-18' }),
      ],
    });

    const extraPool: NoteUse[] = [
      { note: 'Cà phê', categoryId: 'cat-food', destinationId: 'trip-1', date: '2026-12-18' },
      { note: 'Cà phê', categoryId: 'cat-food', destinationId: 'trip-1', date: '2026-12-18' },
    ];

    const { result } = renderHook(() =>
      useNoteSuggestions({
        query: 'ca',
        categoryId: null,
        categoryName: null,
        destinationId: 'trip-1',
        destinationName: 'Đà Lạt',
        enabled: true,
        extraPool,
      }),
    );

    expect(result.current.suggestions).toEqual([
      { note: 'Cà phê', uses: 2, categoryId: 'cat-food' },
    ]);
  });
});
