import { describe, it, expect } from 'vitest';
import { startCashWallet } from '../src/cashWallet';

describe('startCashWallet', () => {
  const everyday = [
    { id: 'bank', isDefault: true },
    { id: 'momo', isDefault: false },
  ];
  const start = (
    amount: number,
    cash: number,
    lastUsedId: string | null = null,
    list = everyday,
  ) => startCashWallet({ amount, own: { id: 'fm', cash }, everyday: list, lastUsedId });

  it('uses own cash when it covers the amount', () => {
    expect(start(2_000_000, 5_000_000)).toBeNull();
    expect(start(5_000_000, 5_000_000)).toBeNull();
  });

  it('moves to default everyday wallet when own cash is short', () => {
    expect(start(6_000_000, 5_000_000)).toBe('bank');
  });

  it('prefers lastUsedId when it is an active everyday wallet', () => {
    expect(start(6_000_000, 5_000_000, 'momo')).toBe('momo');
  });

  it('falls back to default everyday wallet when lastUsedId is not in the list', () => {
    expect(start(6_000_000, 5_000_000, 'closed')).toBe('bank');
  });

  it('handles zero amount based on whether own wallet has cash', () => {
    expect(start(0, 0)).toBe('bank');
    expect(start(0, 5_000_000)).toBeNull();
  });

  it('stays on own cash when there are no everyday wallets', () => {
    expect(start(6_000_000, 0, null, [])).toBeNull();
  });

  it('falls back to the first everyday wallet when none is marked default', () => {
    expect(
      start(6_000_000, 0, null, [
        { id: 'momo', isDefault: false },
        { id: 'zalopay', isDefault: false },
      ]),
    ).toBe('momo');
  });
});
