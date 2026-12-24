import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type {
  ImportCheckResult,
  ImportDetailView,
  ImportRowsResult,
  ImportUndoResult,
  ImportView,
} from '@cc/core-capture';
import type { ImportRow } from '@cc/core';
import {
  PERSONAL_IMPORTS_KEY,
  useAssignImportName,
  useImport,
  useImportCheck,
  useImportMapping,
  useImports,
  useSendImportRows,
  useUndoImport,
} from '../imports';
import { PERSONAL_INBOX_KEY } from '@cc/web-data-access/inbox';

type Handler = (
  init: RequestInit | undefined,
  url: string,
  body: unknown,
) => Response | Promise<Response>;

function mockFetch(routes: Record<string, Handler | unknown>) {
  const calls: { method: string; path: string; url: string; body: unknown }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, url, body });
    const handler = routes[`${method} ${path}`];
    if (handler === undefined) {
      return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 });
    }
    if (typeof handler === 'function') return (handler as Handler)(init, url, body);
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

function makeRow(line: number): ImportRow {
  return {
    line,
    date: '2026-11-16',
    time: '19:24',
    type: 'expense',
    amount: 100000 + line,
    currency: 'VND',
    wallet: 'VCB 1111',
    toWallet: null,
    category: null,
    description: `Item ${line}`,
    asset: null,
    quantity: null,
    reference: `ref-${line}`,
    warnings: [],
  };
}

const sampleImport: ImportView = {
  id: 'imp-1',
  provider: 'gemini',
  firstDate: '2026-11-16',
  lastDate: '2026-11-29',
  rowCount: 120,
  sentCount: 120,
  unreadableCount: 0,
  status: 'done',
  createdAt: '2026-11-30T00:00:00Z',
  waiting: 120,
  confirmed: 0,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('import hooks', () => {
  it('useSendImportRows sends 120 rows as 3 requests (50/50/20) with last:true only on the third', async () => {
    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const { calls } = mockFetch({
      'POST /api/me/personal/imports/imp-1/rows': (
        _init: RequestInit | undefined,
        _url: string,
        body: unknown,
      ) => {
        const b = body as { rows: ImportRow[]; last: boolean };
        const result: ImportRowsResult = {
          sent: b.rows.length,
          skippedSeen: 0,
          import: { ...sampleImport, status: b.last ? 'done' : 'sending' },
        };
        return Response.json(result);
      },
    });

    const rows = Array.from({ length: 120 }, (_, idx) => makeRow(idx + 2));
    const { result } = renderHook(() => useSendImportRows(), { wrapper: makeWrapper(qc) });

    let res!: ImportRowsResult;
    await act(async () => {
      res = await result.current.mutateAsync({
        importId: 'imp-1',
        rows,
        answers: {
          wallets: { 'VCB 1111': 'w-1' },
          noWallet: null,
          transferDestinations: {},
          categories: {},
          assets: {},
        },
      });
    });

    expect(calls).toHaveLength(3);
    expect((calls[0]!.body as { rows: ImportRow[]; last: boolean; answers?: unknown }).rows).toHaveLength(50);
    expect((calls[0]!.body as { last: boolean }).last).toBe(false);
    expect((calls[0]!.body as { answers?: unknown }).answers).toBeDefined();

    expect((calls[1]!.body as { rows: ImportRow[]; last: boolean; answers?: unknown }).rows).toHaveLength(50);
    expect((calls[1]!.body as { last: boolean }).last).toBe(false);
    expect((calls[1]!.body as { answers?: unknown }).answers).toBeUndefined();

    expect((calls[2]!.body as { rows: ImportRow[]; last: boolean; answers?: unknown }).rows).toHaveLength(20);
    expect((calls[2]!.body as { last: boolean }).last).toBe(true);
    expect((calls[2]!.body as { answers?: unknown }).answers).toBeUndefined();

    expect(res.sent).toBe(120);
    expect(result.current.progress).toEqual({ sent: 120, total: 120 });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_INBOX_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_IMPORTS_KEY });
  });

  it('useImportCheck splits >200 rows into parts of 200 and merges unknown counts', async () => {
    const qc = makeQueryClient();
    const { calls } = mockFetch({
      'POST /api/me/personal/imports/check': (
        _init: RequestInit | undefined,
        _url: string,
        body: unknown,
      ) => {
        const b = body as { rows: ImportRow[] };
        const result: ImportCheckResult = {
          rows: b.rows.map((r) => ({ line: r.line, status: 'new', refKey: `k-${r.line}` })),
          unknown: {
            wallets: [{ name: 'VCB 1111', nameKey: 'VCB 1111', count: b.rows.length, suggestedWalletId: 'w-1' }],
            noWalletCount: 1,
            transferNoDestination: [],
            categories: [],
            assets: [],
          },
          allowance: { userLeft: 2500, appLeft: 6000 },
        };
        return Response.json(result);
      },
    });

    const rows = Array.from({ length: 250 }, (_, idx) => makeRow(idx + 2));
    const { result } = renderHook(() => useImportCheck(), { wrapper: makeWrapper(qc) });

    let merged!: ImportCheckResult;
    await act(async () => {
      merged = await result.current.mutateAsync({
        provider: 'sheet',
        headerFingerprint: 'date|amount',
        rows,
      });
    });

    expect(calls).toHaveLength(2);
    expect((calls[0]!.body as { rows: ImportRow[] }).rows).toHaveLength(200);
    expect((calls[1]!.body as { rows: ImportRow[] }).rows).toHaveLength(50);
    expect(merged.rows).toHaveLength(250);
    expect(merged.unknown.wallets[0]).toEqual({
      name: 'VCB 1111',
      nameKey: 'VCB 1111',
      count: 250,
      suggestedWalletId: 'w-1',
    });
    expect(merged.unknown.noWalletCount).toBe(2);
  });

  it('useUndoImport loops until done:true and invalidates inbox', async () => {
    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    let step = 0;
    const { calls } = mockFetch({
      'POST /api/me/personal/imports/imp-1/undo': () => {
        step++;
        const result: ImportUndoResult = {
          done: step === 2,
          removed: step === 1 ? 15 : 5,
          import: { ...sampleImport, status: step === 2 ? 'undone' : 'undoing' },
        };
        return Response.json(result);
      },
    });

    const { result } = renderHook(() => useUndoImport(), { wrapper: makeWrapper(qc) });

    let res!: ImportUndoResult;
    await act(async () => {
      res = await result.current.mutateAsync('imp-1');
    });

    expect(calls).toHaveLength(2);
    expect(res.done).toBe(true);
    expect(res.removed).toBe(20);
    expect(res.import.status).toBe('undone');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_INBOX_KEY });
  });

  it('useImportMapping, useImports, and useImport fetch the expected endpoints', async () => {
    const qc = makeQueryClient();
    const detail: ImportDetailView = {
      ...sampleImport,
      undoPreview: { confirmed: 10, waiting: 2, replaced: 0, oversellWarnings: [] },
    };
    mockFetch({
      'GET /api/me/personal/imports/mapping/date%7Camount': { mapping: null },
      'GET /api/me/personal/imports': { imports: [sampleImport] },
      'GET /api/me/personal/imports/imp-1': detail,
    });

    const mappingHook = renderHook(() => useImportMapping('date|amount'), {
      wrapper: makeWrapper(qc),
    });
    const listHook = renderHook(() => useImports(), { wrapper: makeWrapper(qc) });
    const detailHook = renderHook(() => useImport('imp-1'), { wrapper: makeWrapper(qc) });

    await waitFor(() => expect(mappingHook.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(listHook.result.current.isSuccess).toBe(true));
    await waitFor(() => expect(detailHook.result.current.isSuccess).toBe(true));

    expect(mappingHook.result.current.data).toEqual({ mapping: null });
    expect(listHook.result.current.data?.imports).toHaveLength(1);
    expect(detailHook.result.current.data?.undoPreview.confirmed).toBe(10);
  });

  it('useImportCheck tracks progress, retries only failed parts, and does not invalidate inbox', async () => {
    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    let failSecondOnce = true;

    const { calls } = mockFetch({
      'POST /api/me/personal/imports/check': (
        _init: RequestInit | undefined,
        _url: string,
        body: unknown,
      ) => {
        const b = body as { rows: ImportRow[] };
        const firstLine = b.rows[0]!.line;
        if (firstLine === 202 && failSecondOnce) {
          failSecondOnce = false;
          return Response.json(
            { error: { code: 'SERVER_ERROR', message: 'Temporary failure' } },
            { status: 500 },
          );
        }
        const result: ImportCheckResult = {
          rows: b.rows.map((r) => ({ line: r.line, status: 'new', refKey: `k-${r.line}` })),
          unknown: {
            wallets: [],
            noWalletCount: 0,
            transferNoDestination: [],
            categories: [],
            assets: [],
          },
          allowance: { userLeft: 2500, appLeft: 6000 },
        };
        return Response.json(result);
      },
    });

    const rows = Array.from({ length: 450 }, (_, idx) => makeRow(idx + 2));
    const input = {
      provider: 'sheet' as const,
      headerFingerprint: 'date|amount',
      rows,
    };
    const { result } = renderHook(() => useImportCheck(), { wrapper: makeWrapper(qc) });

    // First attempt fails on part 2 (lines 202..401)
    await act(async () => {
      await expect(result.current.mutateAsync(input)).rejects.toThrow();
    });
    expect(calls).toHaveLength(2);
    expect(result.current.progress).toEqual({ checked: 200, total: 450 });

    // Retry skips part 1 and only sends part 2 and part 3
    let merged!: ImportCheckResult;
    await act(async () => {
      merged = await result.current.mutateAsync(input);
    });
    expect(calls).toHaveLength(4);
    expect((calls[2]!.body as { rows: ImportRow[] }).rows[0]!.line).toBe(202);
    expect((calls[3]!.body as { rows: ImportRow[] }).rows[0]!.line).toBe(402);
    expect(merged.rows).toHaveLength(450);
    expect(result.current.progress).toEqual({ checked: 450, total: 450 });
    expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: PERSONAL_INBOX_KEY });
  });

  it('useAssignImportName posts to /:id/assign and invalidates inbox', async () => {
    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const { calls } = mockFetch({
      'POST /api/me/personal/imports/imp-1/assign': { updated: 5 },
    });

    const { result } = renderHook(() => useAssignImportName(), { wrapper: makeWrapper(qc) });
    let res!: { updated: number };
    await act(async () => {
      res = await result.current.mutateAsync({
        importId: 'imp-1',
        kind: 'wallet',
        nameKey: 'VCB 1111',
        targetId: 'w-1',
      });
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toEqual({
      kind: 'wallet',
      nameKey: 'VCB 1111',
      targetId: 'w-1',
    });
    expect(res).toEqual({ updated: 5 });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_INBOX_KEY });
  });
});
