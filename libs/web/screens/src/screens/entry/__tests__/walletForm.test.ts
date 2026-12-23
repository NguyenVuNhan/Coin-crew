import { describe, it, expect } from 'vitest';
import { remembersAsLast, startingFormKind, tabLabelKey } from '../walletForm';

describe('startingFormKind', () => {
  it('picks trade for investment wallets on expense and income tabs', () => {
    expect(startingFormKind('investment', 'expense')).toBe('trade');
    expect(startingFormKind('investment', 'income')).toBe('trade');
  });

  it('picks deposit for saving wallets on expense tab and standard on income', () => {
    expect(startingFormKind('saving', 'expense')).toBe('deposit');
    expect(startingFormKind('saving', 'income')).toBe('standard');
  });

  it('picks standard for everyday and unknown wallet kinds', () => {
    expect(startingFormKind('everyday', 'expense')).toBe('standard');
    expect(startingFormKind('everyday', 'income')).toBe('standard');
    expect(startingFormKind(undefined, 'expense')).toBe('standard');
    expect(startingFormKind(undefined, 'income')).toBe('standard');
  });

  it('keeps transfer standard for every wallet kind', () => {
    for (const kind of ['investment', 'saving', 'everyday', undefined] as const) {
      expect(startingFormKind(kind, 'transfer')).toBe('standard');
    }
  });
});

describe('tabLabelKey', () => {
  it('maps investment wallets to Mua / Bán', () => {
    expect(tabLabelKey('investment', 'expense')).toBe('personalEntry.buyTab');
    expect(tabLabelKey('investment', 'income')).toBe('personalEntry.sellTab');
  });

  it('maps saving wallets to Gửi tiết kiệm / Thu', () => {
    expect(tabLabelKey('saving', 'expense')).toBe('personalEntry.depositTab');
    expect(tabLabelKey('saving', 'income')).toBe('personalEntry.income');
  });

  it('maps everyday and unknown wallets to Chi / Thu', () => {
    expect(tabLabelKey('everyday', 'expense')).toBe('personalEntry.expense');
    expect(tabLabelKey('everyday', 'income')).toBe('personalEntry.income');
    expect(tabLabelKey(undefined, 'expense')).toBe('personalEntry.expense');
    expect(tabLabelKey(undefined, 'income')).toBe('personalEntry.income');
  });
});

describe('remembersAsLast', () => {
  it('excludes saving and investment wallets', () => {
    expect(remembersAsLast('saving')).toBe(false);
    expect(remembersAsLast('investment')).toBe(false);
  });

  it('includes everyday and unknown wallet kinds', () => {
    expect(remembersAsLast('everyday')).toBe(true);
    expect(remembersAsLast(undefined)).toBe(true);
  });
});
