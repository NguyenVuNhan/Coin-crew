import { inArray, sql, type SQL } from 'drizzle-orm';
import type { Db } from '@cc/api-db/client';
import {
  personalAssets,
  personalCategories,
  personalTags,
  personalTransactionTags,
  personalWallets,
} from '@cc/api-db/schema';
import type {
  BatchSnapshot,
  CurrencyCode,
  EntrySnapshot,
  EntryView,
  PersonalActivityOrigin,
  PersonalEntryType,
} from '@cc/core';

export interface BatchPreviewItem {
  transactionId: string;
  note: string | null;
  amount: number;
  currency: CurrencyCode;
}

export function buildBatchSnapshot(
  items: BatchPreviewItem[],
  label: string | null = null,
): BatchSnapshot {
  const totalsByCurrency = new Map<CurrencyCode, number>();
  for (const item of items) {
    totalsByCurrency.set(item.currency, (totalsByCurrency.get(item.currency) ?? 0) + item.amount);
  }
  const totals = [...totalsByCurrency.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => ({ currency, amount }));
  return {
    count: items.length,
    totals,
    preview: items.slice(0, 20),
    label,
  };
}

export interface ActivityLogOption {
  origin: PersonalActivityOrigin;
  device: string | null;
  action?: 'entry_added' | 'entry_auto_added';
}

export interface SnapshotSource {
  id: string;
  walletId: string;
  type: PersonalEntryType;
  amount: number;
  currency: CurrencyCode;
  categoryId: string | null;
  assetId?: string | null;
  quantity?: number | null;
  transferId: string | null;
  counterpartWalletId: string | null;
  date: string;
  time: string | null;
  note: string | null;
  tags: string[];
}

export function originFromSource(source: string): PersonalActivityOrigin {
  switch (source) {
    case 'manual':
      return 'manual';
    case 'capture':
      return 'inbox';
    case 'recurring':
      return 'recurring';
    case 'allocation':
      return 'allocation';
    case 'import_sheet':
      return 'import';
    default:
      return 'other';
  }
}

interface SnapshotNames {
  wallets: Map<string, string>;
  categories: Map<string, string>;
  assets: Map<string, string>;
  tagsByTx: Map<string, string[]>;
}

interface GroupedEntry {
  primary: SnapshotSource;
  counterpartWalletId: string | null;
}

function groupTransferViews(views: SnapshotSource[]): GroupedEntry[] {
  const byTransfer = new Map<string, { primary: SnapshotSource; other?: SnapshotSource }>();
  const ordered: Array<{ kind: 'single'; view: SnapshotSource } | { kind: 'transfer'; transferId: string }> = [];

  for (const view of views) {
    if (view.transferId) {
      const existing = byTransfer.get(view.transferId);
      if (!existing) {
        byTransfer.set(view.transferId, { primary: view });
        ordered.push({ kind: 'transfer', transferId: view.transferId });
      } else if (view.type === 'transfer_out' && existing.primary.type !== 'transfer_out') {
        existing.other = existing.primary;
        existing.primary = view;
      } else if (!existing.other) {
        existing.other = view;
      }
    } else {
      ordered.push({ kind: 'single', view });
    }
  }

  return ordered.map((item) => {
    if (item.kind === 'single') {
      return { primary: item.view, counterpartWalletId: item.view.counterpartWalletId };
    }
    const pair = byTransfer.get(item.transferId)!;
    return {
      primary: pair.primary,
      counterpartWalletId: pair.primary.counterpartWalletId ?? pair.other?.walletId ?? null,
    };
  });
}

function collectIds(groups: GroupedEntry[]): {
  walletIds: string[];
  categoryIds: string[];
  assetIds: string[];
} {
  const walletSet = new Set<string>();
  const categorySet = new Set<string>();
  const assetSet = new Set<string>();

  for (const { primary, counterpartWalletId } of groups) {
    walletSet.add(primary.walletId);
    if (counterpartWalletId) walletSet.add(counterpartWalletId);
    if (primary.categoryId) categorySet.add(primary.categoryId);
    if (primary.assetId) assetSet.add(primary.assetId);
  }

  return {
    walletIds: [...walletSet],
    categoryIds: [...categorySet],
    assetIds: [...assetSet],
  };
}

async function loadSnapshotNames(
  db: Db,
  userId: string,
  ids: {
    walletIds: string[];
    categoryIds: string[];
    assetIds: string[];
    tagTxIds?: string[];
  },
): Promise<SnapshotNames> {
  const wallets = new Map<string, string>();
  const categories = new Map<string, string>();
  const assets = new Map<string, string>();
  const tagsByTx = new Map<string, string[]>();

  const parts: SQL[] = [];
  if (ids.walletIds.length > 0) {
    parts.push(
      sql`SELECT 'wallet' AS kind, ${personalWallets.id} AS id, ${personalWallets.name} AS name FROM ${personalWallets} WHERE ${personalWallets.userId} = ${userId} AND ${inArray(personalWallets.id, ids.walletIds)}`,
    );
  }
  if (ids.categoryIds.length > 0) {
    parts.push(
      sql`SELECT 'category' AS kind, ${personalCategories.id} AS id, ${personalCategories.name} AS name FROM ${personalCategories} WHERE ${personalCategories.userId} = ${userId} AND ${inArray(personalCategories.id, ids.categoryIds)}`,
    );
  }
  if (ids.assetIds.length > 0) {
    parts.push(
      sql`SELECT 'asset' AS kind, ${personalAssets.id} AS id, ${personalAssets.name} AS name FROM ${personalAssets} WHERE ${personalAssets.userId} = ${userId} AND ${inArray(personalAssets.id, ids.assetIds)}`,
    );
  }
  if (ids.tagTxIds && ids.tagTxIds.length > 0) {
    parts.push(
      sql`SELECT 'tag' AS kind, ${personalTransactionTags.transactionId} AS id, ${personalTags.name} AS name FROM ${personalTransactionTags} INNER JOIN ${personalTags} ON ${personalTags.id} = ${personalTransactionTags.tagId} WHERE ${personalTags.userId} = ${userId} AND ${inArray(personalTransactionTags.transactionId, ids.tagTxIds)}`,
    );
  }

  if (parts.length > 0) {
    const rows = await db.all<{ kind: string; id: string; name: string }>(
      sql.join(parts, sql` UNION ALL `),
    );
    for (const r of rows) {
      if (r.kind === 'wallet') wallets.set(r.id, r.name);
      else if (r.kind === 'category') categories.set(r.id, r.name);
      else if (r.kind === 'asset') assets.set(r.id, r.name);
      else if (r.kind === 'tag') {
        const list = tagsByTx.get(r.id) ?? [];
        list.push(r.name);
        tagsByTx.set(r.id, list);
      }
    }
  }

  return { wallets, categories, assets, tagsByTx };
}

function toSnapshot(
  group: GroupedEntry,
  names: SnapshotNames,
  overrideTags?: string[],
): EntrySnapshot {
  const { primary, counterpartWalletId } = group;
  return {
    type: primary.type,
    amount: primary.amount,
    currency: primary.currency,
    note: primary.note,
    date: primary.date,
    time: primary.time,
    walletName: names.wallets.get(primary.walletId) ?? '',
    counterpartWalletName: counterpartWalletId ? (names.wallets.get(counterpartWalletId) ?? null) : null,
    categoryName: primary.categoryId ? (names.categories.get(primary.categoryId) ?? null) : null,
    tags: overrideTags ? [...overrideTags] : [...primary.tags],
    assetName: primary.assetId ? (names.assets.get(primary.assetId) ?? null) : null,
    quantity: primary.quantity ?? null,
  };
}

/** Pure snapshot builder when wallet, category and asset names are already loaded in memory. */
export function snapshotFromNames(
  views: SnapshotSource[],
  names: {
    wallets: Map<string, string>;
    category?: string | null;
    asset?: string | null;
  },
): Map<string, EntrySnapshot> {
  const result = new Map<string, EntrySnapshot>();
  if (views.length === 0) return result;

  const groups = groupTransferViews(views);
  for (const { primary, counterpartWalletId } of groups) {
    result.set(primary.id, {
      type: primary.type,
      amount: primary.amount,
      currency: primary.currency,
      note: primary.note,
      date: primary.date,
      time: primary.time,
      walletName: names.wallets.get(primary.walletId) ?? '',
      counterpartWalletName: counterpartWalletId ? (names.wallets.get(counterpartWalletId) ?? null) : null,
      categoryName: primary.categoryId ? (names.category ?? null) : null,
      tags: [...primary.tags],
      assetName: primary.assetId ? (names.asset ?? null) : null,
      quantity: primary.quantity ?? null,
    });
  }
  return result;
}

/** One query for wallet, category and asset names (tags come from the entry view). */
export async function snapshotEntries(
  db: Db,
  userId: string,
  views: EntryView[],
): Promise<Map<string, EntrySnapshot>> {
  const result = new Map<string, EntrySnapshot>();
  if (views.length === 0) return result;

  const groups = groupTransferViews(views);
  const names = await loadSnapshotNames(db, userId, collectIds(groups));
  for (const g of groups) {
    result.set(g.primary.id, toSnapshot(g, names));
  }
  return result;
}

/** One query for wallet, category, asset and tag names of a deleted entry (or transfer pair). */
export async function snapshotWithDbTags(
  db: Db,
  userId: string,
  views: SnapshotSource[],
): Promise<Map<string, EntrySnapshot>> {
  const result = new Map<string, EntrySnapshot>();
  if (views.length === 0) return result;

  const groups = groupTransferViews(views);
  const ids = collectIds(groups);
  const tagTxIds = groups.map((g) => g.primary.id);
  const names = await loadSnapshotNames(db, userId, { ...ids, tagTxIds });
  for (const g of groups) {
    result.set(g.primary.id, toSnapshot(g, names, names.tagsByTx.get(g.primary.id) ?? []));
  }
  return result;
}

/** One query for wallet, category, asset (and optionally before-tags) across before & after views. */
export async function snapshotBeforeAfter(
  db: Db,
  userId: string,
  beforeViews: SnapshotSource[],
  afterViews: EntryView[],
  opts?: { loadBeforeTagsForTxId?: string },
): Promise<{ before: EntrySnapshot; after: EntrySnapshot }> {
  const beforeGroups = groupTransferViews(beforeViews);
  const afterGroups = groupTransferViews(afterViews);
  const ids = collectIds([...beforeGroups, ...afterGroups]);
  const tagTxIds = opts?.loadBeforeTagsForTxId ? [opts.loadBeforeTagsForTxId] : undefined;
  const names = await loadSnapshotNames(db, userId, { ...ids, tagTxIds });

  const beforeGroup = beforeGroups[0]!;
  const afterGroup = afterGroups[0]!;
  const beforeTags = opts?.loadBeforeTagsForTxId
    ? (names.tagsByTx.get(opts.loadBeforeTagsForTxId) ?? [])
    : undefined;

  return {
    before: toSnapshot(beforeGroup, names, beforeTags),
    after: toSnapshot(afterGroup, names),
  };
}
