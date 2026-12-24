import { act, renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReservationCommand } from '@cc/core-loans';
import { createElement, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLoanReadiness } from '@cc/web-data-access/contractLoans';
import { useReservationMove, useReservations } from '../reservations';

function setOwner(client: QueryClient, id: string) {
  client.setQueryData(['me'], { user: { id } });
}

function setup() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retryDelay: 0 },
    },
  });
  setOwner(client, 'owner-a');
  return {
    client,
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children),
  };
}

const input = {
  kind: 'move',
  toReservationId: 'destination',
  revision: 3,
  walletId: 'wallet-a',
  date: '2026-12-20',
  amount: 1_000,
} as const satisfies Omit<ReservationCommand, 'requestId'>;

afterEach(() => {
  onlineManager.setOnline(true);
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('reservation commands', () => {
  it('retries a lost response with the same request ID and refreshes both wallet views', async () => {
    const { client, wrapper } = setup();
    const staleKeys = [
      ['me', 'personal', 'wallets', 'wallet-a'],
      ['me', 'personal', 'wallets', 'wallet-b'],
      ...['reservations', 'deposits', 'loans', 'entry', 'list', 'summary', 'budgets', 'report'].map(
        (key) => ['me', 'personal', key, 'fixture'],
      ),
    ];
    staleKeys.forEach((key) => client.setQueryData(key, { stale: true }));
    const requestIds: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (path: string, init: RequestInit) => {
      expect(path).toMatch(/\/api\/me\/personal\/reservations\/source\/movements$/);
      expect(init.method).toBe('POST');
      const body = JSON.parse(String(init.body));
      expect(body).toMatchObject(input);
      requestIds.push(body.requestId);
      if (requestIds.length === 1) throw new TypeError('lost response');
      return Response.json({ reservation: { id: 'source' }, movements: [] });
    }));

    const { result } = renderHook(() => useReservationMove(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync({ reservationId: 'source', input });
    });

    expect(requestIds).toHaveLength(2);
    expect(requestIds[0]).toEqual(expect.any(String));
    expect(requestIds[1]).toBe(requestIds[0]);
    expect(staleKeys.filter((key) => !client.getQueryState(key)?.isInvalidated)).toEqual([]);
  });

  it('refreshes stale data after a conflict and waits for a new submission', async () => {
    const { client, wrapper } = setup();
    const key = ['me', 'personal', 'reservations'];
    client.setQueryData(key, { stale: true });
    const commands: ReservationCommand[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_path: string, init: RequestInit) => {
      commands.push(JSON.parse(String(init.body)));
      return commands.length === 1
        ? Response.json({ error: { code: 'CONFLICT', message: 'Reservation changed' } }, { status: 409 })
        : Response.json({ reservation: { id: 'source' }, movements: [] });
    }));
    const { result } = renderHook(() => useReservationMove(), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync({ reservationId: 'source', input })).rejects.toMatchObject({
        status: 409,
      });
    });
    expect(commands).toHaveLength(1);
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);

    await act(async () => {
      await result.current.mutateAsync({ reservationId: 'source', input: { ...input, revision: 4 } });
    });
    expect(commands[1]).toMatchObject({ revision: 4 });
    expect(commands[1]?.requestId).not.toBe(commands[0]?.requestId);
  });

  it('reuses a pending receipt after a failed retry and a new query client', async () => {
    vi.stubGlobal('crypto', {
      randomUUID: crypto.randomUUID.bind(crypto),
      subtle: { digest: async () => new Uint8Array([1, 2, 3]).buffer },
    });
    const requestIds: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_path: string, init: RequestInit) => {
      requestIds.push(JSON.parse(String(init.body)).requestId);
      if (requestIds.length < 3) throw new TypeError('lost response');
      return Response.json({ reservation: { id: 'source' }, movements: [] });
    }));

    const first = renderHook(() => useReservationMove(), { wrapper: setup().wrapper });
    await act(async () => {
      await expect(first.result.current.mutateAsync({ reservationId: 'source', input })).rejects.toMatchObject({
        status: 0,
      });
    });
    first.unmount();

    const second = renderHook(() => useReservationMove(), { wrapper: setup().wrapper });
    await act(async () => {
      await second.result.current.mutateAsync({ reservationId: 'source', input });
    });
    expect(requestIds).toEqual([requestIds[0], requestIds[0], requestIds[0]]);
  });

  it('rejects an offline write after the signed-in owner changes', async () => {
    const { client, wrapper } = setup();
    onlineManager.setOnline(false);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { result } = renderHook(() => useReservationMove(), { wrapper });

    const pending = result.current.mutateAsync({ reservationId: 'source', input }).catch((error: unknown) => error);
    await waitFor(() => expect(result.current.isPaused).toBe(true));
    await act(async () => {
      setOwner(client, 'owner-b');
      onlineManager.setOnline(true);
      await expect(pending).resolves.toMatchObject({ status: 401 });
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('loads a separate reservation cache when the owner changes', async () => {
    const { client, wrapper } = setup();
    let owner = 'owner-a';
    let finish: (() => void) | undefined;
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (owner === 'owner-b') await new Promise<void>((resolve) => { finish = resolve; });
      return Response.json({ reservations: [{ id: owner }], lots: [], wallets: [] });
    }));
    const { result } = renderHook(() => useReservations(), { wrapper });
    await waitFor(() => expect(result.current.data?.reservations[0]?.id).toBe('owner-a'));

    act(() => {
      owner = 'owner-b';
      setOwner(client, owner);
    });
    await waitFor(() => expect(result.current.data).toBeUndefined());
    await waitFor(() => expect(finish).toBeDefined());
    finish?.();
    await waitFor(() => expect(result.current.data?.reservations[0]?.id).toBe('owner-b'));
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
});
