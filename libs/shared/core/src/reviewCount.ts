import type { PlannedItemView } from './api-types';

export type ReviewCountItem = Pick<PlannedItemView, 'kind' | 'status' | 'meta'>;

export interface ReviewCount {
  total: number;
  captures: number;
  planned: number;
}

/**
 * Matches the server's `/api/me/personal/inbox` main-list rules:
 * - Only `waiting` items are included.
 * - Captures flagged `meta.notPayment` are excluded (they live in `/inbox`'s separate "not payment" section).
 * - Every other waiting row counts once (including each payday `alloc_transfer`).
 */
export function isReviewItem(item: ReviewCountItem): boolean {
  if (item.status !== 'waiting') return false;
  if (item.kind === 'capture' && Boolean(item.meta?.notPayment)) return false;
  return true;
}

export function reviewCount(items: readonly ReviewCountItem[]): ReviewCount {
  let captures = 0;
  let planned = 0;

  for (const item of items) {
    if (!isReviewItem(item)) continue;
    if (item.kind === 'capture') {
      captures += 1;
    } else {
      planned += 1;
    }
  }

  return {
    total: captures + planned,
    captures,
    planned,
  };
}
