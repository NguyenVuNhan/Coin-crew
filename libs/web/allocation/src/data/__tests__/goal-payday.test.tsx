// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { formatMoney, type RecurringRuleView, type ReportData, type ReportQuery } from '@cc/core';
import type { AllocPlanView, GoalFacts, GoalWalletRate } from '@cc/core-allocation';
import type { ApiClientError } from '@cc/web-data-access/client';
import type { ReportHookOptions } from '@cc/web-data-access/reports';
import { setLang } from '@cc/web-i18n';
import { useGoalPaydayLine, useSixMonthsSpending } from '../goalPayday';

const mockUsePersonalReport = vi.fn<
  (
    query: ReportQuery,
    opts?: ReportHookOptions,
  ) => {
    data: ReportData | undefined;
    tagFirstDates: Record<string, string> | undefined;
    isPending: boolean;
    error: ApiClientError | null;
    source: 'copy' | 'server' | 'pending';
    refetch: () => void;
  }
>();

vi.mock('@cc/web-data-access/reports', () => ({
  usePersonalReport: (query: ReportQuery, opts?: ReportHookOptions) =>
    mockUsePersonalReport(query, opts),
}));

type Handler = (init: RequestInit | undefined, url: string) => Response | Promise<Response>;

function mockApi(routes: Record<string, Handler | unknown>) {
  const calls: { method: string; path: string; url: string }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ method, path, url });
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

const vndRate: GoalWalletRate = { currency: 'VND', balance: 0, vndValue: 0 };
const usdNoRate: GoalWalletRate = { currency: 'USD', balance: 0, vndValue: 0 };

const makeGoal = (o: Partial<GoalFacts> = {}): GoalFacts => ({
  targetAmount: 12_000_000,
  targetDate: '2027-06-20',
  reached: false,
  saved: 0,
  ...o,
});

const makePlan = (o: Partial<AllocPlanView> = {}): AllocPlanView => ({
  id: 'plan-1',
  name: 'Monthly',
  isCurrent: true,
  sortOrder: 0,
  leanPreset: 'normal',
  roundStep: 10_000,
  trigger: { ruleId: null, categoryId: null, walletId: null, dayOfMonth: 5 },
  fixed: [],
  kinds: [],
  walletIds: ['w-sav'],
  ...o,
});

const makeReportData = (o: {
  baseline3mSpent?: number | null;
  previousSpent?: number;
  spent?: number;
}): ReportData => ({
  period: {
    mode: 'month',
    from: '2027-01-01',
    to: '2027-01-31',
    effectiveTo: '2027-01-05',
    inProgress: true,
    granularity: 'day',
    previous: { from: '2026-12-01', to: '2026-12-31', effectiveTo: '2026-12-31' },
    baselines: [],
  },
  currency: 'VND',
  approximate: false,
  singleWallet: null,
  totals: { spent: o.spent ?? 0, income: 0, net: -(o.spent ?? 0) },
  perCurrency: [],
  previousDelta: {
    previousSpent: o.previousSpent ?? 0,
    previousIncome: 0,
    spentDiff: 0,
    incomeDiff: 0,
    spentPct: null,
    incomePct: null,
  },
  baseline3m:
    o.baseline3mSpent !== undefined && o.baseline3mSpent !== null
      ? {
          previousSpent: o.baseline3mSpent,
          previousIncome: 0,
          spentDiff: 0,
          incomeDiff: 0,
          spentPct: null,
          incomePct: null,
          historyCount: 3,
        }
      : null,
  unratedWallets: [],
  countedCount: 0,
  hasAnyUnratedOnly: false,
  healthSeries: [],
  spendingByCategory: [],
  incomeByCategory: [],
  tags: { expense: [], income: [], hasMultiTagOverlap: false },
  walletBalance: null,
  countedRows: [],
});

beforeEach(() => {
  setLang('en');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 5, 10, 0, 0));
  mockUsePersonalReport.mockReturnValue({
    data: undefined,
    tagFirstDates: undefined,
    isPending: true,
    error: null,
    source: 'pending',
    refetch: vi.fn(),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  mockUsePersonalReport.mockReset();
});

describe('useGoalPaydayLine', () => {
  it('returns null and makes no requests when goal is null', () => {
    const { calls } = mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    const { result } = renderHook(
      () => useGoalPaydayLine({ walletId: 'w-sav', goal: null, rate: vndRate }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    expect(result.current).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('returns dated state with formatted amount and dd/mm/yyyy date', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    const { result } = renderHook(
      () => useGoalPaydayLine({ walletId: 'w-sav', goal: makeGoal(), rate: vndRate }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      state: { kind: 'dated', amount: 2_000_000, date: '2027-06-20' },
      text: `Each payday will suggest about ${formatMoney(2_000_000, 'VND')} until 20/06/2027`,
      needsPlan: false,
    });
  });

  it('returns in_plan state for an undated goal included in the plan', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan({ walletIds: ['w-sav'] })] },
    });

    const { result } = renderHook(
      () =>
        useGoalPaydayLine({
          walletId: 'w-sav',
          goal: makeGoal({ targetDate: null }),
          rate: vndRate,
        }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      state: { kind: 'in_plan' },
      text: "Gets its share of your plan until it's full",
      needsPlan: false,
    });
  });

  it('returns not_in_plan for walletId null (a new wallet) with no date', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan({ walletIds: ['w-sav'] })] },
    });

    const { result } = renderHook(
      () =>
        useGoalPaydayLine({
          walletId: null,
          goal: makeGoal({ targetDate: null }),
          rate: vndRate,
        }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      state: { kind: 'not_in_plan' },
      text: "Not in your allocation plan, so payday won't add to it",
      needsPlan: true,
    });
  });

  it('returns no_plan with needsPlan true when there are no plans', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [] },
    });

    const { result } = renderHook(
      () => useGoalPaydayLine({ walletId: 'w-sav', goal: makeGoal(), rate: vndRate }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      state: { kind: 'no_plan' },
      text: "You have no allocation plan yet, so payday won't add to it",
      needsPlan: true,
    });
  });

  it('returns date_passed when the goal date has passed and wallet is in the plan', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan({ walletIds: ['w-sav'] })] },
    });

    const { result } = renderHook(
      () =>
        useGoalPaydayLine({
          walletId: 'w-sav',
          goal: makeGoal({ targetDate: '2027-01-04', saved: 1_000_000 }),
          rate: vndRate,
        }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      state: { kind: 'date_passed' },
      text: "The date has passed. This now follows your plan's share until it's full",
      needsPlan: false,
    });
  });

  it('returns finished when a dated goal has been reached', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    const { result } = renderHook(
      () =>
        useGoalPaydayLine({
          walletId: 'w-sav',
          goal: makeGoal({ reached: true, saved: 0 }),
          rate: vndRate,
        }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      state: { kind: 'finished' },
      text: "Goal reached, so payday won't add more",
      needsPlan: false,
    });
  });

  it('returns full when an undated goal is already filled', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    const { result } = renderHook(
      () =>
        useGoalPaydayLine({
          walletId: 'w-sav',
          goal: makeGoal({ targetDate: null, saved: 12_000_000 }),
          rate: vndRate,
        }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      state: { kind: 'full' },
      text: 'Full for now. Payday adds to it again if you use some',
      needsPlan: false,
    });
  });

  it('returns no_rate when a foreign-currency goal has no VND conversion rate', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    const { result } = renderHook(
      () => useGoalPaydayLine({ walletId: 'w-sav', goal: makeGoal(), rate: usdNoRate }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({
      state: { kind: 'no_rate' },
      text: "Can't convert this goal to VND, so payday ignores it",
      needsPlan: false,
    });
  });

  it('uses the active recurring trigger rule when the plan has a trigger ruleId', async () => {
    const rule: RecurringRuleView = {
      id: 'rule-salary',
      draft: {
        type: 'income',
        walletId: 'w-main',
        amount: 20_000_000,
        tags: [],
        note: null,
      },
      schedule: {
        unit: 'month',
        every: 1,
        monthDay: 5,
        startDate: '2027-01-05',
        end: { kind: 'never' },
      },
      askMe: false,
      status: 'active',
      pausedReason: null,
      nextDueOn: '2027-02-05',
      lastConfirmedOn: '2027-01-05',
    };

    mockApi({
      'GET /api/me/personal/allocation/plans': {
        plans: [
          makePlan({
            trigger: { ruleId: 'rule-salary', categoryId: null, walletId: null, dayOfMonth: null },
          }),
        ],
      },
      'GET /api/me/personal/recurring/rules': { rules: [rule] },
    });

    const { result } = renderHook(
      () => useGoalPaydayLine({ walletId: 'w-sav', goal: makeGoal(), rate: vndRate }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.state).toEqual({ kind: 'dated', amount: 2_000_000, date: '2027-06-20' });
  });

  it('returns null while plans are loading', () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': () => new Promise<Response>(() => {}),
    });

    const { result } = renderHook(
      () => useGoalPaydayLine({ walletId: 'w-sav', goal: makeGoal(), rate: vndRate }),
      { wrapper: makeWrapper(makeQueryClient()) },
    );

    expect(result.current).toBeNull();
  });

  it('returns null when plans request fails', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'boom' } }, { status: 500 }),
    });

    const qc = makeQueryClient();
    const { result } = renderHook(
      () => useGoalPaydayLine({ walletId: 'w-sav', goal: makeGoal(), rate: vndRate }),
      { wrapper: makeWrapper(qc) },
    );

    await waitFor(() => expect(qc.getQueryState(['me', 'personal', 'allocation', 'plans'])?.status).toBe('error'));
    expect(result.current).toBeNull();
  });
});

describe('useSixMonthsSpending', () => {
  it('makes no requests and returns null when disabled', () => {
    const { calls } = mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan()] },
    });

    const { result } = renderHook(() => useSixMonthsSpending(false), {
      wrapper: makeWrapper(makeQueryClient()),
    });

    expect(result.current).toBeNull();
    expect(calls).toHaveLength(0);
    expect(mockUsePersonalReport).toHaveBeenCalledWith(
      { mode: 'month', month: '2027-01', includeGroups: true },
      { enabled: false, retryOnFallback: false, skipWalletsIfCached: true },
    );
  });

  it('returns 60,000,000 for average spending of 10,000,000', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan({ roundStep: 10_000 })] },
    });
    mockUsePersonalReport.mockReturnValue({
      data: makeReportData({ baseline3mSpent: 10_000_000, previousSpent: 8_000_000, spent: 5_000_000 }),
      tagFirstDates: undefined,
      isPending: false,
      error: null,
      source: 'server',
      refetch: vi.fn(),
    });

    const { result } = renderHook(() => useSixMonthsSpending(true), {
      wrapper: makeWrapper(makeQueryClient()),
    });

    await waitFor(() => expect(result.current).toBe(60_000_000));
  });

  it('falls back from baseline3m to previousDelta to totals.spent, returning null when zero', async () => {
    mockApi({
      'GET /api/me/personal/allocation/plans': { plans: [makePlan({ roundStep: 50_000 })] },
    });

    mockUsePersonalReport.mockReturnValue({
      data: makeReportData({ baseline3mSpent: 0, previousSpent: 10_002_000, spent: 4_000_000 }),
      tagFirstDates: undefined,
      isPending: false,
      error: null,
      source: 'server',
      refetch: vi.fn(),
    });

    const qc = makeQueryClient();
    const { result: fromPrev } = renderHook(() => useSixMonthsSpending(true), {
      wrapper: makeWrapper(qc),
    });
    await waitFor(() => expect(fromPrev.current).toBe(60_000_000));

    mockUsePersonalReport.mockReturnValue({
      data: makeReportData({ baseline3mSpent: null, previousSpent: 0, spent: 0 }),
      tagFirstDates: undefined,
      isPending: false,
      error: null,
      source: 'server',
      refetch: vi.fn(),
    });

    const { result: zero } = renderHook(() => useSixMonthsSpending(true), {
      wrapper: makeWrapper(qc),
    });
    expect(zero.current).toBeNull();
  });
});
