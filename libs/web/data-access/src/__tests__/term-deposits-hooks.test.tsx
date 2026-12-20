// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type { TermDepositInput } from '@cc/core';
import { LOANS_KEY } from '../contractLoans';
import { WALLETS_KEY } from '../personal';
import { PERSONAL_LIST_KEY, PERSONAL_REPORT_KEY, PERSONAL_SUMMARY_KEY } from '../personalMoney';
import { DEPOSITS_KEY, useCloseDeposit, useCreateDeposit } from '../termDeposits';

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
  vi.unstubAllGlobals();
});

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
