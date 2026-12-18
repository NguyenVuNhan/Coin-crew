import { describe, it, expect, afterEach, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useBudgetsProgress } from '../budgets';
import { useTxCopy } from '../txCopy/hooks';

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  client.setQueryData(['me'], {
    user: { id: 'u-gate-test', email: 'me@example.com', name: 'Me' },
    personalArea: true,
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe('budgets & txCopy enabled gating (PM-11)', () => {
  it('useTxCopy({ enabled: false }) stays unavailable and does not call /api/me/personal/sync', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({}));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useTxCopy({ enabled: false }), {
      wrapper: makeWrapper(),
    });

    await new Promise((r) => setTimeout(r, 30));

    expect(result.current.status).toBe('unavailable');
    expect(result.current.snapshot).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('useBudgetsProgress({ enabled: false }) makes no budgets, progress, or sync calls', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({}));
    vi.stubGlobal('fetch', fetchMock);

    renderHook(() => useBudgetsProgress({ enabled: false }), {
      wrapper: makeWrapper(),
    });

    await new Promise((r) => setTimeout(r, 30));

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
