import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import type {
  CategoriesResponse,
  CategoryView,
  EntriesResponse,
  EntryInput,
  EntryView,
  ListResponse,
  MeResponse,
  PersonalSummary,
  SyncEntryRow,
  SyncResponse,
  TagView,
  WalletDetailsResponse,
  WalletDetailView,
} from '@cc/core';
import { sessionStore } from '@cc/web-platform/session';
import { WALLETS_KEY } from '../personal';
import {
  PERSONAL_CATEGORIES_KEY,
  PERSONAL_LIST_KEY,
  PERSONAL_SUMMARY_KEY,
  PERSONAL_TAGS_KEY,
  useCreateEntry,
  useDeleteEntry,
  usePersonalList,
  usePersonalSummary,
  useUpdateEntry,
  useWalletDetails,
} from '../personalMoney';
import { useCurrentMonthReportTotals } from '../reports';
import { forgetTxCopy, useTxCopy } from '../txCopy/hooks';
import { forgetGroupCopy } from '../txCopy/groupCopy';
import { patchCreatedEntryCaches } from '../entryCachePatch';

const USER_A = 'fast-save-user-a';
const USER_B = 'fast-save-user-b';

vi.mock('@cc/web-util/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-util/localDate')>();
  return {
    ...actual,
    todayLocal: () => '2026-12-20',
    currentMonthLocal: () => '2026-12',
  };
});

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type Handler = (init: RequestInit | undefined, url: string) => Response | Promise<Response>;

function mockFetch(routes: Record<string, Handler | unknown>) {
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

function makeWrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
}

function makeMe(userId: string): MeResponse {
  return {
    user: {
      id: userId,
      email: `${userId}@example.com`,
      name: userId,
      consentAt: '2026-10-01T00:00:00.000Z',
      providers: ['google'],
    },
    signIn: { zalo: false },
    mergeRequests: { incoming: [], outgoing: [] },
    personalArea: true,
  };
}

function makeWallet(overrides: Partial<WalletDetailView> = {}): WalletDetailView {
  return {
    id: 'w-1',
    name: 'Cash',
    currency: 'VND',
    balance: 1_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 1_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 1_000_000,
    icon: null,
    sortOrder: 0,
    archived: false,
    excludeFromReports: false,
    entryCount: 1,
    ...overrides,
  };
}

const foodCat: CategoryView = {
  id: 'c-food',
  parentId: null,
  type: 'expense',
  name: 'Food',
  icon: 'utensils',
  hidden: false,
  sortOrder: 0,
};

const coffeeCat: CategoryView = {
  id: 'c-coffee',
  parentId: 'c-food',
  type: 'expense',
  name: 'Coffee',
  icon: 'coffee',
  hidden: false,
  sortOrder: 1,
};

const salaryCat: CategoryView = {
  id: 'c-salary',
  parentId: null,
  type: 'income',
  name: 'Salary',
  icon: 'wallet',
  hidden: false,
  sortOrder: 2,
};

const workTag: TagView = { id: 't-work', name: 'work', useCount: 1 };

function makeEntryView(overrides: Partial<EntryView> = {}): EntryView {
  return {
    id: 'e-new',
    walletId: 'w-1',
    type: 'expense',
    amount: 55_000,
    currency: 'VND',
    categoryId: 'c-coffee',
    assetId: null,
    quantity: null,
    transferId: null,
    counterpartWalletId: null,
    date: '2026-12-20',
    time: '10:30',
    note: 'Morning coffee',
    tags: ['work'],
    excludeFromReports: false,
    source: 'manual',
    beforeStart: false,
    createdAt: '2026-12-20T03:30:00.000Z',
    ...overrides,
  };
}

it('keeps a returned saving together at the recent limit during a local save', () => {
  const qc = makeQueryClient();
  const key = [...PERSONAL_LIST_KEY, { recent: 2 }];
  const rows = (['principal', 'interest'] as const).map((part) => ({
    kind: 'entry' as const,
    entry: makeEntryView({ id: part, type: 'income', deposit: { id: 'saving', part }, createdAt: '2026-12-19T03:30:00.000Z' }),
  }));
  qc.setQueryData<ListResponse>(key, { rows, totals: [] });
  patchCreatedEntryCaches(qc, makeEntryView(), undefined, USER_A);
  expect(qc.getQueryData<ListResponse>(key)?.rows).toEqual([{ kind: 'entry', entry: makeEntryView() }, ...rows]);
});

function makeSyncEntry(overrides: Partial<SyncEntryRow> = {}): SyncEntryRow {
  return {
    id: 'e-old',
    walletId: 'w-1',
    type: 'expense',
    amount: 100_000,
    categoryId: 'c-food',
    assetId: null,
    quantity: null,
    transferId: null,
    counterpartWalletId: null,
    date: '2026-12-10',
    time: '09:00',
    note: 'Old lunch',
    tagIds: [],
    excludeFromReports: false,
    createdAt: '2026-12-10T02:00:00.000Z',
    syncVersion: 1,
    ...overrides,
  };
}

function readyCopyRoutes() {
  let initial = true;
  return {
    'GET /api/me': makeMe(USER_A),
    'GET /api/me/personal/sync': () => {
      const status = initial ? 'reset' : 'current';
      initial = false;
      return Response.json({
        status,
        epoch: 'ep-1',
        version: 1,
        entries: [],
        removedIds: [],
        cursor: null,
        ledger: status === 'reset' ? { version: 1, rows: [] } : null,
      } satisfies SyncResponse);
    },
  };
}

function makeSummary(overrides: Partial<PersonalSummary> = {}): PersonalSummary {
  return {
    totalVnd: 1_000_000,
    cashVnd: 900_000,
    approximate: false,
    perCurrency: [{ currency: 'VND', balance: 1_000_000 }],
    unratedWalletIds: [],
    month: '2026-12',
    spent: [{ currency: 'VND', amount: 100_000 }],
    income: [{ currency: 'VND', amount: 500_000 }],
    ...overrides,
  };
}

beforeEach(async () => {
  await sessionStore.setToken(null);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStore.reset();
  await forgetTxCopy(USER_A);
  await forgetTxCopy(USER_B);
  await forgetGroupCopy(USER_A);
  await forgetGroupCopy(USER_B);
});

describe('fast plain personal entry save', () => {
  it('resolves plain expense while refresh is pending, updates wallets, summary, lists, and month totals, then avoids duplicate sync & double invalidation', async () => {
    const walletsRefresh = deferred<Response>();
    const syncRefresh = deferred<Response>();
    let walletsCalls = 0;
    let syncCalls = 0;

    const oldEntry = makeEntryView({
      id: 'e-old',
      amount: 100_000,
      date: '2026-12-10',
      note: 'Old lunch',
      tags: [],
      createdAt: '2026-12-10T02:00:00.000Z',
    });
    const created = makeEntryView();
    const createdSyncRow = makeSyncEntry({
      id: created.id,
      amount: created.amount,
      categoryId: created.categoryId,
      date: created.date,
      time: created.time,
      note: created.note,
      tagIds: ['t-work'],
      createdAt: created.createdAt,
      syncVersion: 2,
    });

    mockFetch({
      'GET /api/me': makeMe(USER_A),
      'GET /api/me/personal/wallets': () => {
        walletsCalls += 1;
        if (walletsCalls === 1) return Response.json({ wallets: [makeWallet()] } satisfies WalletDetailsResponse);
        return walletsRefresh.promise;
      },
      'GET /api/me/personal/categories': {
        categories: [foodCat, coffeeCat, salaryCat],
        recentIds: ['c-food'],
      } satisfies CategoriesResponse,
      'GET /api/me/personal/tags': { tags: [workTag] },
      'GET /api/me/personal/group-settings': {
        settings: { defaultGroupCategoryId: null, countLoans: false },
      },
      'GET /api/me/personal/group-rows': { status: 'rows', key: 'g-1', rows: [] },
      'GET /api/me/personal/sync': () => {
        syncCalls += 1;
        if (syncCalls === 1) {
          return Response.json({
            depositMarks: true,
            status: 'reset',
            epoch: 'ep-1',
            version: 1,
            entries: [makeSyncEntry()],
            removedIds: [],
            cursor: null,
            ledger: { version: 1, rows: [] },
          } satisfies SyncResponse);
        }
        return syncRefresh.promise;
      },
      'POST /api/me/personal/transactions': { entries: [created] } satisfies EntriesResponse,
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);
    qc.setQueryData([...PERSONAL_SUMMARY_KEY, '2026-12'], makeSummary());
    qc.setQueryData<ListResponse>(
      [...PERSONAL_LIST_KEY, { recent: 5, groups: 'show' }],
      { rows: [{ kind: 'entry', entry: oldEntry }], totals: [], groupRows: [] },
    );
    qc.setQueryData<ListResponse>(
      [...PERSONAL_LIST_KEY, { month: '2026-12', categoryId: 'c-food', tagId: 't-work' }],
      { rows: [{ kind: 'entry', entry: oldEntry }], totals: [{ currency: 'VND', spent: 100_000, income: 0 }] },
    );
    qc.setQueryData<ListResponse>(
      [...PERSONAL_LIST_KEY, { month: '2026-12', type: 'income' }],
      { rows: [], totals: [] },
    );

    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
        monthTotals: useCurrentMonthReportTotals(),
        create: useCreateEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.txCopy.status).toBe('ready'));
    await waitFor(() => expect(result.current.monthTotals.ready).toBe(true));
    expect(result.current.monthTotals.spent).toBe(100_000);

    const input: EntryInput = {
      type: 'expense',
      walletId: 'w-1',
      amount: 55_000,
      categoryId: 'c-coffee',
      date: '2026-12-20',
      time: '10:30',
      note: 'Morning coffee',
      tags: ['work'],
    };

    // Must resolve even though walletsRefresh and syncRefresh are still pending.
    let resolved = false;
    await act(async () => {
      await result.current.create.mutateAsync(input);
      resolved = true;
    });
    expect(resolved).toBe(true);

    // Wallets cache patched immediately.
    const patchedWallets = qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY);
    expect(patchedWallets?.wallets[0]?.balance).toBe(945_000);
    expect(patchedWallets?.wallets[0]?.vndValue).toBe(945_000);

    // Summary total, cash, and month spent patched immediately.
    const patchedSummary = qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12']);
    expect(patchedSummary?.totalVnd).toBe(945_000);
    expect(patchedSummary?.cashVnd).toBe(845_000);
    expect(patchedSummary?.spent).toEqual([{ currency: 'VND', amount: 155_000 }]);

    // Recent list has new entry first.
    const patchedRecent = qc.getQueryData<ListResponse>([
      ...PERSONAL_LIST_KEY,
      { recent: 5, groups: 'show' },
    ]);
    expect(patchedRecent?.rows.map((r) => (r.kind === 'entry' ? r.entry.id : r.id))).toEqual([
      'e-new',
      'e-old',
    ]);

    // Matching filtered list (parent category + tagId) gets the entry; non-matching (type: income) does not.
    const patchedMatching = qc.getQueryData<ListResponse>([
      ...PERSONAL_LIST_KEY,
      { month: '2026-12', categoryId: 'c-food', tagId: 't-work' },
    ]);
    expect(patchedMatching?.rows.map((r) => (r.kind === 'entry' ? r.entry.id : r.id))).toEqual([
      'e-new',
      'e-old',
    ]);
    expect(patchedMatching?.totals).toEqual([{ currency: 'VND', spent: 155_000, income: 0 }]);
    const nonMatching = qc.getQueryData<ListResponse>([
      ...PERSONAL_LIST_KEY,
      { month: '2026-12', type: 'income' },
    ]);
    expect(nonMatching?.rows).toHaveLength(0);

    // Local txCopy feeds month totals immediately, without advancing stored IDB version.
    await waitFor(() => expect(result.current.monthTotals.spent).toBe(155_000));
    expect(result.current.txCopy.snapshot?.state.version).toBe(1);

    // Now release refresh and sync; expect no duplicate entry and no second wallets invalidation from sync.
    const walletsCountBeforeSync = walletsCalls;
    walletsRefresh.resolve(
      Response.json({
        wallets: [makeWallet({ balance: 945_000, vndValue: 945_000, entryCount: 2 })],
      } satisfies WalletDetailsResponse),
    );
    syncRefresh.resolve(
      Response.json({
        depositMarks: true,
        status: 'delta',
        epoch: 'ep-1',
        version: 2,
        entries: [createdSyncRow],
        removedIds: [],
        cursor: null,
        ledger: null,
      } satisfies SyncResponse),
    );

    await waitFor(() => expect(result.current.txCopy.snapshot?.state.version).toBe(2));
    expect(result.current.txCopy.snapshot?.entries.filter((e) => e.id === 'e-new')).toHaveLength(1);
    expect(result.current.monthTotals.spent).toBe(155_000);
    // Sync must NOT trigger an additional wallets refetch when the delta only echoes our plain save.
    expect(walletsCalls).toBe(walletsCountBeforeSync);
    unmount();
  });

  it('patches plain income correctly while refresh is pending', async () => {
    const walletsRefresh = deferred<Response>();
    let walletsCalls = 0;

    const createdIncome = makeEntryView({
      id: 'e-inc',
      type: 'income',
      amount: 200_000,
      categoryId: 'c-salary',
      note: 'Bonus',
      tags: [],
    });

    mockFetch({
      'GET /api/me': makeMe(USER_A),
      'GET /api/me/personal/wallets': () => {
        walletsCalls += 1;
        if (walletsCalls === 1) return Response.json({ wallets: [makeWallet()] });
        return walletsRefresh.promise;
      },
      'GET /api/me/personal/categories': { categories: [foodCat, salaryCat], recentIds: [] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/group-rows': { status: 'rows', key: 'g-1', rows: [] },
      'GET /api/me/personal/sync': () =>
        Response.json({
          status: 'reset',
          epoch: 'ep-1',
          version: 1,
          entries: [],
          removedIds: [],
          cursor: null,
          ledger: { version: 1, rows: [] },
        } satisfies SyncResponse),
      'POST /api/me/personal/transactions': { entries: [createdIncome] } satisfies EntriesResponse,
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);
    qc.setQueryData([...PERSONAL_SUMMARY_KEY, '2026-12'], makeSummary());
    qc.setQueryData<ListResponse>(
      [...PERSONAL_LIST_KEY, { recent: 5, groups: 'show' }],
      { rows: [], totals: [], groupRows: [] },
    );

    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
        monthTotals: useCurrentMonthReportTotals(),
        create: useCreateEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.monthTotals.ready).toBe(true));

    await act(async () => {
      await result.current.create.mutateAsync({
        type: 'income',
        walletId: 'w-1',
        amount: 200_000,
        categoryId: 'c-salary',
        date: '2026-12-20',
        note: 'Bonus',
      });
    });

    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(1_200_000);
    const summary = qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12']);
    expect(summary?.totalVnd).toBe(1_200_000);
    expect(summary?.cashVnd).toBe(1_100_000);
    expect(summary?.income).toEqual([{ currency: 'VND', amount: 700_000 }]);
    expect(result.current.monthTotals.income).toBe(200_000);

    walletsRefresh.resolve(Response.json({ wallets: [makeWallet({ balance: 1_200_000, vndValue: 1_200_000 })] }));
    unmount();
  });

  it('respects excluded wallet and entry excludeFromReports', async () => {
    const excludedWallet = makeWallet({ id: 'w-excl', name: 'Secret', balance: 500_000, vndValue: 500_000, excludeFromReports: true, isDefault: false });
    const normalWallet = makeWallet();
    const walletsRefresh = deferred<Response>();
    let walletsCalls = 0;

    const createdOnExcluded = makeEntryView({ id: 'e-excl-w', walletId: 'w-excl', amount: 40_000, tags: [] });
    const createdExcludedEntry = makeEntryView({ id: 'e-excl-flag', walletId: 'w-1', amount: 30_000, excludeFromReports: true, tags: [] });

    let postCount = 0;
    mockFetch({
      'GET /api/me': makeMe(USER_A),
      'GET /api/me/personal/wallets': () => {
        walletsCalls += 1;
        if (walletsCalls === 1) return Response.json({ wallets: [normalWallet, excludedWallet] });
        return walletsRefresh.promise;
      },
      'GET /api/me/personal/categories': { categories: [foodCat, coffeeCat], recentIds: [] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/group-rows': { status: 'rows', key: 'g-1', rows: [] },
      'GET /api/me/personal/sync': () =>
        Response.json({
          status: 'reset',
          epoch: 'ep-1',
          version: 1,
          entries: [],
          removedIds: [],
          cursor: null,
          ledger: { version: 1, rows: [] },
        } satisfies SyncResponse),
      'POST /api/me/personal/transactions': () => {
        postCount += 1;
        return Response.json({ entries: [postCount === 1 ? createdOnExcluded : createdExcludedEntry] });
      },
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);
    qc.setQueryData([...PERSONAL_SUMMARY_KEY, '2026-12'], makeSummary({ totalVnd: 1_000_000, cashVnd: 1_000_000, spent: [] }));

    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
        monthTotals: useCurrentMonthReportTotals(),
        create: useCreateEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.monthTotals.ready).toBe(true));

    // 1. Entry on excluded wallet: wallet balance updates, summary & month totals unchanged.
    await act(async () => {
      await result.current.create.mutateAsync({
        type: 'expense',
        walletId: 'w-excl',
        amount: 40_000,
        categoryId: 'c-coffee',
        date: '2026-12-20',
      });
    });

    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets.find((w) => w.id === 'w-excl')?.balance).toBe(460_000);
    expect(qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12'])?.totalVnd).toBe(1_000_000);
    expect(qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12'])?.spent).toEqual([]);
    expect(result.current.monthTotals.spent).toBe(0);

    // 2. Entry with excludeFromReports on normal wallet: wallet balance & totalVnd update, spent & month totals unchanged.
    await act(async () => {
      await result.current.create.mutateAsync({
        type: 'expense',
        walletId: 'w-1',
        amount: 30_000,
        categoryId: 'c-coffee',
        date: '2026-12-20',
        excludeFromReports: true,
      });
    });

    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets.find((w) => w.id === 'w-1')?.balance).toBe(970_000);
    expect(qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12'])?.totalVnd).toBe(970_000);
    expect(qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12'])?.spent).toEqual([]);
    expect(result.current.monthTotals.spent).toBe(0);

    walletsRefresh.resolve(Response.json({ wallets: [normalWallet, excludedWallet] }));
    unmount();
  });

  it('respects other month: updates wallet balance, totalVnd, recent list and that month, but not current month spent or current month list', async () => {
    const walletsRefresh = deferred<Response>();
    let walletsCalls = 0;

    const lastMonthEntry = makeEntryView({
      id: 'e-nov',
      amount: 80_000,
      date: '2026-11-15',
      note: 'Nov dinner',
      tags: [],
    });

    mockFetch({
      'GET /api/me': makeMe(USER_A),
      'GET /api/me/personal/wallets': () => {
        walletsCalls += 1;
        if (walletsCalls === 1) return Response.json({ wallets: [makeWallet()] });
        return walletsRefresh.promise;
      },
      'GET /api/me/personal/categories': { categories: [foodCat, coffeeCat], recentIds: [] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/group-rows': { status: 'rows', key: 'g-1', rows: [] },
      'GET /api/me/personal/sync': () =>
        Response.json({
          status: 'reset',
          epoch: 'ep-1',
          version: 1,
          entries: [],
          removedIds: [],
          cursor: null,
          ledger: { version: 1, rows: [] },
        } satisfies SyncResponse),
      'POST /api/me/personal/transactions': { entries: [lastMonthEntry] },
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);
    qc.setQueryData([...PERSONAL_SUMMARY_KEY, '2026-12'], makeSummary({ spent: [] }));
    qc.setQueryData<ListResponse>([...PERSONAL_LIST_KEY, { month: '2026-12' }], { rows: [], totals: [] });
    qc.setQueryData<ListResponse>([...PERSONAL_LIST_KEY, { month: '2026-11' }], { rows: [], totals: [] });
    qc.setQueryData<ListResponse>([...PERSONAL_LIST_KEY, { recent: 5, groups: 'show' }], { rows: [], totals: [], groupRows: [] });

    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
        monthTotals: useCurrentMonthReportTotals(),
        create: useCreateEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.monthTotals.ready).toBe(true));

    await act(async () => {
      await result.current.create.mutateAsync({
        type: 'expense',
        walletId: 'w-1',
        amount: 80_000,
        categoryId: 'c-coffee',
        date: '2026-11-15',
        note: 'Nov dinner',
      });
    });

    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(920_000);
    expect(qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12'])?.totalVnd).toBe(920_000);
    expect(qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12'])?.spent).toEqual([]);
    expect(result.current.monthTotals.spent).toBe(0);
    expect(qc.getQueryData<ListResponse>([...PERSONAL_LIST_KEY, { month: '2026-12' }])?.rows).toHaveLength(0);
    expect(qc.getQueryData<ListResponse>([...PERSONAL_LIST_KEY, { month: '2026-11' }])?.rows).toHaveLength(1);
    expect(qc.getQueryData<ListResponse>([...PERSONAL_LIST_KEY, { recent: 5, groups: 'show' }])?.rows).toHaveLength(1);

    walletsRefresh.resolve(Response.json({ wallets: [makeWallet({ balance: 920_000, vndValue: 920_000 })] }));
    unmount();
  });

  it('does not patch anything on failing save', async () => {
    mockFetch({
      'POST /api/me/personal/transactions': () =>
        Response.json({ error: { code: 'VALIDATION', message: 'Bad amount' } }, { status: 422 }),
    });

    const qc = makeQueryClient();
    qc.setQueryData(WALLETS_KEY, { wallets: [makeWallet()] });
    qc.setQueryData([...PERSONAL_SUMMARY_KEY, '2026-12'], makeSummary());

    const { result } = renderHook(() => useCreateEntry(), { wrapper: makeWrapper(qc) });

    await act(async () => {
      await expect(
        result.current.mutateAsync({
          type: 'expense',
          walletId: 'w-1',
          amount: 50_000,
          categoryId: 'c-food',
          date: '2026-12-20',
        }),
      ).rejects.toMatchObject({ status: 422 });
    });

    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(1_000_000);
    expect(qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12'])?.totalVnd).toBe(1_000_000);
  });

  it('failing background refresh does not fail the save or cause unhandled rejections', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rejections: unknown[] = [];
    const onRejection = (event: PromiseRejectionEvent) => rejections.push(event.reason);
    window.addEventListener('unhandledrejection', onRejection);

    let walletsCalls = 0;
    let syncCalls = 0;
    let failRefresh = false;
    const created = makeEntryView({ tags: [] });

    mockFetch({
      'GET /api/me': makeMe(USER_A),
      'GET /api/me/personal/wallets': () => {
        walletsCalls += 1;
        if (!failRefresh) return Response.json({ wallets: [makeWallet()] });
        return Response.json({ error: { code: 'INTERNAL', message: 'Refresh failed' } }, { status: 500 });
      },
      'GET /api/me/personal/summary': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'Summary failed' } }, { status: 500 }),
      'GET /api/me/personal/sync': () => {
        syncCalls += 1;
        if (syncCalls === 1) {
          return Response.json({
            status: 'reset',
            epoch: 'ep-1',
            version: 1,
            entries: [],
            removedIds: [],
            cursor: null,
            ledger: { version: 1, rows: [] },
          } satisfies SyncResponse);
        }
        return Response.json({ error: { code: 'INTERNAL', message: 'Sync down' } }, { status: 500 });
      },
      'POST /api/me/personal/transactions': { entries: [created] },
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);
    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        summary: usePersonalSummary('2026-12'),
        txCopy: useTxCopy(),
        create: useCreateEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.txCopy.status).toBe('ready'));
    await waitFor(() => expect(result.current.wallets.isFetching).toBe(false));
    const walletsBeforeSave = walletsCalls;
    failRefresh = true;

    try {
      await act(async () => {
        const res = await result.current.create.mutateAsync({
          type: 'expense',
          walletId: 'w-1',
          amount: 55_000,
          categoryId: 'c-coffee',
          date: '2026-12-20',
        });
        expect(res.entries[0]?.id).toBe('e-new');
      });

      await waitFor(() => expect(walletsCalls).toBe(walletsBeforeSave + 1));
      await new Promise((r) => setTimeout(r, 30));

      expect(result.current.create.isSuccess).toBe(true);
      expect(result.current.create.error).toBeNull();
      expect(rejections).toEqual([]);
    } finally {
      window.removeEventListener('unhandledrejection', onRejection);
      unmount();
    }
  });

  it('a late old read started before the save does not overwrite the patched cache', async () => {
    const staleWalletsRead = deferred<Response>();
    const postSaveWalletsRead = deferred<Response>();
    let startStaleRead = false;
    let walletsCalls = 0;

    mockFetch({
      ...readyCopyRoutes(),
      'GET /api/me/personal/wallets': () => {
        if (!startStaleRead) return Response.json({ wallets: [makeWallet()] });
        walletsCalls += 1;
        if (walletsCalls === 1) return staleWalletsRead.promise;
        return postSaveWalletsRead.promise;
      },
      'POST /api/me/personal/transactions': { entries: [makeEntryView({ tags: [] })] },
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);
    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
        create: useCreateEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.txCopy.status).toBe('ready'));
    await waitFor(() => expect(result.current.wallets.data?.wallets[0]?.balance).toBe(1_000_000));

    // Start a read BEFORE the save.
    startStaleRead = true;
    act(() => {
      void result.current.wallets.refetch();
    });
    await waitFor(() => expect(walletsCalls).toBe(1));

    // Save completes while the old read is still in flight.
    await act(async () => {
      await result.current.create.mutateAsync({
        type: 'expense',
        walletId: 'w-1',
        amount: 55_000,
        categoryId: 'c-coffee',
        date: '2026-12-20',
      });
    });

    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(945_000);
    await waitFor(() => expect(result.current.wallets.data?.wallets[0]?.balance).toBe(945_000));

    // Now the stale read resolves late with old balance 1_000_000.
    staleWalletsRead.resolve(Response.json({ wallets: [makeWallet({ balance: 1_000_000 })] }));
    await new Promise((r) => setTimeout(r, 20));

    // Must still show 945_000, NOT overwritten by stale 1_000_000!
    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(945_000);
    expect(result.current.wallets.data?.wallets[0]?.balance).toBe(945_000);

    // And when the post-save read finishes, server value wins.
    postSaveWalletsRead.resolve(Response.json({ wallets: [makeWallet({ balance: 945_000 })] }));
    await waitFor(() => expect(walletsCalls).toBe(2));
    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(945_000);
    expect(result.current.wallets.data?.wallets[0]?.balance).toBe(945_000);
    unmount();
  });

  it('copy sync arriving with another device change keeps both entries without duplicating and still refreshes', async () => {
    const syncDelta = deferred<Response>();
    let syncCalls = 0;
    let walletsCalls = 0;
    const created = makeEntryView({ tags: [] });

    mockFetch({
      'GET /api/me': makeMe(USER_A),
      'GET /api/me/personal/wallets': () => {
        walletsCalls += 1;
        return Response.json({ wallets: [makeWallet({ balance: walletsCalls === 1 ? 1_000_000 : 900_000 })] });
      },
      'GET /api/me/personal/sync': () => {
        syncCalls += 1;
        if (syncCalls === 1) {
          return Response.json({
            status: 'reset',
            epoch: 'ep-1',
            version: 1,
            entries: [],
            removedIds: [],
            cursor: null,
            ledger: { version: 1, rows: [] },
          } satisfies SyncResponse);
        }
        return syncDelta.promise;
      },
      'POST /api/me/personal/transactions': { entries: [created] },
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);
    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
        create: useCreateEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.txCopy.status).toBe('ready'));
    await waitFor(() => expect(result.current.wallets.isFetching).toBe(false));
    const walletsBeforeSave = walletsCalls;

    await act(async () => {
      await result.current.create.mutateAsync({
        type: 'expense',
        walletId: 'w-1',
        amount: 55_000,
        categoryId: 'c-coffee',
        date: '2026-12-20',
      });
    });

    await waitFor(() => expect(walletsCalls).toBe(walletsBeforeSave + 1));

    // Sync arrives with BOTH our entry and another device's entry (version 1 -> 3).
    syncDelta.resolve(
      Response.json({
        status: 'delta',
        epoch: 'ep-1',
        version: 3,
        entries: [
          makeSyncEntry({ id: 'e-other-device', amount: 45_000, syncVersion: 2 }),
          makeSyncEntry({ id: 'e-new', amount: 55_000, syncVersion: 3 }),
        ],
        removedIds: [],
        cursor: null,
        ledger: null,
      } satisfies SyncResponse),
    );

    await waitFor(() => expect(result.current.txCopy.snapshot?.state.version).toBe(3));
    const ids = result.current.txCopy.snapshot?.entries.map((e) => e.id).sort();
    expect(ids).toEqual(['e-new', 'e-other-device']);
    // Because another device also changed data, sync triggers a financial refresh!
    await waitFor(() => expect(walletsCalls).toBe(walletsBeforeSave + 2));
    unmount();
  });

  it('waits for the server without patching any figures when IndexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const refresh = deferred<Response>();
    let saving = false;
    mockFetch({
      'GET /api/me': makeMe(USER_A),
      'GET /api/me/personal/wallets': () =>
        saving ? refresh.promise : Response.json({ wallets: [makeWallet()] }),
      'POST /api/me/personal/transactions': { entries: [makeEntryView()] },
    });
    const qc = makeQueryClient();
    const summaryKey = [...PERSONAL_SUMMARY_KEY, '2026-12'];
    const recentKey = [...PERSONAL_LIST_KEY, { recent: 5 }];
    qc.setQueryData(summaryKey, makeSummary());
    qc.setQueryData(recentKey, { rows: [], totals: [] });
    const { result, unmount } = renderHook(
      () => ({ wallets: useWalletDetails(), copy: useTxCopy(), create: useCreateEntry() }),
      { wrapper: makeWrapper(qc) },
    );
    await waitFor(() => expect(result.current.copy.status).toBe('unavailable'));
    await waitFor(() => expect(result.current.wallets.isSuccess).toBe(true));
    saving = true;
    const save = result.current.create.mutateAsync({
      type: 'expense', walletId: 'w-1', amount: 55_000, categoryId: 'c-coffee', date: '2026-12-20',
    });
    try {
      await waitFor(() => expect(result.current.wallets.isFetching).toBe(true));
      expect(result.current.create.isPending).toBe(true);
      expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(1_000_000);
      expect(qc.getQueryData(summaryKey)).toEqual(makeSummary());
      expect(qc.getQueryData<ListResponse>(recentKey)?.rows).toEqual([]);
    } finally {
      refresh.resolve(Response.json({ wallets: [makeWallet({ balance: 945_000 })] }));
      await save;
      unmount();
    }
    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(945_000);
  });

  it.each(['during', 'after'])('Undo %s the create refresh restores all figures before delete refresh', async (when) => {
    const deleteRefresh = deferred<void>();
    const preDeleteWallets = deferred<Response>();
    const preDeleteList = deferred<Response>();
    const preDeleteSync = deferred<Response>();
    let walletsCalls = 0;
    let listCalls = 0;
    let syncCalls = 0;
    let phase: 'init' | 'saving' | 'deleted' = 'init';

    const created = makeEntryView({ tags: [] });

    mockFetch({
      'GET /api/me': makeMe(USER_A),
      'GET /api/me/personal/wallets': () => {
        walletsCalls += 1;
        if (phase === 'init') return Response.json({ wallets: [makeWallet()] });
        if (phase === 'saving') return preDeleteWallets.promise;
        return deleteRefresh.promise.then(() => Response.json({ wallets: [makeWallet()] }));
      },
      'GET /api/me/personal/categories': { categories: [foodCat, coffeeCat], recentIds: [] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/group-rows': { status: 'rows', key: 'g-1', rows: [] },
      'GET /api/me/personal/transactions': () => {
        listCalls += 1;
        if (phase === 'init') return Response.json({ rows: [], totals: [], groupRows: [] });
        if (phase === 'saving') return preDeleteList.promise;
        return deleteRefresh.promise.then(() => Response.json({ rows: [], totals: [], groupRows: [] }));
      },
      'GET /api/me/personal/sync': () => {
        syncCalls += 1;
        if (syncCalls === 1) {
          return Response.json({
            status: 'reset',
            epoch: 'ep-1',
            version: 1,
            entries: [],
            removedIds: [],
            cursor: null,
            ledger: { version: 1, rows: [] },
          } satisfies SyncResponse);
        }
        if (phase === 'saving') return preDeleteSync.promise;
        return deleteRefresh.promise.then(() => Response.json({
          status: 'delta',
          epoch: 'ep-1',
          version: 3,
          entries: [],
          removedIds: ['e-new'],
          cursor: null,
          ledger: null,
        } satisfies SyncResponse));
      },
      'POST /api/me/personal/transactions': { entries: [created] },
      'DELETE /api/me/personal/transactions/e-new': () => {
        phase = 'deleted';
        return Response.json({ entries: [created] });
      },
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);
    qc.setQueryData([...PERSONAL_SUMMARY_KEY, '2026-12'], makeSummary({ spent: [] }));

    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        recent: usePersonalList({ recent: 5 }, { groups: true }),
        txCopy: useTxCopy(),
        monthTotals: useCurrentMonthReportTotals(),
        create: useCreateEntry(),
        del: useDeleteEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.monthTotals.ready).toBe(true));
    await waitFor(() => expect(result.current.wallets.isFetching).toBe(false));
    await waitFor(() => expect(result.current.recent.isFetching).toBe(false));
    const walletsBeforeSave = walletsCalls;
    phase = 'saving';

    await act(async () => {
      await result.current.create.mutateAsync({
        type: 'expense',
        walletId: 'w-1',
        amount: 55_000,
        categoryId: 'c-coffee',
        date: '2026-12-20',
      });
    });

    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(945_000);
    expect(result.current.wallets.data?.wallets[0]?.balance).toBe(945_000);
    expect(result.current.recent.data?.rows).toHaveLength(1);
    expect(result.current.monthTotals.spent).toBe(55_000);
    await waitFor(() => expect(walletsCalls).toBe(walletsBeforeSave + 1));

    function finishCreateRefresh() {
      preDeleteWallets.resolve(Response.json({ wallets: [makeWallet({ balance: 945_000, vndValue: 945_000 })] }));
      preDeleteList.resolve(Response.json({ rows: [{ kind: 'entry', entry: created }], totals: [], groupRows: [] }));
      preDeleteSync.resolve(
        Response.json({
          status: 'delta',
          epoch: 'ep-1',
          version: 2,
          entries: [makeSyncEntry({ id: 'e-new', amount: 55_000, syncVersion: 2 })],
          removedIds: [],
          cursor: null,
          ledger: null,
        } satisfies SyncResponse),
      );
    }
    if (when === 'after') {
      finishCreateRefresh();
      await waitFor(() => expect(result.current.txCopy.snapshot?.state.version).toBe(2));
      await waitFor(() => expect(qc.isFetching()).toBe(0));
    }

    const undo = result.current.del.mutateAsync('e-new');
    try {
      await waitFor(() => expect(walletsCalls).toBe(walletsBeforeSave + 2));
      await waitFor(() => expect(result.current.monthTotals.spent).toBe(0));
      expect(result.current.wallets.data?.wallets[0]?.balance).toBe(1_000_000);
      expect(result.current.recent.data?.rows).toHaveLength(0);
      expect(qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12'])?.totalVnd).toBe(1_000_000);
    } finally {
      if (when === 'during') finishCreateRefresh();
      deleteRefresh.resolve();
      await undo;
    }

    await waitFor(() => {
      expect(result.current.wallets.data?.wallets[0]?.balance).toBe(1_000_000);
      expect(result.current.recent.data?.rows).toHaveLength(0);
      expect(result.current.monthTotals.spent).toBe(0);
    });
    expect(qc.getQueryData<PersonalSummary>([...PERSONAL_SUMMARY_KEY, '2026-12'])?.totalVnd).toBe(1_000_000);
    unmount();
  });

  it('account switch via sign-out clear during background refresh never writes Account A data into Account B', async () => {
    await sessionStore.init({
      kind: 'web',
      apiBase: '',
      storage: {
        get: async () => null,
        set: async () => {},
        remove: async () => {},
      },
    } as unknown as Parameters<typeof sessionStore.init>[0]);
    await sessionStore.setToken('tok-a');
    const walletB = makeWallet({ id: 'w-b', name: 'Wallet B', balance: 5_000_000, vndValue: 5_000_000 });
    const userARefreshWallets = deferred<void>();
    const userASync = deferred<void>();
    let walletsACalls = 0;
    let syncACalls = 0;
    let holdRefresh = false;

    const authOf = (init: RequestInit | undefined) => new Headers(init?.headers).get('Authorization');

    mockFetch({
      'GET /api/me': (init: RequestInit | undefined) =>
        Response.json(authOf(init) === 'Bearer tok-b' ? makeMe(USER_B) : makeMe(USER_A)),
      'GET /api/me/personal/wallets': async (init: RequestInit | undefined) => {
        if (authOf(init) === 'Bearer tok-b') {
          return Response.json({ wallets: [walletB] });
        }
        walletsACalls += 1;
        if (!holdRefresh) return Response.json({ wallets: [makeWallet({ id: 'w-a', name: 'Wallet A', balance: 1_000_000 })] });
        await userARefreshWallets.promise;
        return Response.json({ wallets: [makeWallet({ id: 'w-a', name: 'Wallet A', balance: 945_000 })] });
      },
      'GET /api/me/personal/sync': async (init: RequestInit | undefined) => {
        if (authOf(init) === 'Bearer tok-b') {
          return Response.json({
            status: 'reset',
            epoch: 'ep-b',
            version: 1,
            entries: [],
            removedIds: [],
            cursor: null,
            ledger: { version: 1, rows: [] },
          } satisfies SyncResponse);
        }
        syncACalls += 1;
        if (syncACalls === 1) {
          return Response.json({
            status: 'reset',
            epoch: 'ep-a',
            version: 1,
            entries: [],
            removedIds: [],
            cursor: null,
            ledger: { version: 1, rows: [] },
          } satisfies SyncResponse);
        }
        await userASync.promise;
        return Response.json({
          status: 'delta',
          epoch: 'ep-a',
          version: 2,
          entries: [makeSyncEntry({ id: 'e-a', walletId: 'w-a', syncVersion: 2 })],
          removedIds: [],
          cursor: null,
          ledger: null,
        } satisfies SyncResponse);
      },
      'POST /api/me/personal/transactions': { entries: [makeEntryView({ id: 'e-a', walletId: 'w-a', tags: [] })] },
    });

    const qc = makeQueryClient();
    qc.setQueryData(['me'], makeMe(USER_A));
    const wrapper = makeWrapper(qc);

    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
        create: useCreateEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.txCopy.status).toBe('ready'));
    await waitFor(() => expect(result.current.wallets.isFetching).toBe(false));
    const walletsBeforeSave = walletsACalls;
    holdRefresh = true;

    await act(async () => {
      await result.current.create.mutateAsync({
        type: 'expense',
        walletId: 'w-a',
        amount: 55_000,
        categoryId: 'c-coffee',
        date: '2026-12-20',
      });
    });

    await waitFor(() => expect(walletsACalls).toBe(walletsBeforeSave + 1));

    // Real sign-out path: drop token, forget Account A's txCopy, clear the QueryClient, then Account B signs in and mounts.
    await act(async () => {
      await sessionStore.setToken(null);
      await forgetTxCopy(USER_A);
      qc.clear();
    });
    unmount();

    await sessionStore.setToken('tok-b');
    qc.setQueryData(['me'], makeMe(USER_B));
    const accountB = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets).toEqual([walletB]));
    await waitFor(() => expect(accountB.result.current.txCopy.status).toBe('ready'));

    // Now Account A's in-flight refresh responses arrive.
    userARefreshWallets.resolve();
    userASync.resolve();

    await new Promise((r) => setTimeout(r, 30));

    // Account B's wallets cache and txCopy must NOT contain Account A's data!
    expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets).toEqual([walletB]);
    expect(accountB.result.current.txCopy.snapshot?.entries).toEqual([]);
    expect(accountB.result.current.wallets.error).toBeNull();
    accountB.unmount();
  });

  it('a refresh started by the save survives leaving the form and is used by the next screen without a second request', async () => {
    const saveRefreshWallets = deferred<void>();
    let walletsCalls = 0;
    let holdRefresh = false;

    mockFetch({
      ...readyCopyRoutes(),
      'GET /api/me/personal/wallets': async () => {
        walletsCalls += 1;
        if (!holdRefresh) {
          return Response.json({ wallets: [makeWallet({ balance: 1_000_000, vndValue: 1_000_000 })] });
        }
        await saveRefreshWallets.promise;
        // Return a slightly different authoritative server balance (e.g. concurrent change) to prove the next screen receives it.
        return Response.json({ wallets: [makeWallet({ balance: 940_000, vndValue: 940_000, entryCount: 2 })] });
      },
      'POST /api/me/personal/transactions': { entries: [makeEntryView({ tags: [] })] },
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);

    // 1. Form screen mounts, loads wallets, and saves a plain expense.
    const form = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
        create: useCreateEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(form.result.current.txCopy.status).toBe('ready'));
    await waitFor(() => expect(form.result.current.wallets.data?.wallets[0]?.balance).toBe(1_000_000));
    const beforeSave = walletsCalls;
    holdRefresh = true;

    await act(async () => {
      await form.result.current.create.mutateAsync({
        type: 'expense',
        walletId: 'w-1',
        amount: 55_000,
        categoryId: 'c-coffee',
        date: '2026-12-20',
      });
    });

    await waitFor(() => expect(walletsCalls).toBe(beforeSave + 1));

    // Leave the form while the save's wallet refresh is still in flight.
    form.unmount();

    // The next screen sees the patched balance and reuses the in-flight request.
    const nextScreen = renderHook(() => useWalletDetails(), { wrapper });
    expect(nextScreen.result.current.data?.wallets[0]?.balance).toBe(945_000);
    await new Promise((r) => setTimeout(r, 20));
    expect(walletsCalls).toBe(beforeSave + 1);

    // Completing that request updates the next screen without another fetch.
    saveRefreshWallets.resolve();
    await waitFor(() => expect(nextScreen.result.current.data?.wallets[0]?.balance).toBe(940_000));
    expect(walletsCalls).toBe(beforeSave + 1);
    nextScreen.unmount();
  });

  it('editing a refreshed entry clears its Undo record so delete cannot reverse the original amount', async () => {
    const postDeleteWallets = deferred<void>();
    let phase: 'initial' | 'created' | 'edited' | 'deleted' = 'initial';

    const createdEntry = makeEntryView({ id: 'e-edit-del', amount: 55_000, tags: [] });
    const editedEntry = makeEntryView({ id: 'e-edit-del', amount: 120_000, tags: [] });

    mockFetch({
      ...readyCopyRoutes(),
      'GET /api/me/personal/wallets': async () => {
        if (phase === 'initial') {
          return Response.json({ wallets: [makeWallet({ balance: 1_000_000, vndValue: 1_000_000 })] });
        }
        if (phase === 'created') {
          return Response.json({ wallets: [makeWallet({ balance: 945_000, vndValue: 945_000, entryCount: 2 })] });
        }
        if (phase === 'edited') {
          return Response.json({ wallets: [makeWallet({ balance: 880_000, vndValue: 880_000, entryCount: 2 })] });
        }
        await postDeleteWallets.promise;
        return Response.json({ wallets: [makeWallet({ balance: 1_000_000, vndValue: 1_000_000, entryCount: 1 })] });
      },
      'POST /api/me/personal/transactions': () => {
        phase = 'created';
        return Response.json({ entries: [createdEntry] });
      },
      'PATCH /api/me/personal/transactions/e-edit-del': () => {
        phase = 'edited';
        return Response.json({ entries: [editedEntry] });
      },
      'DELETE /api/me/personal/transactions/e-edit-del': () => {
        phase = 'deleted';
        return Response.json({ entries: [editedEntry] });
      },
    });

    const qc = makeQueryClient();
    const wrapper = makeWrapper(qc);
    qc.setQueryData([...PERSONAL_SUMMARY_KEY, '2026-12'], makeSummary({ totalVnd: 1_000_000, cashVnd: 1_000_000, spent: [] }));

    const { result, unmount } = renderHook(
      () => ({
        wallets: useWalletDetails(),
        txCopy: useTxCopy(),
        create: useCreateEntry(),
        update: useUpdateEntry(),
        del: useDeleteEntry(),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.txCopy.status).toBe('ready'));
    await waitFor(() => expect(result.current.wallets.data?.wallets[0]?.balance).toBe(1_000_000));

    // 1. Save 55,000 expense and let background refresh settle.
    await act(async () => {
      await result.current.create.mutateAsync({
        type: 'expense',
        walletId: 'w-1',
        amount: 55_000,
        categoryId: 'c-coffee',
        date: '2026-12-20',
      });
    });
    await waitFor(() => expect(result.current.wallets.isFetching).toBe(false));
    expect(result.current.wallets.data?.wallets[0]?.balance).toBe(945_000);

    // 2. Edit the amount from 55,000 to 120,000 -> balance becomes 880,000.
    await act(async () => {
      await result.current.update.mutateAsync({
        id: 'e-edit-del',
        input: {
          type: 'expense',
          walletId: 'w-1',
          amount: 120_000,
          categoryId: 'c-coffee',
          date: '2026-12-20',
        },
      });
    });
    await waitFor(() => expect(result.current.wallets.data?.wallets[0]?.balance).toBe(880_000));

    // 3. Observe every wallet balance written to the cache during delete: must NEVER flash 935,000 (880,000 + old 55,000).
    const observedBalances: number[] = [];
    const unsub = qc.getQueryCache().subscribe((event) => {
      if (event.query.queryKey[2] === 'wallets') {
        const bal = (event.query.state.data as WalletDetailsResponse | undefined)?.wallets[0]?.balance;
        if (bal !== undefined) observedBalances.push(bal);
      }
    });

    try {
      const delPromise = result.current.del.mutateAsync('e-edit-del');

      // While DELETE's refresh is pending, balance must remain 880,000 (not 935,000).
      await new Promise((r) => setTimeout(r, 20));
      expect(qc.getQueryData<WalletDetailsResponse>(WALLETS_KEY)?.wallets[0]?.balance).toBe(880_000);

      await act(async () => {
        postDeleteWallets.resolve();
        await delPromise;
      });

      await waitFor(() => expect(result.current.wallets.data?.wallets[0]?.balance).toBe(1_000_000));
      expect(observedBalances).not.toContain(935_000);
      expect(observedBalances.every((b) => b === 880_000 || b === 1_000_000)).toBe(true);
    } finally {
      unsub();
      unmount();
    }
  });

  describe('kinds in B keep waiting for refresh as before', () => {
    it.each([
      {
        label: 'transfer',
        wallet: makeWallet(),
        input: {
          type: 'transfer',
          fromWalletId: 'w-1',
          toWalletId: 'w-2',
          amountSent: 100_000,
          date: '2026-12-20',
        } satisfies EntryInput,
        response: {
          entries: [
            makeEntryView({ id: 't-out', type: 'transfer_out', amount: 100_000, transferId: 'tr-1', counterpartWalletId: 'w-2' }),
            makeEntryView({ id: 't-in', walletId: 'w-2', type: 'transfer_in', amount: 100_000, transferId: 'tr-1', counterpartWalletId: 'w-1' }),
          ],
        } satisfies EntriesResponse,
      },
      {
        label: 'trade (buy)',
        wallet: makeWallet({ id: 'w-inv', kind: 'investment' }),
        input: {
          type: 'buy',
          walletId: 'w-inv',
          assetId: 'a-gold',
          quantity: 1,
          amount: 100_000,
          date: '2026-12-20',
        } satisfies EntryInput,
        response: {
          entries: [makeEntryView({ id: 'e-buy', walletId: 'w-inv', type: 'buy', assetId: 'a-gold', quantity: 1, amount: 100_000 })],
        } satisfies EntriesResponse,
      },
      {
        label: 'foreign currency fx on VND wallet',
        wallet: makeWallet(),
        input: {
          type: 'expense',
          walletId: 'w-1',
          amount: 250_000,
          categoryId: 'c-food',
          date: '2026-12-20',
          fx: { currency: 'USD', amount: 1000, rate: 25_000, rateMode: 'rate', rateSource: 'manual' },
        } satisfies EntryInput,
        response: {
          entries: [
            makeEntryView({
              id: 'e-fx',
              amount: 250_000,
              fx: { currency: 'USD', amount: 1000, rate: 25_000, rateMode: 'rate', rateSource: 'manual' },
            }),
          ],
        } satisfies EntriesResponse,
      },
      {
        label: 'foreign currency wallet',
        wallet: makeWallet({ id: 'w-usd', currency: 'USD' }),
        input: {
          type: 'expense',
          walletId: 'w-usd',
          amount: 1000,
          categoryId: 'c-food',
          date: '2026-12-20',
        } satisfies EntryInput,
        response: {
          entries: [makeEntryView({ id: 'e-usd', walletId: 'w-usd', currency: 'USD', amount: 1000 })],
        } satisfies EntriesResponse,
      },
      {
        label: 'asset (investment) wallet',
        wallet: makeWallet({ id: 'w-inv', kind: 'investment' }),
        input: {
          type: 'expense',
          walletId: 'w-inv',
          amount: 50_000,
          categoryId: 'c-food',
          date: '2026-12-20',
        } satisfies EntryInput,
        response: {
          entries: [makeEntryView({ id: 'e-inv-fee', walletId: 'w-inv', amount: 50_000 })],
        } satisfies EntriesResponse,
      },
    ])('$label waits for wallets refresh before resolving', async ({ wallet, input, response }) => {
      const walletsRefresh = deferred<Response>();
      let walletsCalls = 0;

      mockFetch({
        'GET /api/me/personal/wallets': () => {
          walletsCalls += 1;
          if (walletsCalls === 1) return Response.json({ wallets: [wallet] });
          return walletsRefresh.promise;
        },
        'POST /api/me/personal/transactions': response,
      });

      const qc = makeQueryClient();
      const wrapper = makeWrapper(qc);
      const { result, unmount } = renderHook(
        () => ({
          wallets: useWalletDetails(),
          create: useCreateEntry(),
        }),
        { wrapper },
      );

      await waitFor(() => expect(result.current.wallets.isSuccess).toBe(true));

      let settled = false;
      const promise = act(async () => {
        await result.current.create.mutateAsync(input);
        settled = true;
      });

      await waitFor(() => expect(walletsCalls).toBe(2));
      await new Promise((r) => setTimeout(r, 20));
      expect(settled).toBe(false);

      walletsRefresh.resolve(Response.json({ wallets: [wallet] }));
      await promise;
      expect(settled).toBe(true);
      unmount();
    });

    it('edit and delete still wait for refresh before resolving', async () => {
      const walletsRefresh1 = deferred<Response>();
      const walletsRefresh2 = deferred<Response>();
      let walletsCalls = 0;

      mockFetch({
        'GET /api/me/personal/wallets': () => {
          walletsCalls += 1;
          if (walletsCalls === 1) return Response.json({ wallets: [makeWallet()] });
          if (walletsCalls === 2) return walletsRefresh1.promise;
          return walletsRefresh2.promise;
        },
        'PATCH /api/me/personal/transactions/e-1': { entries: [makeEntryView({ id: 'e-1' })] },
        'DELETE /api/me/personal/transactions/e-1': { entries: [makeEntryView({ id: 'e-1' })] },
      });

      const qc = makeQueryClient();
      const wrapper = makeWrapper(qc);
      const { result, unmount } = renderHook(
        () => ({
          wallets: useWalletDetails(),
          update: useUpdateEntry(),
          del: useDeleteEntry(),
        }),
        { wrapper },
      );

      await waitFor(() => expect(result.current.wallets.isSuccess).toBe(true));

      let editSettled = false;
      const editPromise = act(async () => {
        await result.current.update.mutateAsync({
          id: 'e-1',
          input: { type: 'expense', walletId: 'w-1', amount: 55_000, categoryId: 'c-food', date: '2026-12-20' },
        });
        editSettled = true;
      });
      await waitFor(() => expect(walletsCalls).toBe(2));
      await new Promise((r) => setTimeout(r, 20));
      expect(editSettled).toBe(false);
      walletsRefresh1.resolve(Response.json({ wallets: [makeWallet()] }));
      await editPromise;
      expect(editSettled).toBe(true);

      let delSettled = false;
      const delPromise = act(async () => {
        await result.current.del.mutateAsync('e-1');
        delSettled = true;
      });
      await waitFor(() => expect(walletsCalls).toBe(3));
      await new Promise((r) => setTimeout(r, 20));
      expect(delSettled).toBe(false);
      walletsRefresh2.resolve(Response.json({ wallets: [makeWallet()] }));
      await delPromise;
      expect(delSettled).toBe(true);
      unmount();
    });
  });
});
