import { describe, it, expect } from 'vitest';
import {
  INVESTMENT_FEE_CATEGORY_KEY,
  DIVIDEND_CATEGORY_KEY,
  INVESTMENT_ONLY_CATEGORY_KEYS,
  fixedCategory,
  categoryDefaultVisible,
  isFixedExpenseKey,
  type CategoryView,
} from '../src';

function categoryWith(overrides: Partial<CategoryView>): CategoryView {
  return {
    id: overrides.id ?? overrides.systemKey ?? 'cat-1',
    parentId: overrides.parentId ?? null,
    type: overrides.type ?? 'expense',
    name: overrides.name ?? 'Category',
    icon: overrides.icon ?? 'tag',
    hidden: overrides.hidden ?? false,
    sortOrder: overrides.sortOrder ?? 0,
    starterKey: overrides.starterKey ?? null,
    systemKey: overrides.systemKey ?? null,
    walletOverrides: overrides.walletOverrides ?? [],
  };
}

describe('investment-only fixed categories', () => {
  it('exports the keys and set', () => {
    expect(INVESTMENT_FEE_CATEGORY_KEY).toBe('investment-fee');
    expect(DIVIDEND_CATEGORY_KEY).toBe('dividend');
    expect(INVESTMENT_ONLY_CATEGORY_KEYS.has('investment-fee')).toBe(true);
    expect(INVESTMENT_ONLY_CATEGORY_KEYS.has('dividend')).toBe(true);
    expect(INVESTMENT_ONLY_CATEGORY_KEYS.size).toBe(2);
  });

  it('adds the two investment categories', () => {
    expect(fixedCategory('investment-fee')).toMatchObject({
      type: 'expense',
      name: 'Phí đầu tư',
      icon: 'receipt',
      parentKey: null,
    });
    expect(fixedCategory('dividend')).toMatchObject({
      type: 'income',
      name: 'Cổ tức',
      icon: 'coins',
      parentKey: null,
    });
  });

  it.each(['investment-fee', 'dividend'])('%s shows only in investment wallets', (key) => {
    const cat = categoryWith({ systemKey: key });
    expect(categoryDefaultVisible(cat, [cat], 'investment')).toBe(true);
    expect(categoryDefaultVisible(cat, [cat], 'everyday')).toBe(false);
    expect(categoryDefaultVisible(cat, [cat], 'saving')).toBe(false);
  });

  it('is not accepted as a group expense category', () => {
    expect(isFixedExpenseKey('investment-fee')).toBe(false);
    expect(isFixedExpenseKey('dividend')).toBe(false);
  });
});
