import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type { EntryView, SyncEntryRow, WalletDetailView } from '@cc/core';
import { hydrateEntryView } from '../reports';
import { usePersonalEntry } from '../personalMoney';

const wallet: WalletDetailView = {
  id: 'w-1',
  name: 'Ví chính',
  currency: 'VND',
  balance: 1_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 1_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 1_000_000,
  icon: 'wallet',
  sortOrder: 0,
  archived: false,
  entryCount: 1,
  excludeFromReports: false,
};

const baseSyncRow: SyncEntryRow = {
  id: 'tx-1',
  walletId: 'w-1',
  type: 'expense',
  amount: 500_000,
  categoryId: 'cat-rent',
  assetId: null,
  quantity: null,
  transferId: null,
  counterpartWalletId: null,
  date: '2026-04-05',
  time: '08:00',
  note: 'Tiền nhà',
  tagIds: ['t-1'],
  excludeFromReports: false,
  createdAt: '2026-04-05T01:00:00.000Z',
  syncVersion: 1,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('hydrateEntryView (PM-5)', () => {
  const walletById = new Map([[wallet.id, wallet]]);
  const tagNameById = new Map([['t-1', 'fixed']]);

  it.each([0, 75_000])('preserves a report amount of %s', (reportAmount) => {
    const hydrated = hydrateEntryView({ ...baseSyncRow, reportAmount }, walletById, tagNameById);
    expect(hydrated.reportAmount).toBe(reportAmount);
    expect(hydrated.amount).toBe(500_000);
  });

  it('infers source: "recurring" and preserves ruleId when SyncEntryRow has ruleId', () => {
    const hydrated = hydrateEntryView(
      { ...baseSyncRow, ruleId: 'rule-rent-1' },
      walletById,
      tagNameById,
    );
    expect(hydrated.source).toBe('recurring');
    expect(hydrated.ruleId).toBe('rule-rent-1');
    expect(hydrated.tags).toEqual(['fixed']);
  });

  it('preserves explicit source on SyncEntryRow', () => {
    const hydrated = hydrateEntryView(
      { ...baseSyncRow, source: 'adjustment' },
      walletById,
      tagNameById,
    );
    expect(hydrated.source).toBe('adjustment');
    expect(hydrated.ruleId).toBeUndefined();
  });

  it('defaults to source: "manual" with no ruleId for regular entries', () => {
    const hydrated = hydrateEntryView(baseSyncRow, walletById, tagNameById);
    expect(hydrated.source).toBe('manual');
    expect(hydrated.ruleId).toBeUndefined();
  });
});

describe('usePersonalEntry (PM-4)', () => {
  it('fetches GET /api/me/personal/transactions/:id and returns the entry', async () => {
    const entry: EntryView = {
      id: 'tx-old-1',
      walletId: 'w-1',
      type: 'expense',
      amount: 120_000,
      currency: 'VND',
      categoryId: 'cat-rent',
      assetId: null,
      quantity: null,
      transferId: null,
      counterpartWalletId: null,
      date: '2026-02-10',
      time: null,
      note: 'Old entry',
      tags: [],
      excludeFromReports: false,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-02-10T03:00:00.000Z',
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/me/personal/transactions/tx-old-1')) {
        return Response.json({ entry });
      }
      return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);

    const { result } = renderHook(() => usePersonalEntry('tx-old-1'), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.entry).toEqual(entry);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
