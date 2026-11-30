// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type {
  AcceptRequest,
  AcceptResponse,
  AllocPlanInput,
  AllocPlanResponse,
  AllocPlansResponse,
  AllocPlanView,
  AllocWalletResponse,
  AllocWalletsResponse,
  BreakdownResponse,
  CategoriesResponse,
  DistributionResponse,
  SuggestRequest,
  SuggestResponse,
  WalletRateResponse,
} from '@cc/core';
import { WALLETS_KEY } from '../personal';
import {
  PERSONAL_CATEGORIES_KEY,
  PERSONAL_PLANNED_KEY,
  PERSONAL_SUMMARY_KEY,
} from '../personalMoney';
import {
  ALLOC_DISTRIBUTION_KEY,
  ALLOC_PLANS_KEY,
  ALLOC_WALLETS_KEY,
  useAcceptSuggestion,
  useAllocPlans,
  useAllocWallets,
  useBreakdown,
  useDeleteAllocPlan,
  useDistribution,
  useSaveAllocPlan,
  useSaveAllocWallet,
  useSetCurrentPlan,
  useSetWalletRate,
  useSuggestion,
} from '../allocation';

type Handler = (init: RequestInit | undefined, url: string) => Response | Promise<Response>;

function mockApi(routes: Record<string, Handler | unknown>) {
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

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

function makeWrapper(queryClient: QueryClient) {
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
}

const samplePlan: AllocPlanView = {
  id: 'plan-1',
  name: 'Hằng tháng',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  priorityCapPct: 50,
  trigger: { ruleId: null, categoryId: 'cat-salary', walletId: 'w-bank' },
  fixed: [],
  kinds: [
    { kindId: 'kind-sav', targetBps: 5000, services: [] },
    { kindId: 'kind-cry', targetBps: 3000, services: [] },
    { kindId: 'kind-stk', targetBps: 2000, services: [] },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('allocation data hooks', () => {
  it('reading plans refreshes a cached category list that lacks Đầu tư, not one that has it', async () => {
    mockApi({ 'GET /api/me/personal/allocation/plans': { plans: [samplePlan] } });

    const stale: CategoriesResponse = {
      categories: [
        { id: 'c-food', parentId: null, type: 'expense', name: 'Ăn uống', icon: 'food', hidden: false, sortOrder: 0, systemKey: 'food' },
      ],
      recentIds: [],
    };
    const qc = makeQueryClient();
    qc.setQueryData(PERSONAL_CATEGORIES_KEY, stale);
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useAllocPlans(), { wrapper: makeWrapper(qc) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(spy).toHaveBeenCalledWith({ queryKey: PERSONAL_CATEGORIES_KEY });

    const fresh: CategoriesResponse = {
      categories: [
        ...stale.categories,
        { id: 'u:invest', parentId: null, type: 'expense', name: 'Đầu tư', icon: 'trending-up', hidden: false, sortOrder: 1, systemKey: 'invest' },
      ],
      recentIds: [],
    };
    const qc2 = makeQueryClient();
    qc2.setQueryData(PERSONAL_CATEGORIES_KEY, fresh);
    const spy2 = vi.spyOn(qc2, 'invalidateQueries');
    const { result: r2 } = renderHook(() => useAllocPlans(), { wrapper: makeWrapper(qc2) });
    await waitFor(() => expect(r2.current.isSuccess).toBe(true));
    expect(spy2).not.toHaveBeenCalledWith({ queryKey: PERSONAL_CATEGORIES_KEY });
  });

  it('fetches allocation wallets and saves wallet fund settings', async () => {
    const walletsRes: AllocWalletsResponse = {
      wallets: [{ walletId: 'w-house', fund: null }],
    };
    const savedRes: AllocWalletResponse = {
      wallet: {
        walletId: 'w-house',
        fund: { target: 480_000_000, targetCurrency: 'VND', dueMmdd: '12-20', priority: false },
      },
    };

    const { calls } = mockApi({
      'GET /api/me/personal/allocation/wallets': walletsRes,
      'PUT /api/me/personal/allocation/wallets/w-house': savedRes,
    });

    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = makeWrapper(qc);

    const { result: listHook } = renderHook(() => useAllocWallets(), { wrapper });
    await waitFor(() => expect(listHook.current.isSuccess).toBe(true));
    expect(listHook.current.data).toEqual(walletsRes);

    const { result: saveHook } = renderHook(() => useSaveAllocWallet(), { wrapper });
    await act(async () => {
      await saveHook.current.mutateAsync({
        walletId: 'w-house',
        fund: { target: 480_000_000, targetCurrency: 'VND', dueMmdd: '12-20', priority: false },
      });
    });

    expect(calls[1]).toMatchObject({
      method: 'PUT',
      path: '/api/me/personal/allocation/wallets/w-house',
      body: {
        fund: { target: 480_000_000, targetCurrency: 'VND', dueMmdd: '12-20', priority: false },
      },
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_WALLETS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_DISTRIBUTION_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_PLANS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: WALLETS_KEY });
  });

  it('set rate invalidates wallets, distribution and personal summary', async () => {
    const rateRes: WalletRateResponse = {
      rate: { walletId: 'w-binance', forAmount: 1250, vndAmount: 32_500_000, setOn: '2026-11-30' },
    };

    const { calls } = mockApi({
      'PUT /api/me/personal/wallets/w-binance/rate': rateRes,
    });

    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = makeWrapper(qc);

    const { result } = renderHook(() => useSetWalletRate(), { wrapper });
    await act(async () => {
      const res = await result.current.mutateAsync({ walletId: 'w-binance', vndAmount: 32_500_000 });
      expect(res).toEqual(rateRes);
    });

    expect(calls[0]).toMatchObject({
      method: 'PUT',
      path: '/api/me/personal/wallets/w-binance/rate',
      body: { vndAmount: 32_500_000 },
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: WALLETS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_DISTRIBUTION_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_SUMMARY_KEY });
  });

  it('reads and mutates plans (create, update, set current, delete)', async () => {
    const plansRes: AllocPlansResponse = { plans: [samplePlan] };
    const planRes: AllocPlanResponse = { plan: samplePlan };
    const input: AllocPlanInput = {
      name: 'Hằng tháng',
      leanPreset: 'normal',
      roundStep: 10_000,
      kinds: [
        { kindId: 'kind-sav', targetBps: 5000 },
        { kindId: 'kind-cry', targetBps: 3000 },
        { kindId: 'kind-stk', targetBps: 2000 },
      ],
    };

    const { calls } = mockApi({
      'GET /api/me/personal/allocation/plans': plansRes,
      'POST /api/me/personal/allocation/plans': planRes,
      'PUT /api/me/personal/allocation/plans/plan-1': planRes,
      'POST /api/me/personal/allocation/plans/plan-1/current': planRes,
      'DELETE /api/me/personal/allocation/plans/plan-1': null,
    });

    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = makeWrapper(qc);

    const { result: plansHook } = renderHook(() => useAllocPlans(), { wrapper });
    await waitFor(() => expect(plansHook.current.isSuccess).toBe(true));
    expect(plansHook.current.data).toEqual(plansRes);

    const { result: saveHook } = renderHook(() => useSaveAllocPlan(), { wrapper });
    await act(async () => {
      await saveHook.current.mutateAsync({ input });
      await saveHook.current.mutateAsync({ id: 'plan-1', input });
    });

    const { result: currentHook } = renderHook(() => useSetCurrentPlan(), { wrapper });
    await act(async () => {
      await currentHook.current.mutateAsync('plan-1');
    });

    const { result: deleteHook } = renderHook(() => useDeleteAllocPlan(), { wrapper });
    await act(async () => {
      await deleteHook.current.mutateAsync('plan-1');
    });

    expect(calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/me/personal/allocation/plans',
      'PUT /api/me/personal/allocation/plans/plan-1',
      'POST /api/me/personal/allocation/plans/plan-1/current',
      'DELETE /api/me/personal/allocation/plans/plan-1',
    ]);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_PLANS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_DISTRIBUTION_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_PLANNED_KEY });
  });

  it('fetches distribution by kind/wallet and breakdown for a kind or wallet', async () => {
    const distRes: DistributionResponse = {
      rows: [
        {
          id: 'kind-sav',
          name: 'Tiết kiệm',
          vnd: 22_000_000,
          pending: 0,
          pct: 22,
          targetPct: 50,
          gap: -28_000_000,
        },
      ],
      waitingToInvest: 3_000_000,
      unrated: [{ walletId: 'w-binance', name: 'Binance', currency: 'USDT' }],
      plan: { id: 'plan-1', name: 'Hằng tháng' },
      waitingSuggestionId: 'pi-1',
    };
    const breakdownRes: BreakdownResponse = {
      byWallet: [{ walletId: 'w-sav', name: 'Ví Tiết kiệm', vnd: 22_000_000, pending: 0 }],
      byAsset: [],
    };

    const { calls } = mockApi({
      'GET /api/me/personal/allocation/distribution': distRes,
      'GET /api/me/personal/allocation/breakdown': breakdownRes,
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);

    const { result: distHook } = renderHook(() => useDistribution('kind'), { wrapper });
    await waitFor(() => expect(distHook.current.isSuccess).toBe(true));
    expect(distHook.current.data).toEqual(distRes);
    expect(calls[0]?.url).toBe('/api/me/personal/allocation/distribution?by=kind');

    const { result: disabledBreakdown } = renderHook(() => useBreakdown(null), { wrapper });
    expect(disabledBreakdown.current.fetchStatus).toBe('idle');

    const { result: breakdownHook } = renderHook(() => useBreakdown({ kindId: 'kind-sav' }), {
      wrapper,
    });
    await waitFor(() => expect(breakdownHook.current.isSuccess).toBe(true));
    expect(breakdownHook.current.data).toEqual(breakdownRes);
    expect(calls[1]?.url).toBe('/api/me/personal/allocation/breakdown?kindId=kind-sav');
  });

  it('queries live suggestion and propagates lock diff errors', async () => {
    const suggestInput: SuggestRequest = { amount: 10_000_000, planId: 'plan-1' };
    const suggestRes: SuggestResponse = {
      total: 10_000_000,
      lines: [
        {
          key: 'kind:kind-sav',
          section: 'split',
          kindId: 'kind-sav',
          walletId: null,
          amount: 7_810_000,
          reason: 'under',
          pctOff: 30,
          locked: false,
        },
      ],
      transfers: [],
      advice: [],
      plan: samplePlan,
      billsWindowEnd: '2026-12-31',
    };

    const { calls } = mockApi({
      'POST /api/me/personal/allocation/suggest': (init: RequestInit | undefined) => {
        const parsed = JSON.parse(String(init?.body)) as SuggestRequest;
        if (parsed.locks) {
          return Response.json(
            { error: { code: 'VALIDATION', message: 'Locked lines mismatch', diff: -500_000 } },
            { status: 422 },
          );
        }
        return Response.json(suggestRes);
      },
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);

    const { result: idleHook } = renderHook(() => useSuggestion(null), { wrapper });
    expect(idleHook.current.fetchStatus).toBe('idle');

    const { result: okHook } = renderHook(() => useSuggestion(suggestInput), { wrapper });
    await waitFor(() => expect(okHook.current.isSuccess).toBe(true));
    expect(okHook.current.data).toEqual(suggestRes);

    const lockedInput: SuggestRequest = {
      amount: 10_000_000,
      locks: { 'kind:kind-sav': 10_500_000 },
    };
    const { result: errHook } = renderHook(() => useSuggestion(lockedInput), { wrapper });
    await waitFor(() => expect(errHook.current.isError).toBe(true));
    expect(errHook.current.error?.details.diff).toBe(-500_000);
    expect(calls).toHaveLength(2);
  });

  it('accept invalidates planned + distribution + wallets', async () => {
    const acceptReq: AcceptRequest = {
      suggestionItemId: 'pi-1',
      amount: 10_000_000,
      planId: 'plan-1',
      sourceWalletId: 'w-bank',
      lines: [
        {
          walletId: 'w-sav',
          amount: 7_810_000,
          parts: [{ kindId: 'kind-sav', amount: 7_810_000 }],
        },
      ],
    };
    const acceptRes: AcceptResponse = { items: [], created: 1 };

    const { calls } = mockApi({
      'POST /api/me/personal/allocation/accept': acceptRes,
    });

    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = makeWrapper(qc);

    const { result } = renderHook(() => useAcceptSuggestion(), { wrapper });
    await act(async () => {
      const res = await result.current.mutateAsync(acceptReq);
      expect(res).toEqual(acceptRes);
    });

    expect(calls[0]).toMatchObject({
      method: 'POST',
      path: '/api/me/personal/allocation/accept',
      body: acceptReq,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: PERSONAL_PLANNED_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_DISTRIBUTION_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: WALLETS_KEY });
  });
});
