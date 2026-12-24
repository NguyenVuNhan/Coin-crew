import { describe, it, expect, afterEach, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import type { MeResponse } from '@cc/core';

vi.mock('@cc/web-data-access/txCopy/hooks', () => ({
  requestGroupCopySync: vi.fn(() => Promise.resolve()),
}));

import { invalidateTripMutation } from '../tripInvalidation';
import { PEOPLE_SUMMARY_QUERY_KEY, confirmSettlement, settle } from '../people';
import { writePersonalHint } from '@cc/web-data-access/personalHint';
import { requestGroupCopySync } from '@cc/web-data-access/txCopy/hooks';

const mockedRequestGroupCopySync = vi.mocked(requestGroupCopySync);

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function makeMe(personalArea: boolean): MeResponse {
  return {
    user: {
      id: 'u-1',
      name: 'Minh',
      email: 'minh@example.com',
      avatarUrl: null,
      gender: null,
      zaloName: null,
      providers: ['google'],
      consentAt: '2026-01-01T00:00:00Z',
    },
    signIn: { zalo: false },
    mergeRequests: { incoming: [], outgoing: [], joining: [], claim: null },
    ...(personalArea ? { personalArea: true } : {}),
  };
}

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  writePersonalHint(false);
});

describe('invalidateTripMutation', () => {
  it('invalidates trip, trips, me activity, me people + summary, and pay queries', async () => {
    const qc = makeQueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();

    await invalidateTripMutation(qc, 't-1');

    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        ['trip', 't-1'],
        ['trips'],
        ['me', 'activity'],
        ['me', 'people'],
        PEOPLE_SUMMARY_QUERY_KEY,
        ['pay'],
      ]),
    );
    expect(mockedRequestGroupCopySync).not.toHaveBeenCalled();
  });

  it('forwards refetchType to the trip query when provided', async () => {
    const qc = makeQueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();

    await invalidateTripMutation(qc, 't-2', { refetchType: 'all' });

    expect(spy).toHaveBeenCalledWith({ queryKey: ['trip', 't-2'], refetchType: 'all' });
  });

  it('requests group copy sync when cached me has personalArea on', async () => {
    const qc = makeQueryClient();
    qc.setQueryData(['me'], makeMe(true));
    vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();

    await invalidateTripMutation(qc, 't-1');

    expect(mockedRequestGroupCopySync).toHaveBeenCalledTimes(1);
  });

  it('does not request group copy sync when cached me has personalArea off, even if hint is set', async () => {
    writePersonalHint(true);
    const qc = makeQueryClient();
    qc.setQueryData(['me'], makeMe(false));
    vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();

    await invalidateTripMutation(qc, 't-1');

    expect(mockedRequestGroupCopySync).not.toHaveBeenCalled();
  });

  it('falls back to personalHint when me is not yet cached', async () => {
    writePersonalHint(true);
    const qc = makeQueryClient();
    vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();

    await invalidateTripMutation(qc, 't-1');

    expect(mockedRequestGroupCopySync).toHaveBeenCalledTimes(1);
  });
});

describe('invalidatePersonViews (via settle / confirmSettlement)', () => {
  it('also invalidates trip prefix, trips, and pay queries', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ settlementId: 's-1', status: 'confirmed' })),
    );
    const qc = makeQueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();

    await settle('u:u-2', 50_000, 'fromOwner', qc);

    const keys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        PEOPLE_SUMMARY_QUERY_KEY,
        ['me', 'people'],
        ['me', 'trips'],
        ['trip'],
        ['trips'],
        ['pay'],
      ]),
    );

    spy.mockClear();
    await confirmSettlement('s-1', qc);
    const confirmKeys = spy.mock.calls.map((c) => c[0]?.queryKey);
    expect(confirmKeys).toEqual(
      expect.arrayContaining([['trip'], ['trips'], ['pay'], PEOPLE_SUMMARY_QUERY_KEY]),
    );
  });
});
