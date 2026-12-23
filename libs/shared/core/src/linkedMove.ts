import type { LinkedEntryRef } from './api-types';
import type { PersonalEntryType } from './wallets';

/** Legs show only in a list narrowed to their own wallet, and never in the parent's wallet. */
export function linkedLegVisible(
  leg: { walletId: string; parentWalletId: string },
  listWalletId: string | undefined,
): boolean {
  return (
    listWalletId !== undefined &&
    listWalletId === leg.walletId &&
    leg.walletId !== leg.parentWalletId
  );
}

export interface LinkedParentRow {
  id: string;
  walletId: string;
  type: PersonalEntryType;
  assetId: string | null;
}

export function buildLinkedEntryRef(parent: LinkedParentRow): LinkedEntryRef | undefined {
  const type: LinkedEntryRef['type'] | null =
    parent.type === 'buy'
      ? 'buy'
      : parent.type === 'sell'
        ? 'sell'
        : parent.type === 'expense'
          ? 'deposit'
          : null;
  if (!type) return undefined;
  return {
    id: parent.id,
    walletId: parent.walletId,
    type,
    assetId: parent.assetId ?? null,
  };
}

export interface LinkedRowSummary {
  id: string;
  walletId: string;
  type: PersonalEntryType;
  assetId: string | null;
  parentId?: string;
}

export interface LinkedRowIndex {
  parentById: Map<string, LinkedParentRow>;
  cashWalletByParentId: Map<string, string>;
}

/**
 * Indexes parent rows and each parent's cashWalletId from a flat list of entry rows.
 * Only legs whose parent is present in `rows` are linked; orphan legs show as ordinary transfers.
 */
export function indexLinkedMoves(rows: readonly LinkedRowSummary[]): LinkedRowIndex {
  const rowById = new Map<string, LinkedRowSummary>();
  for (const r of rows) {
    rowById.set(r.id, r);
  }

  const parentById = new Map<string, LinkedParentRow>();
  const cashWalletByParentId = new Map<string, string>();

  for (const r of rows) {
    if (!r.parentId) continue;
    const parent = rowById.get(r.parentId);
    if (!parent) continue;

    if (!parentById.has(parent.id)) {
      parentById.set(parent.id, {
        id: parent.id,
        walletId: parent.walletId,
        type: parent.type,
        assetId: parent.assetId ?? null,
      });
    }

    const expectedLegType = parent.type === 'sell' ? 'transfer_in' : 'transfer_out';
    if (r.type === expectedLegType && r.walletId !== parent.walletId) {
      cashWalletByParentId.set(parent.id, r.walletId);
    }
  }

  return { parentById, cashWalletByParentId };
}
