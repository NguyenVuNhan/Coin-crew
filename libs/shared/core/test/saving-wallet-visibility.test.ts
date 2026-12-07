import { describe, expect, it } from 'vitest';
import {
  categoryDefaultVisible,
  isCategoryVisibleIn,
  pickFallbackVndWallet,
  type CategoryView,
  type VisibilityWallet,
} from '../src/index';

function cat(overrides: Partial<CategoryView> & Pick<CategoryView, 'id' | 'type'>): CategoryView {
  return {
    parentId: null,
    name: overrides.id,
    icon: 'tag',
    hidden: false,
    sortOrder: 0,
    starterKey: null,
    walletOverrides: [],
    ...overrides,
  };
}

describe('saving wallet visibility and fallback behavior', () => {
  const food = cat({ id: 'food', type: 'expense', starterKey: 'food' });
  const salary = cat({ id: 'salary', type: 'income', starterKey: 'salary' });
  const fees = cat({ id: 'fees', type: 'expense', starterKey: 'fees' });
  const all = [food, salary, fees];

  it('shows all expense and income categories by default in saving wallets', () => {
    expect(categoryDefaultVisible(food, all, 'saving')).toBe(true);
    expect(categoryDefaultVisible(salary, all, 'saving')).toBe(true);
    expect(categoryDefaultVisible(fees, all, 'saving')).toBe(true);
    expect(categoryDefaultVisible(food, all, 'investment')).toBe(false);
  });

  it('respects explicit wallet overrides on saving wallets', () => {
    const savingWallet: VisibilityWallet = { id: 'w-save', kind: 'saving' };
    const hiddenFood: CategoryView = {
      ...food,
      walletOverrides: [{ walletId: 'w-save', visible: false }],
    };
    expect(isCategoryVisibleIn(food, all, savingWallet)).toBe(true);
    expect(isCategoryVisibleIn(hiddenFood, [hiddenFood, salary, fees], savingWallet)).toBe(false);
  });

  it('includes unarchived VND saving wallets in pickFallbackVndWallet while skipping investment', () => {
    const picked = pickFallbackVndWallet(
      [
        {
          id: 'w-inv',
          currency: 'VND',
          kind: 'investment',
          startAmount: 0,
          startDate: '2026-01-01',
          startCostVnd: null,
          archived: false,
        },
        {
          id: 'w-save',
          currency: 'VND',
          kind: 'saving',
          startAmount: 0,
          startDate: '2026-01-01',
          startCostVnd: null,
          archived: false,
        },
      ],
      null,
    );
    expect(picked).toBe('w-save');
  });
});
