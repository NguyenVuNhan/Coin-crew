import { describe, expect, it } from 'vitest';
import { en, vi } from './allCopy';

describe('Loan planner v3 i18n keys', () => {
  const requiredKeys = [
    'loans.planner.quickCalcTitle',
    'loans.planner.quickCalcNote',
    'loans.planner.billSavedOf',
    'alloc.loanSummary.paydayInterest',
    'alloc.loanSummary.paydayPrincipal',
    'alloc.loanSummary.paydayAssets',
  ] as const;

  it('defines all planner v3 keys in both vi and en', () => {
    for (const key of requiredKeys) {
      expect(vi[key as keyof typeof vi]).toBeDefined();
      expect(en[key as keyof typeof en]).toBeDefined();
    }
  });
});
