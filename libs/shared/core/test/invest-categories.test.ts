import { describe, it, expect } from 'vitest';
import { FIXED_CATEGORIES, FIXED_CATEGORY_KEYS, INVEST_CATEGORIES, INVEST_CATEGORY_KEY } from '../src';

describe('INVEST_CATEGORIES', () => {
  it('is the Đầu tư parent with ETF, Crypto, Cổ phiếu, Vàng, Tiết kiệm', () => {
    expect(INVEST_CATEGORY_KEY).toBe('invest');
    const [parent, ...children] = INVEST_CATEGORIES;
    expect(parent).toMatchObject({ key: 'invest', parentKey: null, type: 'expense', name: 'Đầu tư' });
    expect(children.map((c) => c.name)).toEqual(['ETF', 'Crypto', 'Cổ phiếu', 'Vàng', 'Tiết kiệm']);
    expect(children.map((c) => c.key)).toEqual([
      'invest-etf',
      'invest-crypto',
      'invest-stock',
      'invest-gold',
      'invest-saving',
    ]);
    for (const c of children) {
      expect(c.parentKey).toBe('invest');
      expect(c.type).toBe('expense');
    }
    expect(children.map((c) => c.sortOrder)).toEqual([0, 1, 2, 3, 4]);
  });

  it('stays out of FIXED_CATEGORIES (no shared-expense leak, count unchanged)', () => {
    expect(FIXED_CATEGORIES).toHaveLength(49);
    for (const c of INVEST_CATEGORIES) expect(FIXED_CATEGORY_KEYS.has(c.key)).toBe(false);
  });

  it('parent sorts after the other top-level expense categories', () => {
    const topExpense = FIXED_CATEGORIES.filter((c) => c.parentKey === null && c.type === 'expense');
    expect(INVEST_CATEGORIES[0]!.sortOrder).toBe(topExpense.length);
  });
});
