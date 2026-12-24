import type { PlannedItemView } from '@cc/core';

export interface AllocTransferGroup {
  key: string;
  dueOn: string;
  planId: string | null;
  items: PlannedItemView[];
  total: number;
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function allocGroupKey(item: PlannedItemView): string {
  const suggestionItemId = nonEmptyString(item.meta?.suggestionItemId);
  if (suggestionItemId !== null) return suggestionItemId;
  const planId = nonEmptyString(item.meta?.planId);
  return `${planId ?? 'none'}~${item.dueOn}`;
}

export function groupAllocTransfers(items: PlannedItemView[]): AllocTransferGroup[] {
  const byKey = new Map<string, AllocTransferGroup>();
  const groups: AllocTransferGroup[] = [];

  for (const item of items) {
    if (item.kind !== 'alloc_transfer' || item.status !== 'waiting') continue;
    const key = allocGroupKey(item);
    const amount = item.draft?.amount ?? 0;
    const existing = byKey.get(key);
    if (existing) {
      existing.items.push(item);
      existing.total += amount;
      if (item.dueOn < existing.dueOn) {
        existing.dueOn = item.dueOn;
      }
      if (existing.planId === null) {
        existing.planId = nonEmptyString(item.meta?.planId);
      }
    } else {
      const group: AllocTransferGroup = {
        key,
        dueOn: item.dueOn,
        planId: nonEmptyString(item.meta?.planId),
        items: [item],
        total: amount,
      };
      byKey.set(key, group);
      groups.push(group);
    }
  }

  return groups.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}
