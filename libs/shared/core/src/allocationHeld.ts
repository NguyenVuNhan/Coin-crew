import type { WalletKind } from './api-types';
import type { CalcEntry, PersonalEntryType } from './wallets';

/** What a plan line points at (spec §11c, B1): a category, an asset, or a whole wallet. */
export type AllocTargetType = 'category' | 'asset' | 'wallet';

export const ALLOC_TARGET_TYPES: readonly AllocTargetType[] = ['category', 'asset', 'wallet'];

export interface AllocTarget {
  type: AllocTargetType;
  id: string;
}

/** The line's key wherever a "kind" id travels (suggestion lines, earmarks, rows): `type:id`. */
export function allocTargetKey(t: AllocTarget): string {
  return `${t.type}:${t.id}`;
}

export function parseAllocTargetKey(key: string): AllocTarget | null {
  const i = key.indexOf(':');
  if (i <= 0) return null;
  const type = key.slice(0, i) as AllocTargetType;
  const id = key.slice(i + 1);
  if (!ALLOC_TARGET_TYPES.includes(type) || id.length === 0) return null;
  return { type, id };
}

export interface Earmark {
  transactionId: string;
  /** `kindId` is a target key (`allocTargetKey`). */
  parts: { kindId: string; vnd: number }[];
}

/** A plan line's target; a category also carries the wallets where it is visible (B3). */
export interface HeldTarget extends AllocTarget {
  walletIds?: string[];
}

/** A recorded entry, with the category it was recorded in (expenses and income). */
export type HeldEntry = CalcEntry & {
  categoryId?: string | null;
  /** On a linked leg: the parent buy's assetId, or null for a deposit/sale leg. Undefined for ordinary entries. */
  linkedAssetId?: string | null;
};

export interface HeldInput {
  wallets: {
    id: string;
    kind: WalletKind;
    cashVnd: number | null;
    archived: boolean;
  }[];
  holdings: {
    walletId: string;
    assetId: string;
    costVnd: number | null;
  }[];
  targets: HeldTarget[];
  entries: HeldEntry[];
  entryVnd: Map<string, number | null>;
  earmarks: Earmark[];
}

export interface KindWallets {
  kindId: string;
  walletIds: string[];
}

/** `kindId` is a target key, or null for an investment wallet's cash in no line. */
export interface HeldRow {
  kindId: string | null;
  walletId: string;
  vnd: number;
  pending: number;
}

function entryOrderKey(t: PersonalEntryType): number {
  if (t === 'transfer_out') return 0;
  if (t === 'transfer_in') return 1;
  if (t === 'sell') return 3;
  return 2;
}

function compareEntries(a: CalcEntry, b: CalcEntry): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const ta = a.time ?? '';
  const tb = b.time ?? '';
  if (ta !== tb) return ta < tb ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return entryOrderKey(a.type) - entryOrderKey(b.type);
}

function addToKindMap(map: Map<string, number>, kindId: string, vnd: number): void {
  if (vnd <= 0) return;
  map.set(kindId, (map.get(kindId) ?? 0) + vnd);
}

function getOrCreateKindMap(
  outer: Map<string, Map<string, number>>,
  key: string,
): Map<string, number> {
  let inner = outer.get(key);
  if (!inner) {
    inner = new Map<string, number>();
    outer.set(key, inner);
  }
  return inner;
}

function splitProportionally(
  src: Map<string, number>,
  totalSrc: number,
  carryTotal: number,
): Map<string, number> {
  const result = new Map<string, number>();
  if (carryTotal <= 0 || totalSrc <= 0) return result;

  if (carryTotal >= totalSrc) {
    for (const [kindId, vnd] of src.entries()) {
      if (vnd > 0) result.set(kindId, vnd);
    }
    return result;
  }

  const items: { kindId: string; srcVnd: number; floor: number; rem: number }[] = [];
  let flooredSum = 0;

  for (const [kindId, srcVnd] of src.entries()) {
    if (srcVnd <= 0) continue;
    const exact = (carryTotal * srcVnd) / totalSrc;
    const floor = Math.floor(exact);
    items.push({ kindId, srcVnd, floor, rem: exact - floor });
    flooredSum += floor;
  }

  let leftover = carryTotal - flooredSum;
  items.sort((a, b) => {
    if (Math.abs(b.rem - a.rem) > 1e-9) return b.rem - a.rem;
    if (b.srcVnd !== a.srcVnd) return b.srcVnd - a.srcVnd;
    return a.kindId < b.kindId ? -1 : a.kindId > b.kindId ? 1 : 0;
  });

  for (const item of items) {
    let take = item.floor;
    if (leftover > 0 && take < item.srcVnd) {
      take += 1;
      leftover -= 1;
    }
    if (take > 0) {
      result.set(item.kindId, take);
    }
  }

  return result;
}

function capEarmarksByCash(
  earmarks: Map<string, number>,
  cash: number,
): { kindId: string; vnd: number }[] {
  const list: { kindId: string; vnd: number }[] = [];
  let total = 0;
  for (const [kindId, vnd] of earmarks.entries()) {
    if (vnd > 0) {
      list.push({ kindId, vnd });
      total += vnd;
    }
  }
  if (total === 0 || cash <= 0) return [];

  if (total > cash) {
    let excess = total - cash;
    list.sort((a, b) => {
      if (b.vnd !== a.vnd) return b.vnd - a.vnd;
      return a.kindId < b.kindId ? -1 : a.kindId > b.kindId ? 1 : 0;
    });
    for (const item of list) {
      if (excess <= 0) break;
      const cut = Math.min(item.vnd, excess);
      item.vnd -= cut;
      excess -= cut;
    }
  }

  return list.filter((item) => item.vnd > 0);
}

/**
 * What is already in each plan line, per wallet (B2): category = expenses recorded in it minus
 * income; asset = holdings at cost; wallet = its whole VND value. Earmarked cash counts as
 * "đang chờ mua" for its line; an investment wallet's other cash is "Tiền chờ đầu tư" (null).
 */
export function heldByKindAndWallet(input: HeldInput): {
  rows: HeldRow[];
  unratedWalletIds: string[];
  kindWallets: KindWallets[];
} {
  const earmarksByTxId = new Map<string, { kindId: string; vnd: number }[]>();
  for (const em of input.earmarks) {
    const existing = earmarksByTxId.get(em.transactionId) ?? [];
    for (const part of em.parts) {
      if (part.vnd > 0) existing.push({ kindId: part.kindId, vnd: Math.round(part.vnd) });
    }
    if (existing.length > 0) earmarksByTxId.set(em.transactionId, existing);
  }

  const walletEarmarks = new Map<string, Map<string, number>>();
  const carriedByTransferId = new Map<string, Map<string, number>>();
  const appliedEarmarkTxIds = new Set<string>();
  const applyEarmark = (key: string, walletId: string): void => {
    appliedEarmarkTxIds.add(key);
    const destMap = getOrCreateKindMap(walletEarmarks, walletId);
    for (const part of earmarksByTxId.get(key) ?? []) addToKindMap(destMap, part.kindId, part.vnd);
  };
  const unapplied = (key: string | null): key is string =>
    key !== null && earmarksByTxId.has(key) && !appliedEarmarkTxIds.has(key);

  for (const e of [...input.entries].sort(compareEntries)) {
    if (e.type === 'transfer_out') {
      if (e.transferId === null) continue;
      if (e.linkedAssetId === null) continue;
      const srcMap = walletEarmarks.get(e.walletId);
      if (!srcMap || srcMap.size === 0) continue;
      const movedVnd = input.entryVnd.get(e.id) ?? null;
      if (movedVnd === null || movedVnd <= 0) continue;
      let carried: Map<string, number>;
      if (e.linkedAssetId !== undefined) {
        const assetKey = allocTargetKey({ type: 'asset', id: e.linkedAssetId });
        const avail = srcMap.get(assetKey) ?? 0;
        const carry = Math.min(avail, movedVnd);
        carried = carry > 0 ? new Map([[assetKey, carry]]) : new Map();
      } else {
        let totalSrc = 0;
        for (const v of srcMap.values()) totalSrc += v;
        if (totalSrc <= 0) continue;
        carried = splitProportionally(srcMap, totalSrc, Math.min(movedVnd, totalSrc));
      }
      if (carried.size === 0) continue;
      const destCarry = getOrCreateKindMap(carriedByTransferId, e.transferId);
      for (const [kindId, vnd] of carried.entries()) {
        addToKindMap(destCarry, kindId, vnd);
        const next = (srcMap.get(kindId) ?? 0) - vnd;
        if (next <= 0) srcMap.delete(kindId);
        else srcMap.set(kindId, next);
      }
    } else if (e.type === 'transfer_in') {
      if (e.transferId !== null) {
        const carried = carriedByTransferId.get(e.transferId);
        if (carried) {
          const destMap = getOrCreateKindMap(walletEarmarks, e.walletId);
          for (const [kindId, vnd] of carried.entries()) addToKindMap(destMap, kindId, vnd);
          carriedByTransferId.delete(e.transferId);
        }
      }
      if (unapplied(e.id)) applyEarmark(e.id, e.walletId);
      else if (unapplied(e.transferId)) applyEarmark(e.transferId, e.walletId);
    } else if (e.type === 'income') {
      if (unapplied(e.id)) applyEarmark(e.id, e.walletId);
    } else if (e.type === 'buy' && e.assetId) {
      // A buy of an asset uses up that asset line's earmark in the wallet first.
      const key = allocTargetKey({ type: 'asset', id: e.assetId });
      const buyVnd = input.entryVnd.get(e.id) ?? null;
      const wMap = walletEarmarks.get(e.walletId);
      const cur = wMap?.get(key) ?? 0;
      if (!wMap || buyVnd === null || buyVnd <= 0 || cur <= 0) continue;
      const next = cur - Math.min(cur, buyVnd);
      if (next <= 0) wMap.delete(key);
      else wMap.set(key, next);
    }
  }

  const unratedWalletIds: string[] = [];
  const rated = new Set<string>();
  const active = new Set<string>();
  for (const w of input.wallets) {
    if (w.archived) continue;
    active.add(w.id);
    if (w.cashVnd === null) unratedWalletIds.push(w.id);
    else rated.add(w.id);
  }

  const rowMap = new Map<string, HeldRow>();
  const addRow = (walletId: string, kindId: string | null, vnd: number, pending: number): void => {
    const key = `${walletId} ${kindId ?? ''}`;
    const existing = rowMap.get(key);
    if (existing) {
      existing.vnd += vnd;
      existing.pending += pending;
    } else {
      rowMap.set(key, { kindId, walletId, vnd, pending });
    }
  };

  const targetKeys = new Set(input.targets.map(allocTargetKey));
  const idsOf = (type: AllocTargetType): Set<string> =>
    new Set(input.targets.filter((t) => t.type === type).map((t) => t.id));
  const assetTargets = idsOf('asset');
  const categoryTargets = idsOf('category');
  const walletTargets = idsOf('wallet');

  const holdingsCost = new Map<string, number>();
  for (const h of input.holdings) {
    if (!rated.has(h.walletId) || h.costVnd === null || h.costVnd <= 0) continue;
    holdingsCost.set(h.walletId, (holdingsCost.get(h.walletId) ?? 0) + h.costVnd);
    if (assetTargets.has(h.assetId)) {
      addRow(h.walletId, allocTargetKey({ type: 'asset', id: h.assetId }), h.costVnd, 0);
    }
  }

  for (const e of input.entries) {
    if (e.type !== 'expense' && e.type !== 'income') continue;
    if (!e.categoryId || !categoryTargets.has(e.categoryId) || !rated.has(e.walletId)) continue;
    const vnd = input.entryVnd.get(e.id) ?? null;
    if (vnd === null) continue;
    const key = allocTargetKey({ type: 'category', id: e.categoryId });
    addRow(e.walletId, key, e.type === 'expense' ? vnd : -vnd, 0);
  }

  for (const w of input.wallets) {
    if (!rated.has(w.id)) continue;
    const cash = Math.max(0, w.cashVnd!);
    const selfKey = allocTargetKey({ type: 'wallet', id: w.id });
    let earmarked = 0;
    let selfPending = 0;
    for (const item of capEarmarksByCash(walletEarmarks.get(w.id) ?? new Map(), cash)) {
      if (item.kindId === selfKey) selfPending += item.vnd;
      else if (targetKeys.has(item.kindId)) addRow(w.id, item.kindId, item.vnd, item.vnd);
      else continue;
      earmarked += item.vnd;
    }
    if (walletTargets.has(w.id)) {
      addRow(w.id, selfKey, cash + (holdingsCost.get(w.id) ?? 0), selfPending);
    } else if (w.kind === 'investment') {
      addRow(w.id, null, cash - earmarked, 0);
    }
  }

  const holdingWallets = (assetId: string): string[] => [
    ...new Set(input.holdings.filter((h) => h.assetId === assetId).map((h) => h.walletId)),
  ];
  const kindWallets: KindWallets[] = input.targets.map((t) => ({
    kindId: allocTargetKey(t),
    walletIds: (t.type === 'wallet'
      ? [t.id]
      : t.type === 'asset'
        ? holdingWallets(t.id)
        : (t.walletIds ?? [])
    ).filter((id) => active.has(id)),
  }));

  return {
    rows: [...rowMap.values()]
      .filter((r) => r.vnd > 0)
      .map((r) => (r.pending > r.vnd ? { ...r, pending: r.vnd } : r)),
    unratedWalletIds,
    kindWallets,
  };
}

function resolveYearlyDate(year: number, dueMmdd: string): string {
  const [mmRaw, ddRaw] = dueMmdd.split('-').map(Number);
  const mm = Math.max(1, Math.min(12, mmRaw ?? 1));
  const maxDay = new Date(Date.UTC(year, mm, 0)).getUTCDate();
  const dd = Math.max(1, Math.min(maxDay, ddRaw ?? 1));
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

export function nextDueDate(dueMmdd: string, today: string): string {
  const year = Number(today.slice(0, 4));
  const thisYear = resolveYearlyDate(year, dueMmdd);
  if (today <= thisYear) {
    return thisYear;
  }
  return resolveYearlyDate(year + 1, dueMmdd);
}

export function yearlyFundNeed(p: {
  target: number;
  saved: number;
  dueMmdd: string;
  today: string;
  paydaysLeft: number;
  step: number;
}): number {
  const missing = p.target - Math.max(0, p.saved);
  if (missing <= 0) return 0;
  const paydays = Math.max(1, Math.floor(p.paydaysLeft));
  const raw = Math.ceil(missing / paydays);
  const effStep = Math.max(1, Math.floor(p.step));
  return Math.ceil(raw / effStep) * effStep;
}
