import { describe, it, expect } from 'vitest';
import type { PlannedItemView } from '@cc/core';
import { allocGroupKey, groupAllocTransfers } from '../allocTransferGroups';

function makeTransfer(overrides: Partial<PlannedItemView> = {}): PlannedItemView {
  return {
    id: 'pi-1',
    kind: 'alloc_transfer',
    ruleId: null,
    dueOn: '2027-01-05',
    draft: {
      type: 'transfer',
      walletId: 'w-salary',
      toWalletId: 'w-house',
      amount: 1_000_000,
      tags: [],
      note: null,
      excludeFromReports: true,
    },
    status: 'waiting',
    meta: {
      planId: 'plan-1',
      suggestionItemId: 'sug-1',
      sourceWalletId: 'w-salary',
      parts: [{ kindId: 'category:k-sav', amount: 1_000_000 }],
    },
    createdOn: '2027-01-05',
    ...overrides,
  };
}

describe('allocTransferGroups', () => {
  it('keys by meta.suggestionItemId when present as a non-empty string', () => {
    const item = makeTransfer({
      meta: { planId: 'plan-1', suggestionItemId: 'sug-abc' },
    });
    expect(allocGroupKey(item)).toBe('sug-abc');
  });

  it('falls back to planId~dueOn when suggestionItemId is absent or null, and none~dueOn when planId is missing', () => {
    const withPlan = makeTransfer({
      dueOn: '2027-01-05',
      meta: { planId: 'plan-monthly', suggestionItemId: null },
    });
    expect(allocGroupKey(withPlan)).toBe('plan-monthly~2027-01-05');

    const withoutPlan = makeTransfer({
      dueOn: '2027-02-05',
      meta: null,
    });
    expect(allocGroupKey(withoutPlan)).toBe('none~2027-02-05');
  });

  it('ignores non-waiting items and non-alloc_transfer kinds', () => {
    const items: PlannedItemView[] = [
      makeTransfer({ id: 'pi-wait', status: 'waiting' }),
      makeTransfer({ id: 'pi-conf', status: 'confirmed' }),
      makeTransfer({ id: 'pi-skip', status: 'skipped' }),
      makeTransfer({ id: 'pi-dism', status: 'dismissed' }),
      makeTransfer({ id: 'pi-rec', kind: 'recurring_occurrence', status: 'waiting' }),
      makeTransfer({ id: 'pi-sug', kind: 'alloc_suggestion', status: 'waiting' }),
    ];

    const groups = groupAllocTransfers(items);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['pi-wait']);
  });

  it('groups transfers, sums totals, and orders by dueOn then first appearance', () => {
    const items: PlannedItemView[] = [
      makeTransfer({
        id: 'pi-later-1',
        dueOn: '2027-02-05',
        draft: { type: 'transfer', walletId: 'w-salary', toWalletId: 'w-a', amount: 2_000_000, tags: [], note: null },
        meta: { planId: 'p-1', suggestionItemId: 'sug-later' },
      }),
      makeTransfer({
        id: 'pi-early-b1',
        dueOn: '2027-01-05',
        draft: { type: 'transfer', walletId: 'w-salary', toWalletId: 'w-b', amount: 5_000_000, tags: [], note: null },
        meta: { planId: 'p-2', suggestionItemId: 'sug-b' },
      }),
      makeTransfer({
        id: 'pi-early-a1',
        dueOn: '2027-01-05',
        draft: { type: 'transfer', walletId: 'w-salary', toWalletId: 'w-c', amount: 3_000_000, tags: [], note: null },
        meta: { planId: 'p-1', suggestionItemId: 'sug-a' },
      }),
      makeTransfer({
        id: 'pi-early-b2',
        dueOn: '2027-01-05',
        draft: { type: 'transfer', walletId: 'w-salary', toWalletId: 'w-d', amount: 4_000_000, tags: [], note: null },
        meta: { planId: 'p-2', suggestionItemId: 'sug-b' },
      }),
    ];

    const groups = groupAllocTransfers(items);
    expect(groups.map((g) => g.key)).toEqual(['sug-b', 'sug-a', 'sug-later']);
    expect(groups[0]).toMatchObject({
      key: 'sug-b',
      dueOn: '2027-01-05',
      planId: 'p-2',
      total: 9_000_000,
    });
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['pi-early-b1', 'pi-early-b2']);
    expect(groups[1]!.total).toBe(3_000_000);
    expect(groups[2]!.total).toBe(2_000_000);
  });
});
