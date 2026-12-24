import { describe, expect, it } from 'vitest';
import { isLikelyDuplicate } from '../src/capture/match';
import type { DupCandidate } from '@cc/core';

describe('isLikelyDuplicate — group payments made', () => {
  const outItem = {
    amount: 200000,
    currency: 'VND',
    walletId: 'w-vcb',
    at: '2026-11-29T10:00:00+07:00',
    hasTime: true,
    direction: 'out' as const,
  };
  const inItem = { ...outItem, direction: 'in' as const };
  const paymentMade: DupCandidate = {
    kind: 'group_payment',
    id: 'gp-out',
    amount: 200000,
    currency: 'VND',
    walletId: null,
    at: '2026-11-30T09:00:00+07:00',
    hasTime: false,
    direction: 'out',
  };
  const paymentReceived: DupCandidate = { ...paymentMade, id: 'gp-in', direction: 'in' };

  it('matches an outgoing item to a payment made within a day', () => {
    expect(isLikelyDuplicate(outItem, paymentMade)).toBe(true);
    expect(
      isLikelyDuplicate(outItem, { ...paymentMade, at: '2026-11-28T11:00:00+07:00' }),
    ).toBe(true);
  });

  it('does not match an incoming item to a payment made', () => {
    expect(isLikelyDuplicate(inItem, paymentMade)).toBe(false);
  });

  it('still matches an incoming item to a payment received', () => {
    expect(isLikelyDuplicate(inItem, paymentReceived)).toBe(true);
    expect(isLikelyDuplicate(outItem, paymentReceived)).toBe(false);
  });
});
