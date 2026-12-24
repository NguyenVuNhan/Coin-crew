// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type { TermDepositInput } from '@cc/core';
import { LOANS_KEY } from '@cc/web-data-access/contractLoans';
import { WALLETS_KEY } from '@cc/web-data-access/personal';
import { PERSONAL_LIST_KEY, PERSONAL_REPORT_KEY, PERSONAL_SUMMARY_KEY } from '@cc/web-data-access/personalMoney';
import { DEPOSITS_KEY } from '@cc/web-data-access/financialKeys';
import { useCloseDeposit, useCreateDeposit, type CreateDepositInput } from '../termDeposits';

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

function setup() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(['me'], { user: { id: 'owner-a' } });
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  return { invalidateSpy, wrapper };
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
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

const renewal: CreateDepositInput = {
  walletId: 'wallet-a', amount: 10_000, rateBps: 500, startDate: '2026-12-21', endDate: '2027-06-21',
  reservationId: 'house', renewalFunding: 'automatic', fundingLots: [{ lotId: 'old', amount: 10_000 }],
};

describe('term deposit hooks', () => {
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

  it('replays an automatic renewal with its original lots after refresh', async () => {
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
    const withoutOldLots = { ...renewal, fundingLots: [] };
    expect(refreshed.result.current.hasPendingCommand(withoutOldLots)).toBe(true);
    expect(refreshed.result.current.hasPendingCommand({ ...withoutOldLots, amount: 12_000 })).toBe(false);
    expect(refreshed.result.current.hasPendingCommand({
      ...withoutOldLots, renewalFunding: 'selected',
    })).toBe(false);
    const changedIntent = { ...withoutOldLots, amount: 12_000 };
    await act(async () => {
      await refreshed.result.current.mutateAsync(changedIntent);
    });
    expect(JSON.parse(bodies[2]!)).toMatchObject({ amount: 12_000, fundingLots: [] });
    expect(JSON.parse(bodies[2]!).requestId).not.toBe(JSON.parse(bodies[0]!).requestId);
    expect(refreshed.result.current.hasPendingCommand(withoutOldLots)).toBe(true);
    await act(async () => {
      await refreshed.result.current.mutateAsync(withoutOldLots);
    });

    expect(bodies).toHaveLength(4);
    expect(JSON.parse(bodies[0]!)).toMatchObject({ fundingLots: renewal.fundingLots, requestId: expect.any(String) });
    expect(JSON.parse(bodies[0]!)).not.toHaveProperty('renewalFunding');
    expect(bodies[1]).toBe(bodies[0]);
    expect(bodies[3]).toBe(bodies[0]);
    expect(refreshed.result.current.hasPendingCommand(withoutOldLots)).toBe(false);
  });

  it('uses the rebuilt funding and a fresh request ID after a definitive conflict', async () => {
    const inputs: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_path: string, init: RequestInit) => {
      inputs.push(JSON.parse(String(init.body)));
      if (inputs.length === 1) return Response.json({ error: { code: 'CONFLICT' } }, { status: 409 });
      return Response.json({ deposit: { id: 'deposit-a' } });
    }));
    const { result } = renderHook(() => useCreateDeposit(), { wrapper: setup().wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync(renewal)).rejects.toMatchObject({ status: 409 });
    });

    const refreshed = { ...renewal, fundingLots: [{ lotId: 'new', amount: 10_000 }] };
    expect(result.current.hasPendingCommand(refreshed)).toBe(false);
    await act(async () => {
      await result.current.mutateAsync(refreshed);
    });

    expect(inputs).toHaveLength(2);
    expect(inputs[1]).toMatchObject({ fundingLots: refreshed.fundingLots, requestId: expect.any(String) });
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
