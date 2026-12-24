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

describe('useNoteSuggestions on a group form', () => {
  it("uses the group's own pool for that group, so the category is the group's key", () => {
    mockUseCopyGroupRows.mockReturnValue({
      ready: true,
      groupRows: [
        // The Book's copy of the same group expense carries a per-user category id.
        makeGroupRow({ id: 'g-1', title: 'Lẩu gà lá é', tripId: 'trip-1', link: { walletId: 'w-1', categoryId: 'u-1:food', tagIds: [], intent: 'shared', excludeFromReports: false } }),
        // Another group's row still counts.
        makeGroupRow({ id: 'g-9', title: 'Lẩu nấm', tripId: 'trip-2', date: '2026-12-10' }),
      ],
    });
    const extraPool: NoteUse[] = [
      { note: 'Lẩu gà lá é', categoryId: 'food', destinationId: 'trip-1', date: '2026-12-17' },
    ];

    const { result } = renderHook(() =>
      useNoteSuggestions({
        query: 'lau',
        categoryId: null,
        categoryName: null,
        destinationId: 'trip-1',
        destinationName: 'Đà Lạt',
        enabled: true,
        extraPool,
      }),
    );

    const hotpot = result.current.suggestions.find((s) => s.note === 'Lẩu gà lá é');
    expect(hotpot).toEqual({ note: 'Lẩu gà lá é', uses: 1, categoryId: 'food' });
    expect(result.current.suggestions.some((s) => s.note === 'Lẩu nấm')).toBe(true);
  });
});
