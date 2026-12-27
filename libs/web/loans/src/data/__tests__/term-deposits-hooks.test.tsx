// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type { TermDepositInput } from '@cc/core';
import { LOANS_KEY, useLoanReadiness } from '@cc/web-data-access/contractLoans';
import { WALLETS_KEY } from '@cc/web-data-access/personal';
import { PERSONAL_LIST_KEY, PERSONAL_REPORT_KEY, PERSONAL_SUMMARY_KEY } from '@cc/web-data-access/personalMoney';
import { DEPOSITS_KEY } from '@cc/web-data-access/financialKeys';
import { useCloseDeposit, useCreateDeposit, useDeposits, type CreateDepositInput } from '../termDeposits';

function mockApi() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        method: (init?.method ?? 'GET').toUpperCase(),
        path: String(input).replace(/^https?:\/\/[^/]+/, ''),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return Response.json({ deposit: { id: 'dep-1' } });
    }),
  );
  return calls;
}

function setOwner(client: QueryClient, id: string) {
  client.setQueryData(['me'], { user: { id } });
}

function setup() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  setOwner(queryClient, 'owner-a');
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  return { invalidateSpy, wrapper, client: queryClient };
}

const KEYS = [
  DEPOSITS_KEY,
  LOANS_KEY,
  WALLETS_KEY,
  PERSONAL_SUMMARY_KEY,
  PERSONAL_REPORT_KEY,
  PERSONAL_LIST_KEY,
];

afterEach(() => {
  onlineManager.setOnline(true);
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

const renewal: CreateDepositInput = {
  walletId: 'wallet-a', amount: 10_000, rateBps: 500, startDate: '2026-12-21', endDate: '2027-06-21',
};

describe('term deposit hooks', () => {
  it('retries a lost response with the same request ID and refreshes both wallet views', async () => {
    const { client, wrapper } = setup();
    const staleKeys = [
      ['me', 'personal', 'wallets', 'wallet-a'],
      ['me', 'personal', 'wallets', 'wallet-b'],
      ...['deposits', 'loans', 'entry', 'list', 'summary', 'budgets', 'report'].map(
        (key) => ['me', 'personal', key, 'fixture'],
      ),
    ];
    staleKeys.forEach((key) => client.setQueryData(key, { stale: true }));
    const requestIds: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
      expect(path).toMatch(/\/api\/me\/personal\/deposits$/);
      expect(init.method).toBe('POST');
      const body = JSON.parse(String(init.body));
      expect(body).toMatchObject(renewal);
      requestIds.push(body.requestId);
      if (requestIds.length === 1) throw new TypeError('lost response');
      return Response.json({ deposit: { id: 'deposit-a' } });
    }));

    const { result } = renderHook(() => useCreateDeposit(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(renewal);
    });

    expect(requestIds).toHaveLength(2);
    expect(requestIds[0]).toEqual(expect.any(String));
    expect(requestIds[1]).toBe(requestIds[0]);
    expect(staleKeys.filter((key) => !client.getQueryState(key)?.isInvalidated)).toEqual([]);
  });

  it('rejects an offline write after the signed-in owner changes', async () => {
    const { client, wrapper } = setup();
    onlineManager.setOnline(false);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useCreateDeposit(), { wrapper });

    const pending = result.current.mutateAsync(renewal).catch((error: unknown) => error);
    await waitFor(() => expect(result.current.isPaused).toBe(true));
    await act(async () => {
      setOwner(client, 'owner-b');
      onlineManager.setOnline(true);
      await expect(pending).resolves.toMatchObject({ status: 401 });
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('loads a separate deposit cache when the owner changes', async () => {
    const { client, wrapper } = setup();
    let owner = 'owner-a';
    let finish: (() => void) | undefined;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (owner === 'owner-b') await new Promise<void>((resolve) => { finish = resolve; });
      return Response.json({ deposits: [{ id: owner }] });
    }));
    const { result } = renderHook(() => useDeposits(), { wrapper });
    await waitFor(() => expect(result.current.data?.deposits[0]?.id).toBe('owner-a'));

    act(() => {
      owner = 'owner-b';
      setOwner(client, owner);
    });
    await waitFor(() => expect(result.current.data).toBeUndefined());
    await waitFor(() => expect(finish).toBeDefined());
    finish?.();
    await waitFor(() => expect(result.current.data?.deposits[0]?.id).toBe('owner-b'));
  });

  it('reads the unwrapped readiness response from the encoded loan URL', async () => {
    const { wrapper } = setup();
    const overview = { monthlyTarget: 10_000 };
    vi.stubGlobal('fetch', vi.fn(async (path: string) => {
      expect(path).toMatch(/\/api\/me\/personal\/loans\/loan%2F1\/readiness$/);
      return Response.json(overview);
    }));
    const { result } = renderHook(() => useLoanReadiness('loan/1'), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(overview));
  });

  it('create posts the input and invalidates the money queries', async () => {
    const calls = mockApi();
    const { invalidateSpy, wrapper } = setup();
    const input: TermDepositInput = {
      walletId: 'w-save',
      amount: 50_000_000,
      rateBps: 550,
      startDate: '2026-12-11',
      endDate: '2027-06-11',
    };

    const { result } = renderHook(() => useCreateDeposit(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(input);
    });

    expect(calls).toEqual([{
      method: 'POST', path: '/api/me/personal/deposits',
      body: { ...input, requestId: expect.any(String) },
    }]);
    for (const queryKey of KEYS) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey });
    }
  });

  it('replays the original deposit after refresh even after a different submission', async () => {
    vi.stubGlobal('crypto', webcrypto);
    const bodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_path: string, init: RequestInit) => {
      bodies.push(String(init.body));
      if (bodies.length <= 2) throw new TypeError('lost response');
      return Response.json({ deposit: { id: 'deposit-a' } });
    }));
    const first = renderHook(() => useCreateDeposit(), { wrapper: setup().wrapper });
    await act(async () => {
      await expect(first.result.current.mutateAsync(renewal)).rejects.toMatchObject({ status: 0 });
    });
    first.unmount();

    const refreshed = renderHook(() => useCreateDeposit(), { wrapper: setup().wrapper });
    const changedIntent = { ...renewal, amount: 12_000 };
    await act(async () => {
      await refreshed.result.current.mutateAsync(changedIntent);
    });
    expect(JSON.parse(bodies[2]!)).toMatchObject({ amount: 12_000 });
    expect(JSON.parse(bodies[2]!).requestId).not.toBe(JSON.parse(bodies[0]!).requestId);
    await act(async () => {
      await refreshed.result.current.mutateAsync(renewal);
    });

    expect(bodies).toHaveLength(4);
    expect(JSON.parse(bodies[0]!)).toMatchObject({ ...renewal, requestId: expect.any(String) });
    expect(bodies[1]).toBe(bodies[0]);
    expect(bodies[3]).toBe(bodies[0]);
  });

  it('uses a fresh request ID after a definitive conflict', async () => {
    const inputs: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_path: string, init: RequestInit) => {
      inputs.push(JSON.parse(String(init.body)));
      if (inputs.length === 1) return Response.json({ error: { code: 'CONFLICT' } }, { status: 409 });
      return Response.json({ deposit: { id: 'deposit-a' } });
    }));
    const { client, wrapper } = setup();
    client.setQueryData(DEPOSITS_KEY, { deposits: [] });
    const { result } = renderHook(() => useCreateDeposit(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync(renewal)).rejects.toMatchObject({ status: 409 });
    });

    expect(inputs).toHaveLength(1);
    expect(client.getQueryState(DEPOSITS_KEY)?.isInvalidated).toBe(true);
    await act(async () => {
      await result.current.mutateAsync(renewal);
    });

    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toMatchObject({ ...renewal, requestId: expect.any(String) });
    expect(inputs[1]?.requestId).not.toBe(inputs[0]?.requestId);
  });

  it('close posts to the close route and invalidates the money queries', async () => {
    const calls = mockApi();
    const { invalidateSpy, wrapper } = setup();

    const { result } = renderHook(() => useCloseDeposit(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ id: 'dep-1' });
    });

    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/me/personal/deposits/dep-1/close',
    ]);
    for (const queryKey of KEYS) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey });
    }
  });

  it('close sends the picked close day', async () => {
    const calls = mockApi();
    const { wrapper } = setup();

    const { result } = renderHook(() => useCloseDeposit(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ id: 'dep-1', date: '2026-12-01' });
    });

    expect(calls).toEqual([
      { method: 'POST', path: '/api/me/personal/deposits/dep-1/close',
        body: { date: '2026-12-01', requestId: expect.any(String) } },
    ]);
  });
});
