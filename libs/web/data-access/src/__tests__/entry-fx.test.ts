import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type {
  EntryFx,
  EntryInput,
  FxLastRatesResponse,
  PairRateResponse,
  SyncEntryRow,
  WalletDetailView,
} from '@cc/core';
import { hydrateEntryView } from '../reports';
import { fetchPairRate } from '../exchangeRate';
import {
  useCreateEntry,
  useDeleteEntry,
  useFxLastRates,
  useRestoreEntries,
  useUpdateEntry,
} from '../personalMoney';
import {
  TX_COPY_FORMAT,
  deleteTxCopy,
  openTxCopyStore,
  type TxCopyState,
} from '../txCopy/store';

type Handler = (init: RequestInit | undefined, url: string) => Response | Promise<Response>;

function mockFetch(routes: Record<string, Handler | unknown>) {
  const calls: { method: string; path: string; url: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({
      method,
      path,
      url,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const handler = routes[`${method} ${path}`];
    if (handler === undefined) {
      return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
    }
    if (typeof handler === 'function') return (handler as Handler)(init, url);
    if (handler === null) return new Response(null, { status: 204 });
    return Response.json(handler);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

function makeWrapper(queryClient: QueryClient) {
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

const sampleWallet: WalletDetailView = {
  id: 'w-1',
  name: 'Cash',
  currency: 'VND',
  balance: 5_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 5_000_000,
  startDate: '2025-01-01',
  startCostVnd: null,
  vndValue: 5_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 1,
};

const sampleFx: EntryFx = {
  currency: 'USD',
  amount: 10,
  rate: 25_000,
  rateMode: 'rate',
  rateSource: 'online',
};

function makeSyncRow(id: string, overrides: Partial<SyncEntryRow> = {}): SyncEntryRow {
  return {
    id,
    walletId: 'w-1',
    type: 'expense',
    amount: 250_000,
    categoryId: 'cat-food',
    assetId: null,
    quantity: null,
    transferId: null,
    counterpartWalletId: null,
    date: '2026-12-01',
    time: '12:00',
    note: 'Lunch',
    tagIds: ['tag-1'],
    excludeFromReports: false,
    createdAt: '2026-12-01T05:00:00.000Z',
    syncVersion: 1,
    ...overrides,
  };
}

function makeState(): TxCopyState {
  return {
    format: TX_COPY_FORMAT,
    epoch: 'epoch-1',
    version: 1,
    ledgerVersion: 0,
    ready: true,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('hydrateEntryView fx', () => {
  it('preserves fx when present on SyncEntryRow', () => {
    const walletById = new Map([[sampleWallet.id, sampleWallet]]);
    const tagNameById = new Map([['tag-1', 'travel']]);
    const row = makeSyncRow('e-1', { fx: sampleFx });

    const view = hydrateEntryView(row, walletById, tagNameById);
    expect(view.fx).toEqual(sampleFx);
  });

  it('omits fx key when absent on SyncEntryRow', () => {
    const walletById = new Map([[sampleWallet.id, sampleWallet]]);
    const tagNameById = new Map([['tag-1', 'travel']]);
    const row = makeSyncRow('e-2');

    const view = hydrateEntryView(row, walletById, tagNameById);
    expect(view.fx).toBeUndefined();
    expect('fx' in view).toBe(false);
  });
});

describe('txCopy store fx persistence', () => {
  it('stores fx on apply and clears fx when replaced by a row without fx', async () => {
    const userId = `fx-store-${Date.now()}`;
    const store = await openTxCopyStore(userId);
    expect(store).not.toBeNull();

    try {
      await store!.saveState(makeState());
      await store!.apply({
        entries: [makeSyncRow('e-1', { fx: sampleFx })],
        removedIds: [],
      });

      const firstLoad = await store!.load();
      expect(firstLoad?.entries).toHaveLength(1);
      expect(firstLoad?.entries[0]?.fx).toEqual(sampleFx);

      await store!.apply({
        entries: [makeSyncRow('e-1', { syncVersion: 2 })],
        removedIds: [],
      });

      const secondLoad = await store!.load();
      expect(secondLoad?.entries).toHaveLength(1);
      expect(secondLoad?.entries[0]?.fx).toBeUndefined();
      expect('fx' in secondLoad!.entries[0]!).toBe(false);
    } finally {
      await deleteTxCopy(userId);
    }
  });
});

describe('fetchPairRate', () => {
  it('fetches /api/me/personal/exchange-rate with encoded from and to params', async () => {
    const payload: PairRateResponse = {
      from: 'USD',
      to: 'VND',
      rate: 25_400,
      fetchedAt: '2026-12-02T10:00:00.000Z',
      source: 'online',
      stale: false,
    };
    const { calls } = mockFetch({
      'GET /api/me/personal/exchange-rate': payload,
    });

    const result = await fetchPairRate('USD', 'VND');
    expect(result).toEqual(payload);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('/api/me/personal/exchange-rate?from=USD&to=VND');
  });
});

describe('useFxLastRates and entry mutation invalidation', () => {
  it('hits /api/me/personal/fx/last-rates?to=VND and caches under [personal, fx, last-rates, VND]', async () => {
    const payload: FxLastRatesResponse = {
      to: 'VND',
      used: ['USD'],
      rates: { USD: { rate: 25_000, at: '2026-12-02T10:00:00.000Z' } },
    };
    const { calls } = mockFetch({
      'GET /api/me/personal/fx/last-rates': payload,
    });

    const queryClient = makeQueryClient();
    const { result } = renderHook(() => useFxLastRates('VND'), {
      wrapper: makeWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(payload);
    expect(calls[0]!.url).toBe('/api/me/personal/fx/last-rates?to=VND');
    expect(queryClient.getQueryData(['me', 'personal', 'fx', 'last-rates', 'VND'])).toEqual(payload);
  });

  it('respects enabled: false', () => {
    const { calls } = mockFetch({
      'GET /api/me/personal/fx/last-rates': { to: 'VND', used: [], rates: {} },
    });

    const queryClient = makeQueryClient();
    renderHook(() => useFxLastRates('VND', { enabled: false }), {
      wrapper: makeWrapper(queryClient),
    });

    expect(calls).toHaveLength(0);
  });

  it('invalidates [personal, fx, last-rates] on create, update, delete, and restore entry', async () => {
    let fetchCount = 0;
    const { calls } = mockFetch({
      'GET /api/me/personal/fx/last-rates': () => {
        fetchCount += 1;
        return Response.json({
          to: 'VND',
          used: ['USD'],
          rates: { USD: { rate: 25_000 + fetchCount, at: '2026-12-02T10:00:00.000Z' } },
        } satisfies FxLastRatesResponse);
      },
      'POST /api/me/personal/transactions': { entries: [] },
      'PATCH /api/me/personal/transactions/e-1': { entries: [] },
      'DELETE /api/me/personal/transactions/e-1': { entries: [] },
      'POST /api/me/personal/transactions/restore': { entries: [] },
    });

    const queryClient = makeQueryClient();
    const wrapper = makeWrapper(queryClient);

    const ratesHook = renderHook(() => useFxLastRates('VND'), { wrapper });
    await waitFor(() => expect(ratesHook.result.current.isSuccess).toBe(true));
    expect(fetchCount).toBe(1);

    const entryInput: EntryInput = {
      walletId: 'w-1',
      type: 'expense',
      amount: 250_000,
      categoryId: 'cat-food',
      date: '2026-12-02',
    };

    const createHook = renderHook(() => useCreateEntry(), { wrapper });
    await act(async () => {
      await createHook.result.current.mutateAsync(entryInput);
    });
    await waitFor(() => expect(fetchCount).toBe(2));

    const updateHook = renderHook(() => useUpdateEntry(), { wrapper });
    await act(async () => {
      await updateHook.result.current.mutateAsync({ id: 'e-1', input: entryInput });
    });
    await waitFor(() => expect(fetchCount).toBe(3));

    const deleteHook = renderHook(() => useDeleteEntry(), { wrapper });
    await act(async () => {
      await deleteHook.result.current.mutateAsync('e-1');
    });
    await waitFor(() => expect(fetchCount).toBe(4));

    const restoreHook = renderHook(() => useRestoreEntries(), { wrapper });
    await act(async () => {
      await restoreHook.result.current.mutateAsync({ entries: [] });
    });
    await waitFor(() => expect(fetchCount).toBe(5));

    expect(calls.filter((c) => c.path === '/api/me/personal/fx/last-rates')).toHaveLength(5);
  });
});
