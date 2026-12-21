import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type { EntriesResponse, EntryInput } from '@cc/core';
import {
  PERSONAL_CATEGORIES_KEY,
  PERSONAL_TAGS_KEY,
  useCreateEntry,
  useDeleteEntry,
  useRestoreEntries,
  useUpdateEntry,
} from '../personalMoney';

function mockEntriesFetch() {
  const fetchMock = vi.fn(async () => {
    const body: EntriesResponse = { entries: [] };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('entry mutations invalidate tags and categories', () => {
  const sampleInput: EntryInput = {
    type: 'expense',
    walletId: 'w1',
    amount: 50_000,
    categoryId: 'c1',
    date: '2026-11-16',
  };

  it.each(['create', 'update'] as const)('refreshes reservation and entry queries after a %s conflict', async (operation) => {
    const conflict = Response.json({ error: { code: 'CONFLICT', message: 'Cash changed' } }, { status: 409 });
    const fetchMock = vi.fn(async () => conflict);
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children);
    const keys = [['reservations'], ['wallets'], ['entry', 'e1']].map(
      (parts) => ['me', 'personal', ...parts],
    );
    keys.forEach((key) => client.setQueryData(key, { stale: true }));
    const { result } = renderHook(() => ({ create: useCreateEntry(), update: useUpdateEntry() }), { wrapper });

    await act(async () => {
      const mutation = operation === 'create'
        ? result.current.create.mutateAsync(sampleInput)
        : result.current.update.mutateAsync({ id: 'e1', input: sampleInput });
      await expect(mutation).rejects.toMatchObject({ status: 409 });
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(keys.every((key) => client.getQueryState(key)?.isInvalidated)).toBe(true);
  });

  it('useCreateEntry, useUpdateEntry, useDeleteEntry, useRestoreEntries invalidate PERSONAL_TAGS_KEY and PERSONAL_CATEGORIES_KEY', async () => {
    mockEntriesFetch();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);

    const { result: createHook } = renderHook(() => useCreateEntry(), { wrapper });
    await act(async () => {
      await createHook.current.mutateAsync(sampleInput);
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: PERSONAL_TAGS_KEY });
    expect(spy).toHaveBeenCalledWith({ queryKey: PERSONAL_CATEGORIES_KEY });

    spy.mockClear();
    const { result: updateHook } = renderHook(() => useUpdateEntry(), { wrapper });
    await act(async () => {
      await updateHook.current.mutateAsync({ id: 'e1', input: sampleInput });
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: PERSONAL_TAGS_KEY });
    expect(spy).toHaveBeenCalledWith({ queryKey: PERSONAL_CATEGORIES_KEY });

    spy.mockClear();
    const { result: deleteHook } = renderHook(() => useDeleteEntry(), { wrapper });
    await act(async () => {
      await deleteHook.current.mutateAsync('e1');
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: PERSONAL_TAGS_KEY });
    expect(spy).toHaveBeenCalledWith({ queryKey: PERSONAL_CATEGORIES_KEY });

    spy.mockClear();
    const { result: restoreHook } = renderHook(() => useRestoreEntries(), { wrapper });
    await act(async () => {
      await restoreHook.current.mutateAsync({ entries: [] });
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: PERSONAL_TAGS_KEY });
    expect(spy).toHaveBeenCalledWith({ queryKey: PERSONAL_CATEGORIES_KEY });
  });
});
