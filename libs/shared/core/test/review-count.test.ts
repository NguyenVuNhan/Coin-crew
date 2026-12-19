import { describe, expect, it } from 'vitest';
import { isReviewItem, reviewCount, type ReviewCountItem } from '../src/reviewCount';

function makeItem(overrides: Partial<ReviewCountItem> = {}): ReviewCountItem {
  return {
    kind: 'capture',
    status: 'waiting',
    meta: null,
    ...overrides,
  };
}

describe('reviewCount', () => {
  it('returns zeros for an empty list', () => {
    expect(reviewCount([])).toEqual({ total: 0, captures: 0, planned: 0 });
  });

  it('counts normal waiting captures', () => {
    const items: ReviewCountItem[] = [
      makeItem({ kind: 'capture', meta: { notPayment: false } }),
      makeItem({ kind: 'capture', meta: null }),
    ];
    expect(reviewCount(items)).toEqual({ total: 2, captures: 2, planned: 0 });
  });

  it('excludes not-a-payment captures', () => {
    const items: ReviewCountItem[] = [
      makeItem({ kind: 'capture', meta: { notPayment: false } }),
      makeItem({ kind: 'capture', meta: { notPayment: true } }),
    ];
    expect(reviewCount(items)).toEqual({ total: 1, captures: 1, planned: 0 });
    expect(isReviewItem(items[0]!)).toBe(true);
    expect(isReviewItem(items[1]!)).toBe(false);
  });

  it('counts waiting recurring items as planned', () => {
    const items: ReviewCountItem[] = [
      makeItem({ kind: 'recurring_occurrence' }),
      makeItem({ kind: 'recurring_checkin' }),
      makeItem({ kind: 'recurring_paused' }),
      makeItem({ kind: 'rule_suggestion' }),
    ];
    expect(reviewCount(items)).toEqual({ total: 4, captures: 0, planned: 4 });
  });

  it('counts every transfer in a payday allocation batch individually', () => {
    const items: ReviewCountItem[] = [
      makeItem({ kind: 'alloc_transfer', meta: { batchId: 'batch-1', planId: 'plan-1' } }),
      makeItem({ kind: 'alloc_transfer', meta: { batchId: 'batch-1', planId: 'plan-1' } }),
      makeItem({ kind: 'alloc_transfer', meta: { batchId: 'batch-1', planId: 'plan-1' } }),
    ];
    expect(reviewCount(items)).toEqual({ total: 3, captures: 0, planned: 3 });
  });

  it('ignores non-waiting items', () => {
    const items: ReviewCountItem[] = [
      makeItem({ kind: 'capture', status: 'dismissed' }),
      makeItem({ kind: 'capture', status: 'confirmed' }),
      makeItem({ kind: 'recurring_occurrence', status: 'skipped' }),
      makeItem({ kind: 'alloc_transfer', status: 'confirmed' }),
      makeItem({ kind: 'capture', status: 'waiting', meta: { notPayment: false } }),
    ];
    expect(reviewCount(items)).toEqual({ total: 1, captures: 1, planned: 0 });
  });

  it('combines normal captures, notPayment captures, recurring items, and a payday batch', () => {
    const items: ReviewCountItem[] = [
      makeItem({ kind: 'capture', meta: { notPayment: false } }),
      makeItem({ kind: 'capture', meta: { notPayment: false } }),
      makeItem({ kind: 'capture', meta: { notPayment: true } }),
      makeItem({ kind: 'recurring_occurrence' }),
      makeItem({ kind: 'alloc_transfer', meta: { batchId: 'b1' } }),
      makeItem({ kind: 'alloc_transfer', meta: { batchId: 'b1' } }),
      makeItem({ kind: 'capture', status: 'dismissed' }),
    ];
    expect(reviewCount(items)).toEqual({ total: 5, captures: 2, planned: 3 });
  });
});
