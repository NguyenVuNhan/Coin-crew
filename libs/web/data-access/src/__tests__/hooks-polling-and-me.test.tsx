import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type { MeResponse, TripView } from '@cc/core';

const { apiFetchMock } = vi.hoisted(() => ({
  apiFetchMock: vi.fn(),
}));

vi.mock('../client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../client')>();
  return {
    ...actual,
    apiFetch: apiFetchMock,
  };
});

import { useMe, useTripView } from '../hooks';
import { usePushKey } from '../push';

function makeWrapper(queryClient: QueryClient) {
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
}

function makeTripView(version: number): TripView {
  return {
    trip: {
      id: 't-1',
      name: 'Da Lat',
      version,
      archived: false,
    },
  } as unknown as TripView;
}

function makeMeResponse(): MeResponse {
  return {
    user: {
      id: 'u-1',
      name: 'An',
      email: 'an@example.com',
      avatarUrl: null,
      zaloName: null,
    },
    signIn: { zalo: false },
    mergeRequests: { incoming: [], outgoing: [], joining: [], claim: null },
  } as unknown as MeResponse;
}

async function flushQueries(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  apiFetchMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useTripView polling (GR-2)', () => {
  it('(a) never calls /version when pollMs is 0', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/trips/t-1') return makeTripView(1);
      if (path === '/api/trips/t-1/version') return { version: 1 };
      throw new Error(`Unexpected path: ${path}`);
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useTripView('t-1', 0), {
      wrapper: makeWrapper(queryClient),
    });

    await act(async () => {
      await flushQueries();
    });
    expect(result.current.view?.trip.version).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });

    const versionCalls = apiFetchMock.mock.calls.filter(([p]) => p === '/api/trips/t-1/version');
    expect(versionCalls).toHaveLength(0);
  });

  it('(b) makes no /version call before pollMs elapses, then makes one after', async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/trips/t-1') return makeTripView(1);
      if (path === '/api/trips/t-1/version') return { version: 1 };
      throw new Error(`Unexpected path: ${path}`);
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useTripView('t-1', 20_000), {
      wrapper: makeWrapper(queryClient),
    });

    await act(async () => {
      await flushQueries();
    });
    expect(result.current.view?.trip.version).toBe(1);

    // At t = 0 right after view loads: no /version call
    expect(apiFetchMock.mock.calls.filter(([p]) => p === '/api/trips/t-1/version')).toHaveLength(0);

    // Just before pollMs elapses: still no /version call
    await act(async () => {
      await vi.advanceTimersByTimeAsync(19_999);
    });
    expect(apiFetchMock.mock.calls.filter(([p]) => p === '/api/trips/t-1/version')).toHaveLength(0);

    // Once pollMs elapses: exactly 1 /version call
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await flushQueries();
    });
    expect(apiFetchMock.mock.calls.filter(([p]) => p === '/api/trips/t-1/version')).toHaveLength(1);
  });

  it('(c) invalidates and refetches the trip view when /version changes', async () => {
    let serverVersion = 1;
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === '/api/trips/t-1') return makeTripView(serverVersion);
      if (path === '/api/trips/t-1/version') return { version: serverVersion };
      throw new Error(`Unexpected path: ${path}`);
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useTripView('t-1', 20_000), {
      wrapper: makeWrapper(queryClient),
    });

    await act(async () => {
      await flushQueries();
    });
    expect(result.current.view?.trip.version).toBe(1);
    expect(apiFetchMock.mock.calls.filter(([p]) => p === '/api/trips/t-1')).toHaveLength(1);

    serverVersion = 2;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });

    expect(apiFetchMock.mock.calls.filter(([p]) => p === '/api/trips/t-1/version')).toHaveLength(1);
    expect(apiFetchMock.mock.calls.filter(([p]) => p === '/api/trips/t-1')).toHaveLength(2);
    expect(result.current.view?.trip.version).toBe(2);
  });
});

describe('useMe staleTime (ON-4b)', () => {
  it('(d) does not refetch /api/me on a second mount within 60s', async () => {
    apiFetchMock.mockResolvedValue(makeMeResponse());

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = makeWrapper(queryClient);

    const first = renderHook(() => useMe(), { wrapper });
    await act(async () => {
      await flushQueries();
    });
    expect(first.result.current.data?.user?.id).toBe('u-1');
    expect(apiFetchMock).toHaveBeenCalledTimes(1);

    // Advance 30s (within 60s staleTime) and mount a second consumer
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    const second = renderHook(() => useMe(), { wrapper });
    await act(async () => {
      await flushQueries();
    });
    expect(second.result.current.data?.user?.id).toBe('u-1');
    expect(apiFetchMock).toHaveBeenCalledTimes(1);

    first.unmount();
    second.unmount();

    // Advance past 60s total -> next mount refetches
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    const third = renderHook(() => useMe(), { wrapper });
    await act(async () => {
      await flushQueries();
    });
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    third.unmount();
  });
});

describe('usePushKey enabled option (ON-9)', () => {
  it('does not fetch /api/push/key when enabled is false', async () => {
    apiFetchMock.mockResolvedValue({ publicKey: 'AQAB' });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => usePushKey({ enabled: false }), {
      wrapper: makeWrapper(queryClient),
    });

    await act(async () => {
      await flushQueries();
    });

    expect(result.current.fetchStatus).toBe('idle');
    expect(apiFetchMock).not.toHaveBeenCalled();
  });
});
