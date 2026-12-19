import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { GroupRow, SyncEntryRow } from '@cc/core';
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

function makeEntry(overrides: Partial<SyncEntryRow> = {}): SyncEntryRow {
  return {
    id: 'e-1',
    walletId: 'w-1',
    type: 'expense',
    amount: 50_000,
    categoryId: 'cat-food',
    assetId: null,
    quantity: null,
    transferId: null,
    counterpartWalletId: null,
    date: '2026-12-18',
    time: '08:00',
    note: 'Phở bò',
    tagIds: [],
    excludeFromReports: false,
    createdAt: '2026-12-18T08:00:00.000Z',
    syncVersion: 1,
    ...overrides,
  };
}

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
      entries: [
        makeEntry({ id: 'e-1', note: 'Phở bò', categoryId: 'cat-food' }),
        makeEntry({ id: 'e-2', note: 'Cà phê sữa', categoryId: 'cat-drink' }),
        makeEntry({ id: 'e-3', note: null }),
      ],
      ledger: [],
    },
  });

  mockUseCopyGroupRows.mockReturnValue({
    ready: true,
    groupRows: [makeGroupRow()],
  });
});

describe('useNoteSuggestions', () => {
  it('returns matching notes from both personal entries and group rows', () => {
    const { result } = renderHook(() =>
      useNoteSuggestions({
        query: 'pho',
        categoryId: null,
        categoryName: null,
        destinationId: null,
        destinationName: null,
        enabled: true,
      }),
    );

    expect(result.current.suggestions).toEqual([
      { note: 'Phở bò', uses: 1, categoryId: 'cat-food' },
    ]);

    const { result: groupResult } = renderHook(() =>
      useNoteSuggestions({
        query: 'lau',
        categoryId: null,
        categoryName: null,
        destinationId: 'trip-1',
        destinationName: 'Đà Lạt',
        enabled: true,
      }),
    );

    expect(groupResult.current.suggestions).toEqual([
      { note: 'Lẩu gà lá é', uses: 1, categoryId: 'cat-food' },
    ]);
  });

  it('returns empty suggestions when disabled', () => {
    const { result } = renderHook(() =>
      useNoteSuggestions({
        query: 'pho',
        categoryId: null,
        categoryName: null,
        destinationId: null,
        destinationName: null,
        enabled: false,
      }),
    );

    expect(result.current.suggestions).toEqual([]);
  });

  it('selects the heading based on query, destinationName, and categoryName', () => {
    const { result: matchHeading } = renderHook(() =>
      useNoteSuggestions({
        query: '  pho ',
        categoryId: 'cat-food',
        categoryName: 'Ăn uống',
        destinationId: 'trip-1',
        destinationName: 'Đà Lạt',
        enabled: true,
      }),
    );
    expect(matchHeading.current.heading).toBe('Khớp với “pho”');

    const { result: groupHeading } = renderHook(() =>
      useNoteSuggestions({
        query: '',
        categoryId: 'cat-food',
        categoryName: 'Ăn uống',
        destinationId: 'trip-1',
        destinationName: 'Đà Lạt',
        enabled: true,
      }),
    );
    expect(groupHeading.current.heading).toBe('Hay dùng trong Đà Lạt');

    const { result: categoryHeading } = renderHook(() =>
      useNoteSuggestions({
        query: '',
        categoryId: 'cat-food',
        categoryName: 'Ăn uống',
        destinationId: null,
        destinationName: null,
        enabled: true,
      }),
    );
    expect(categoryHeading.current.heading).toBe('Hay dùng với Ăn uống');

    const { result: defaultHeading } = renderHook(() =>
      useNoteSuggestions({
        query: '',
        categoryId: null,
        categoryName: null,
        destinationId: null,
        destinationName: null,
        enabled: true,
      }),
    );
    expect(defaultHeading.current.heading).toBe('Hay dùng');
  });
});
