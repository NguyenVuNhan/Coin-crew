import type { CalcEntry, PersonalEntryType } from './wallets';

export interface Earmark {
  transactionId: string;
  parts: { kindId: string; vnd: number }[];
}

export interface HeldInput {
  wallets: {
    id: string;
    kind: 'everyday' | 'investment';
    kindId: string | null;
    cashVnd: number | null;
    archived: boolean;
  }[];
  holdings: {
    walletId: string;
    assetId: string;
    costVnd: number | null;
  }[];
  assetKind: Map<string, string>;
  entries: CalcEntry[];
  entryVnd: Map<string, number | null>;
  earmarks: Earmark[];
}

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

export function heldByKindAndWallet(input: HeldInput): {
  rows: HeldRow[];
  unratedWalletIds: string[];
} {
  const earmarksByTxId = new Map<string, { kindId: string; vnd: number }[]>();
  for (const em of input.earmarks) {
    const existing = earmarksByTxId.get(em.transactionId) ?? [];
    for (const part of em.parts) {
      if (part.vnd > 0) {
        existing.push({ kindId: part.kindId, vnd: Math.round(part.vnd) });
      }
    }
    if (existing.length > 0) {
      earmarksByTxId.set(em.transactionId, existing);
    }
  }

  const walletEarmarks = new Map<string, Map<string, number>>();
  const carriedByTransferId = new Map<string, Map<string, number>>();
  const appliedEarmarkTxIds = new Set<string>();

  const sorted = [...input.entries].sort(compareEntries);

  for (const e of sorted) {
    if (e.type === 'transfer_out') {
      if (e.transferId === null) continue;
      const srcMap = walletEarmarks.get(e.walletId);
      if (!srcMap || srcMap.size === 0) continue;
      const movedVnd = input.entryVnd.get(e.id) ?? null;
      if (movedVnd === null || movedVnd <= 0) continue;

      let totalSrc = 0;
      for (const v of srcMap.values()) totalSrc += v;
      if (totalSrc <= 0) continue;

      const carried = splitProportionally(srcMap, totalSrc, Math.min(movedVnd, totalSrc));
      const destCarry = getOrCreateKindMap(carriedByTransferId, e.transferId);
      for (const [kindId, vnd] of carried.entries()) {
        addToKindMap(destCarry, kindId, vnd);
        const next = (srcMap.get(kindId) ?? 0) - vnd;
        if (next <= 0) {
          srcMap.delete(kindId);
        } else {
          srcMap.set(kindId, next);
        }
      }
    } else if (e.type === 'transfer_in') {
      if (e.transferId !== null) {
        const carried = carriedByTransferId.get(e.transferId);
        if (carried) {
          const destMap = getOrCreateKindMap(walletEarmarks, e.walletId);
          for (const [kindId, vnd] of carried.entries()) {
            addToKindMap(destMap, kindId, vnd);
          }
          carriedByTransferId.delete(e.transferId);
        }
      }

      const matchedKey =
        earmarksByTxId.has(e.id) && !appliedEarmarkTxIds.has(e.id)
          ? e.id
          : e.transferId !== null &&
              earmarksByTxId.has(e.transferId) &&
              !appliedEarmarkTxIds.has(e.transferId)
            ? e.transferId
            : null;
      if (matchedKey !== null) {
        appliedEarmarkTxIds.add(matchedKey);
        const destMap = getOrCreateKindMap(walletEarmarks, e.walletId);
        for (const part of earmarksByTxId.get(matchedKey) ?? []) {
          addToKindMap(destMap, part.kindId, part.vnd);
        }
      }
    } else if (e.type === 'income') {
      if (earmarksByTxId.has(e.id) && !appliedEarmarkTxIds.has(e.id)) {
        appliedEarmarkTxIds.add(e.id);
        const destMap = getOrCreateKindMap(walletEarmarks, e.walletId);
        for (const part of earmarksByTxId.get(e.id) ?? []) {
          addToKindMap(destMap, part.kindId, part.vnd);
        }
      }
    } else if (e.type === 'buy') {
      const kindId = e.assetId ? input.assetKind.get(e.assetId) : undefined;
      if (!kindId) continue;
      const buyVnd = input.entryVnd.get(e.id) ?? null;
      if (buyVnd === null || buyVnd <= 0) continue;
      const wMap = walletEarmarks.get(e.walletId);
      if (!wMap) continue;
      const cur = wMap.get(kindId) ?? 0;
      if (cur <= 0) continue;
      const next = cur - Math.min(cur, buyVnd);
      if (next <= 0) {
        wMap.delete(kindId);
      } else {
        wMap.set(kindId, next);
      }
    }
  }

  const unratedWalletIds: string[] = [];
  const activeRatedIds = new Set<string>();
  for (const w of input.wallets) {
    if (w.archived) continue;
    if (w.cashVnd === null) {
      unratedWalletIds.push(w.id);
      continue;
    }
    activeRatedIds.add(w.id);
  }

  const rowMap = new Map<string, HeldRow>();
  const addRow = (walletId: string, kindId: string | null, vnd: number, pending: number): void => {
    if (vnd <= 0) return;
    const key = `${walletId}\0${kindId ?? ''}`;
    const existing = rowMap.get(key);
    if (existing) {
      existing.vnd += vnd;
      existing.pending += pending;
    } else {
      rowMap.set(key, { kindId, walletId, vnd, pending });
    }
  };

  for (const h of input.holdings) {
    if (!activeRatedIds.has(h.walletId)) continue;
    if (h.costVnd === null || h.costVnd <= 0) continue;
    const kindId = input.assetKind.get(h.assetId) ?? null;
    addRow(h.walletId, kindId, h.costVnd, 0);
  }

  for (const w of input.wallets) {
    if (!activeRatedIds.has(w.id)) continue;
    const cash = Math.max(0, w.cashVnd!);
    const rawEarmarks = walletEarmarks.get(w.id);
    const capped = rawEarmarks ? capEarmarksByCash(rawEarmarks, cash) : [];

    let earmarkedTotal = 0;
    for (const item of capped) {
      addRow(w.id, item.kindId, item.vnd, item.vnd);
      earmarkedTotal += item.vnd;
    }

    const remainingCash = Math.max(0, cash - earmarkedTotal);
    if (remainingCash > 0) {
      if (w.kind === 'investment') {
        addRow(w.id, w.kindId, remainingCash, 0);
      } else if (w.kindId !== null) {
        addRow(w.id, w.kindId, remainingCash, 0);
      }
    }
  }

  return {
    rows: [...rowMap.values()].filter((r) => r.vnd > 0),
    unratedWalletIds,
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
