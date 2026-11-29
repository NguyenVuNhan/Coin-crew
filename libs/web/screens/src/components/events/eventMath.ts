import type { BudgetProgress, EventExisting } from '@cc/core';

/** Total number of existing own expenses and group shares returned by save/resume/start-now. */
export function existingItemsCount(existing: EventExisting): number {
  return existing.ownIds !== undefined || existing.shareRootIds !== undefined
    ? (existing.ownIds?.length ?? 0) + (existing.shareRootIds?.length ?? 0)
    : existing.own.count + existing.shares.count;
}

/** Clamped 0..100 percentage of a budget limit spent so far. */
export function budgetUsedPercent(
  progress: Pick<BudgetProgress, 'spent' | 'limit'> | null | undefined,
): number {
  if (!progress) return 0;
  if (progress.limit > 0) {
    return Math.min(100, Math.round((progress.spent / progress.limit) * 100));
  }
  return progress.spent > 0 ? 100 : 0;
}
