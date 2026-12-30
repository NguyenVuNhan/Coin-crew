import type { QueryClient } from '@tanstack/react-query';
import {
  compareListRows,
  compareRecentRows,
  matchesNote,
  resolveListPeriod,
  type CategoriesResponse,
  type CurrencyCode,
  type EntriesResponse,
  type EntryInput,
  type EntryView,
  type GroupListQuery,
  type ListQuery,
  type ListResponse,
  type ListRow,
  type PersonalSummary,
  type SyncEntryRow,
  type TagView,
  type WalletDetailsResponse,
  type WalletDetailView,
} from '@cc/core';
import { todayLocal } from '@cc/web-util/localDate';
import { sessionStore } from '@cc/web-platform/session';
import { apiFetch, ApiClientError } from './client';
import { currentFinancialOwner } from './financialCommands';
import {
  PERSONAL_CATEGORIES_KEY,
  PERSONAL_LIST_KEY,
  PERSONAL_REPORT_KEY,
  PERSONAL_SUMMARY_KEY,
  PERSONAL_TAGS_KEY,
} from './financialKeys';
import { WALLETS_KEY } from './personal';
import { patchTxCopyEntry, removePatchedTxCopyEntry } from './txCopy/hooks';

/**
 * Patches already-loaded React Query caches and the in-memory `txCopy` overlay with a
 * server-confirmed plain personal expense or income so the form can close right after POST
 * without showing stale balances, totals, or recent rows while the background refresh runs.
 * Only deterministic VND single-entry updates are patched; everything else stays on the
 * server refresh path.
 */

interface PatchedEntryRecord {
  entry: EntryView;
  wallet: WalletDetailView | undefined;
}

const MAX_RECENT_PATCH_RECORDS = 20;
const recentlyPatchedByClient = new WeakMap<QueryClient, Map<string, PatchedEntryRecord>>();

function recordPatchedEntry(
  queryClient: QueryClient,
  entry: EntryView,
  wallet: WalletDetailView | undefined,
): void {
  let records = recentlyPatchedByClient.get(queryClient);
  if (!records) {
    records = new Map();
    recentlyPatchedByClient.set(queryClient, records);
  }
  records.delete(entry.id);
  records.set(entry.id, { entry, wallet });
  while (records.size > MAX_RECENT_PATCH_RECORDS) {
    const oldestKey = records.keys().next().value;
    if (oldestKey !== undefined) records.delete(oldestKey);
    else break;
  }
}

export function ownerSwitched(
  queryClient: QueryClient,
  ownerAtStart: string | undefined,
  tokenAtStart: string | null,
): boolean {
  if (tokenAtStart !== sessionStore.token()) return true;
  if (ownerAtStart !== undefined && currentFinancialOwner(queryClient) !== ownerAtStart) {
    return true;
  }
  return false;
}

/**
 * Fetches a personal endpoint and drops the result cleanly if the signed-in account switched
 * while the request was in flight, preventing cross-account cache leaks.
 */
export async function fetchForCurrentOwner<T>(
  queryClient: QueryClient,
  queryKey: readonly unknown[],
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  const ownerAtStart = currentFinancialOwner(queryClient);
  const tokenAtStart = sessionStore.token();
  const data = await apiFetch<T>(path, { signal });
  if (ownerSwitched(queryClient, ownerAtStart, tokenAtStart)) {
    // Cancel reverts to the active account's current cache state without putting it in error state.
    void queryClient.cancelQueries({ queryKey, exact: true });
    throw new ApiClientError('UNAUTHENTICATED', 401, 'The signed-in account changed.');
  }
  return data;
}

/**
 * Returns the single confirmed entry when this create is a plain personal VND expense or income
 * (no transfer, trade, loan allocation, FX, foreign-currency wallet, or investment/asset wallet).
 */
export function getPlainCreatedEntry(
  queryClient: QueryClient,
  input: EntryInput,
  response: EntriesResponse,
): { entry: EntryView; wallet: WalletDetailView | undefined } | null {
  if (input.type !== 'expense' && input.type !== 'income') return null;
  if (input.fx || input.loanAllocation) return null;
  if (response.entries.length !== 1) return null;

  const entry = response.entries[0]!;
  if (entry.type !== 'expense' && entry.type !== 'income') return null;
  if (entry.currency !== 'VND') return null;
  if (
    entry.fx ||
    entry.loanAllocation ||
    entry.assetId ||
    entry.quantity != null ||
    entry.transferId ||
    entry.counterpartWalletId ||
    entry.linkedEntry ||
    entry.cashWalletId ||
    entry.reportAmount !== undefined
  ) {
    return null;
  }

  const walletsData = queryClient.getQueryData<WalletDetailsResponse>(WALLETS_KEY);
  const wallet = walletsData?.wallets.find((w) => w.id === entry.walletId);
  if (walletsData && walletsData.wallets.length > 0 && !wallet) {
    // Unknown wallet when wallets are loaded: could be investment or foreign currency, so wait for server.
    return null;
  }
  if (wallet) {
    if (wallet.currency !== 'VND') return null;
    if (wallet.kind === 'investment') return null;
  }

  return { entry, wallet };
}

/**
 * Cancels in-flight reads that started before a save or undo so a late pre-mutation response
 * cannot overwrite the patched value (or deduplicate against a post-mutation refresh).
 */
export async function cancelEntryReadQueries(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.cancelQueries({ queryKey: WALLETS_KEY }),
    queryClient.cancelQueries({ queryKey: PERSONAL_SUMMARY_KEY }),
    queryClient.cancelQueries({ queryKey: PERSONAL_LIST_KEY }),
    queryClient.cancelQueries({ queryKey: PERSONAL_REPORT_KEY }),
  ]);
}

function adjustCurrencyAmountList(
  list: { currency: CurrencyCode; amount: number }[],
  currency: CurrencyCode,
  delta: number,
): { currency: CurrencyCode; amount: number }[] {
  const idx = list.findIndex((item) => item.currency === currency);
  if (idx === -1) {
    if (delta <= 0) return list;
    return [{ currency, amount: delta }, ...list];
  }
  const nextAmount = list[idx]!.amount + delta;
  if (nextAmount <= 0) {
    return list.filter((_, i) => i !== idx);
  }
  return list.map((item, i) => (i === idx ? { ...item, amount: nextAmount } : item));
}

function adjustPerCurrencyBalance(
  list: { currency: CurrencyCode; balance: number }[],
  currency: CurrencyCode,
  delta: number,
): { currency: CurrencyCode; balance: number }[] {
  const idx = list.findIndex((item) => item.currency === currency);
  if (idx === -1) {
    return [{ currency, balance: delta }, ...list];
  }
  return list.map((item, i) => (i === idx ? { ...item, balance: item.balance + delta } : item));
}

function adjustListTotals(
  totals: ListResponse['totals'],
  currency: CurrencyCode,
  entryType: 'expense' | 'income',
  delta: number,
): ListResponse['totals'] {
  const idx = totals.findIndex((t) => t.currency === currency);
  if (idx === -1) {
    if (delta <= 0) return totals;
    return [
      {
        currency,
        spent: entryType === 'expense' ? delta : 0,
        income: entryType === 'income' ? delta : 0,
      },
      ...totals,
    ];
  }
  const prev = totals[idx]!;
  const spent = Math.max(0, prev.spent + (entryType === 'expense' ? delta : 0));
  const income = Math.max(0, prev.income + (entryType === 'income' ? delta : 0));
  if (spent === 0 && income === 0) {
    return totals.filter((_, i) => i !== idx);
  }
  return totals.map((item, i) => (i === idx ? { ...item, spent, income } : item));
}

function matchesCachedListQuery(
  entry: EntryView,
  query: GroupListQuery,
  categoryParentById: Map<string, string | null> | null,
  tagNameById: Map<string, string> | null,
): boolean {
  if (query.tripId || query.rule || query.assetId) return false;
  if (query.type !== undefined) {
    if (query.type === 'expense' && entry.type !== 'expense') return false;
    if (query.type === 'income' && entry.type !== 'income') return false;
    if (query.type !== 'expense' && query.type !== 'income') return false;
  }
  if (query.walletId && entry.walletId !== query.walletId) return false;

  if (query.categoryId) {
    if (!entry.categoryId) return false;
    if (entry.categoryId !== query.categoryId) {
      // Cannot verify parent/child category match unless categories are loaded.
      if (!categoryParentById) return false;
      if (categoryParentById.get(entry.categoryId) !== query.categoryId) return false;
    }
  }

  if (query.tagId) {
    if (entry.tags.length === 0) return false;
    // Cannot map tagId -> tag name unless tags are loaded.
    if (!tagNameById) return false;
    const tagName = tagNameById.get(query.tagId);
    if (!tagName || !entry.tags.includes(tagName)) return false;
  }

  if (query.q && query.q.trim().length > 0 && !matchesNote(entry.note, query.q)) {
    return false;
  }

  if (query.recent === undefined) {
    const period = resolveListPeriod(query as ListQuery, todayLocal());
    if (entry.date < period.from || entry.date > period.to) return false;
  }

  return true;
}

function applyWalletDelta(
  queryClient: QueryClient,
  walletId: string,
  signedDelta: number,
  countDelta: number,
): void {
  queryClient.setQueryData<WalletDetailsResponse>(WALLETS_KEY, (prev) => {
    if (!prev || !Array.isArray(prev.wallets)) return prev;
    let changed = false;
    const wallets = prev.wallets.map((w) => {
      if (w.id !== walletId) return w;
      changed = true;
      const nextBalance = w.balance + signedDelta;
      const nextVndValue = typeof w.vndValue === 'number' ? w.vndValue + signedDelta : w.vndValue;
      const nextEntryCount =
        typeof w.entryCount === 'number' ? Math.max(0, w.entryCount + countDelta) : w.entryCount;
      const nextSavingGoal = w.savingGoal
        ? {
            ...w.savingGoal,
            saved: w.savingGoal.saved + signedDelta,
            reached:
              w.savingGoal.targetDate !== null &&
              (w.savingGoal.reached || w.savingGoal.saved + signedDelta >= w.savingGoal.targetAmount),
          }
        : w.savingGoal;
      return {
        ...w,
        balance: nextBalance,
        vndValue: nextVndValue,
        entryCount: nextEntryCount,
        ...(w.savingGoal !== undefined ? { savingGoal: nextSavingGoal } : {}),
      };
    });
    return changed ? { ...prev, wallets } : prev;
  });
}

function applySummaryDelta(
  queryClient: QueryClient,
  entry: EntryView,
  wallet: WalletDetailView | undefined,
  direction: 1 | -1,
): void {
  if (!wallet || wallet.archived || wallet.excludeFromReports) return;
  const signedDelta = (entry.type === 'income' ? entry.amount : -entry.amount) * direction;
  const amountDelta = entry.amount * direction;
  const entryMonth = entry.date.slice(0, 7);

  for (const [queryKey, summary] of queryClient.getQueriesData<PersonalSummary>({
    queryKey: PERSONAL_SUMMARY_KEY,
  })) {
    if (!summary) continue;
    const matchesMonth = summary.month === entryMonth && !entry.excludeFromReports;
    const nextSummary: PersonalSummary = {
      ...summary,
      totalVnd: summary.totalVnd + signedDelta,
      ...(summary.cashVnd !== undefined ? { cashVnd: summary.cashVnd + signedDelta } : {}),
      perCurrency: adjustPerCurrencyBalance(summary.perCurrency, 'VND', signedDelta),
      spent:
        matchesMonth && entry.type === 'expense'
          ? adjustCurrencyAmountList(summary.spent, 'VND', amountDelta)
          : summary.spent,
      income:
        matchesMonth && entry.type === 'income'
          ? adjustCurrencyAmountList(summary.income, 'VND', amountDelta)
          : summary.income,
    };
    queryClient.setQueryData(queryKey, nextSummary);
  }
}

function toSyncEntryRow(entry: EntryView, tagIdByName: Map<string, string> | null): SyncEntryRow {
  const tagIds: string[] = [];
  if (tagIdByName) {
    for (const name of entry.tags) {
      const id = tagIdByName.get(name);
      if (id !== undefined) tagIds.push(id);
    }
  }
  return {
    id: entry.id,
    walletId: entry.walletId,
    type: entry.type,
    amount: entry.amount,
    categoryId: entry.categoryId,
    assetId: entry.assetId ?? null,
    quantity: entry.quantity ?? null,
    transferId: entry.transferId,
    counterpartWalletId: entry.counterpartWalletId,
    date: entry.date,
    time: entry.time,
    note: entry.note,
    tagIds,
    excludeFromReports: entry.excludeFromReports,
    createdAt: entry.createdAt,
    syncVersion: 0,
    source: entry.source,
    ...(entry.ruleId ? { ruleId: entry.ruleId } : {}),
  };
}

/**
 * Patches wallets, summaries, matching lists, and the in-memory `txCopy` overlay for a
 * confirmed plain personal VND expense or income.
 */
export function patchCreatedEntryCaches(
  queryClient: QueryClient,
  entry: EntryView,
  wallet: WalletDetailView | undefined,
  owner: string | undefined,
): void {
  if (entry.type !== 'expense' && entry.type !== 'income') return;

  const signedDelta = entry.type === 'income' ? entry.amount : -entry.amount;

  // 1. Wallet balance in wallets cache (only if wallet is already loaded).
  if (wallet) {
    applyWalletDelta(queryClient, entry.walletId, signedDelta, 1);
  }

  // 2. Loaded summary caches (respecting archived/excluded wallets, excludeFromReports, and month).
  applySummaryDelta(queryClient, entry, wallet, 1);

  // 3. Loaded recent and matching period lists.
  const categoriesData = queryClient.getQueryData<CategoriesResponse>(PERSONAL_CATEGORIES_KEY);
  const tagsData = queryClient.getQueryData<{ tags: TagView[] }>(PERSONAL_TAGS_KEY);
  const categoryParentById = categoriesData
    ? new Map(categoriesData.categories.map((c) => [c.id, c.parentId ?? null]))
    : null;
  const tagNameById = tagsData ? new Map(tagsData.tags.map((t) => [t.id, t.name])) : null;
  const tagIdByName = tagsData ? new Map(tagsData.tags.map((t) => [t.name, t.id])) : null;

  const newRow: ListRow = { kind: 'entry', entry };

  for (const [queryKey, listData] of queryClient.getQueriesData<ListResponse>({
    queryKey: PERSONAL_LIST_KEY,
  })) {
    if (!listData) continue;
    const query = queryKey[3] as GroupListQuery | undefined;
    if (!query || typeof query !== 'object') continue;
    if (listData.rows.some((r) => r.kind === 'entry' && r.entry.id === entry.id)) continue;
    if (!matchesCachedListQuery(entry, query, categoryParentById, tagNameById)) continue;

    if (query.recent !== undefined) {
      const nextRows = [...listData.rows, newRow].sort(compareRecentRows).slice(0, query.recent);
      queryClient.setQueryData<ListResponse>(queryKey, {
        ...listData,
        rows: nextRows,
      });
    } else {
      const nextRows = [...listData.rows, newRow].sort(compareListRows);
      const nextTotals = !entry.excludeFromReports
        ? adjustListTotals(listData.totals, 'VND', entry.type, entry.amount)
        : listData.totals;
      queryClient.setQueryData<ListResponse>(queryKey, {
        ...listData,
        rows: nextRows,
        totals: nextTotals,
      });
    }
  }

  // 4. Local txCopy in-memory overlay (feeds month totals without advancing stored IDB version).
  if (owner) {
    patchTxCopyEntry(owner, toSyncEntryRow(entry, tagIdByName));
  }

  recordPatchedEntry(queryClient, entry, wallet);
}

/**
 * Reverts a recently patched plain entry immediately on delete (e.g. Undo right after saving
 * while the create's background refresh is still running), and marks the entry removed in the
 * `txCopy` overlay so an older in-flight sync cannot resurrect it.
 */
export function revertCreatedEntryCachesIfPatched(
  queryClient: QueryClient,
  deletedIds: string[],
  owner: string | undefined,
): void {
  const records = recentlyPatchedByClient.get(queryClient);

  for (const id of deletedIds) {
    if (owner) {
      removePatchedTxCopyEntry(owner, id);
    }

    const record = records?.get(id);
    if (!record) continue;
    records!.delete(id);

    const { entry, wallet } = record;
    if (entry.type !== 'expense' && entry.type !== 'income') continue;
    const reverseDelta = entry.type === 'income' ? -entry.amount : entry.amount;

    if (wallet) {
      applyWalletDelta(queryClient, entry.walletId, reverseDelta, -1);
    }

    applySummaryDelta(queryClient, entry, wallet, -1);

    for (const [queryKey, listData] of queryClient.getQueriesData<ListResponse>({
      queryKey: PERSONAL_LIST_KEY,
    })) {
      if (!listData) continue;
      if (!listData.rows.some((r) => r.kind === 'entry' && r.entry.id === id)) continue;
      const query = queryKey[3] as GroupListQuery | undefined;
      const nextRows = listData.rows.filter((r) => !(r.kind === 'entry' && r.entry.id === id));
      const nextTotals =
        query?.recent === undefined && !entry.excludeFromReports
          ? adjustListTotals(listData.totals, 'VND', entry.type, -entry.amount)
          : listData.totals;
      queryClient.setQueryData<ListResponse>(queryKey, {
        ...listData,
        rows: nextRows,
        totals: nextTotals,
      });
    }
  }
}
