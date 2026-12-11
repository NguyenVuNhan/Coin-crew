import { describe, it, expect } from 'vitest';
import {
  addMonthsClamped,
  depositDays,
  depositInterest,
  depositReturnsBy,
  validateDepositInput,
} from '../src/termDeposits';
import {
  FIXED_CATEGORIES,
  HIDDEN_PICKER_CATEGORY_KEYS,
  TERM_DEPOSIT_CATEGORY_KEY,
  TERM_DEPOSIT_RETURN_CATEGORY_KEY,
  fixedCategory,
} from '../src/fixedCategories';
import type { TermDepositInput } from '../src/api-types';

describe('depositDays & depositInterest', () => {
  it('computes calendar days in UTC', () => {
    expect(depositDays('2026-12-11', '2027-06-11')).toBe(182);
    expect(depositDays('2026-06-20', '2026-12-20')).toBe(183);
    expect(depositDays('2026-12-11', '2026-12-11')).toBe(0);
  });

  it('computes simple interest rounded to whole VND', () => {
    expect(depositInterest(50_000_000, 520, '2026-12-11', '2027-06-11')).toBe(1_296_438);
    expect(depositInterest(50_000_000, 500, '2026-12-20', '2027-06-20')).toBe(1_246_575);
    expect(depositInterest(50_000_000, 500, '2026-06-20', '2026-12-20')).toBe(1_253_425);
    expect(depositInterest(50_000_000, 0, '2026-12-11', '2027-06-11')).toBe(0);
  });
});

describe('addMonthsClamped', () => {
  it('adds months and clamps to end of target month', () => {
    expect(addMonthsClamped('2026-12-11', 6)).toBe('2027-06-11');
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsClamped('2024-01-31', 1)).toBe('2024-02-29');
  });
});

describe('depositReturnsBy', () => {
  const sample = [
    { endDate: '2026-12-20', returnAmount: 51_246_575, status: 'active' as const },
    { endDate: '2027-03-15', returnAmount: 1, status: 'active' as const },
    { endDate: '2026-12-01', returnAmount: 9, status: 'matured' as const },
  ];

  it('sums returnAmount of active deposits with endDate <= date', () => {
    expect(depositReturnsBy(sample, '2026-12-20')).toBe(51_246_575);
    expect(depositReturnsBy(sample, '2026-12-15')).toBe(0);
    expect(depositReturnsBy(sample, '2027-03-15')).toBe(51_246_576);
  });
});

describe('validateDepositInput', () => {
  const valid: TermDepositInput = {
    walletId: 'w1',
    amount: 50_000_000,
    rateBps: 520,
    startDate: '2026-12-11',
    endDate: '2027-06-11',
  };

  it('returns null for valid input including startDate === today', () => {
    expect(validateDepositInput(valid, '2026-12-11')).toBeNull();
    expect(validateDepositInput({ ...valid, rateBps: 0 }, '2026-12-11')).toBeNull();
    expect(validateDepositInput({ ...valid, rateBps: 10000 }, '2026-12-11')).toBeNull();
  });

  it('validates amount', () => {
    expect(validateDepositInput({ ...valid, amount: 0 }, '2026-12-11')).toBe('Invalid amount');
    expect(validateDepositInput({ ...valid, amount: -100 }, '2026-12-11')).toBe('Invalid amount');
    expect(validateDepositInput({ ...valid, amount: 1.5 }, '2026-12-11')).toBe('Invalid amount');
  });

  it('validates rate', () => {
    expect(validateDepositInput({ ...valid, rateBps: -1 }, '2026-12-11')).toBe('Invalid rate');
    expect(validateDepositInput({ ...valid, rateBps: 10001 }, '2026-12-11')).toBe('Invalid rate');
    expect(validateDepositInput({ ...valid, rateBps: 5.2 }, '2026-12-11')).toBe('Invalid rate');
  });

  it('validates endDate after startDate', () => {
    expect(validateDepositInput({ ...valid, endDate: '2026-12-11' }, '2026-12-11')).toBe(
      'End date must be after start date',
    );
    expect(validateDepositInput({ ...valid, endDate: '2026-12-10' }, '2026-12-11')).toBe(
      'End date must be after start date',
    );
  });

  it('validates startDate not in the future', () => {
    expect(validateDepositInput({ ...valid, startDate: '2026-12-12' }, '2026-12-11')).toBe(
      'Start date cannot be in the future',
    );
  });
});

describe('term deposit fixed categories', () => {
  it('defines both fixed categories and hides them from pickers', () => {
    expect(TERM_DEPOSIT_CATEGORY_KEY).toBe('term-deposit');
    expect(TERM_DEPOSIT_RETURN_CATEGORY_KEY).toBe('term-deposit-return');
    expect(HIDDEN_PICKER_CATEGORY_KEYS.has(TERM_DEPOSIT_CATEGORY_KEY)).toBe(true);
    expect(HIDDEN_PICKER_CATEGORY_KEYS.has(TERM_DEPOSIT_RETURN_CATEGORY_KEY)).toBe(true);

    const dep = FIXED_CATEGORIES.find((c) => c.key === TERM_DEPOSIT_CATEGORY_KEY);
    const ret = FIXED_CATEGORIES.find((c) => c.key === TERM_DEPOSIT_RETURN_CATEGORY_KEY);
    expect(dep).toMatchObject({
      key: 'term-deposit',
      parentKey: null,
      type: 'expense',
      name: 'Gửi tiết kiệm',
      icon: 'piggy-bank',
    });
    expect(ret).toMatchObject({
      key: 'term-deposit-return',
      parentKey: null,
      type: 'income',
      name: 'Tiết kiệm về ví',
      icon: 'piggy-bank',
    });
    expect(fixedCategory(TERM_DEPOSIT_CATEGORY_KEY)).toEqual(dep);
    expect(fixedCategory(TERM_DEPOSIT_RETURN_CATEGORY_KEY)).toEqual(ret);
  });
});
