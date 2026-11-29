// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type {
  AcceptRequest,
  AcceptResponse,
  AllocKindResponse,
  AllocKindsResponse,
  AllocPlanInput,
  AllocPlanResponse,
  AllocPlansResponse,
  AllocPlanView,
  AllocWalletResponse,
  AllocWalletsResponse,
  BreakdownResponse,
  DistributionResponse,
  SuggestRequest,
  SuggestResponse,
  WalletRateResponse,
} from '@cc/core';
import { WALLETS_KEY } from '../personal';
import { PERSONAL_PLANNED_KEY, PERSONAL_SUMMARY_KEY } from '../personalMoney';
import {
  ALLOC_DISTRIBUTION_KEY,
  ALLOC_KINDS_KEY,
  ALLOC_PLANS_KEY,
  ALLOC_WALLETS_KEY,
  useAcceptSuggestion,
  useAllocKinds,
  useAllocPlans,
  useAllocWallets,
  useBreakdown,
  useCreateAllocKind,
  useDeleteAllocKind,
  useDeleteAllocPlan,
  useDistribution,
  useSaveAllocPlan,
  useSaveAllocWallet,
  useSetCurrentPlan,
  useSetWalletRate,
  useSuggestion,
  useUpdateAllocKind,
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
  it('fetches kinds and supports create/update/delete kind mutations', async () => {
    const kindsRes: AllocKindsResponse = {
      kinds: [{ id: 'kind-sav', name: 'Tiết kiệm', assetGroupName: null }],
    };
    const createdRes: AllocKindResponse = {
      kind: { id: 'kind-cry', name: 'Crypto', assetGroupName: 'Crypto' },
    };
    const updatedRes: AllocKindResponse = {
      kind: { id: 'kind-cry', name: 'Tiền mã hóa', assetGroupName: 'Crypto' },
    };

    const { calls } = mockApi({
      'GET /api/me/personal/allocation/kinds': kindsRes,
      'POST /api/me/personal/allocation/kinds': createdRes,
      'PATCH /api/me/personal/allocation/kinds/kind-cry': updatedRes,
      'DELETE /api/me/personal/allocation/kinds/kind-cry': null,
    });

    const qc = makeQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = makeWrapper(qc);

    const { result: kindsHook } = renderHook(() => useAllocKinds(), { wrapper });
    await waitFor(() => expect(kindsHook.current.isSuccess).toBe(true));
    expect(kindsHook.current.data).toEqual(kindsRes);

    const { result: createHook } = renderHook(() => useCreateAllocKind(), { wrapper });
    await act(async () => {
      await createHook.current.mutateAsync({ name: 'Crypto' });
    });

    const { result: updateHook } = renderHook(() => useUpdateAllocKind(), { wrapper });
    await act(async () => {
      await updateHook.current.mutateAsync({ id: 'kind-cry', name: 'Tiền mã hóa' });
    });

    const { result: deleteHook } = renderHook(() => useDeleteAllocKind(), { wrapper });
    await act(async () => {
      await deleteHook.current.mutateAsync('kind-cry');
    });

    expect(calls.filter((c) => c.method !== 'GET').map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/me/personal/allocation/kinds',
      'PATCH /api/me/personal/allocation/kinds/kind-cry',
      'DELETE /api/me/personal/allocation/kinds/kind-cry',
    ]);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_KINDS_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_DISTRIBUTION_KEY });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ALLOC_PLANS_KEY });
  });

  it('fetches allocation wallets and saves wallet kind/fund settings', async () => {
    const walletsRes: AllocWalletsResponse = {
      wallets: [{ walletId: 'w-house', kindId: 'kind-sav', fund: null }],
    };
    const savedRes: AllocWalletResponse = {
      wallet: {
        walletId: 'w-house',
        kindId: 'kind-sav',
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
        kindId: 'kind-sav',
        fund: { target: 480_000_000, targetCurrency: 'VND', dueMmdd: '12-20', priority: false },
      });
    });

    expect(calls[1]).toMatchObject({
      method: 'PUT',
      path: '/api/me/personal/allocation/wallets/w-house',
      body: {
        kindId: 'kind-sav',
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
