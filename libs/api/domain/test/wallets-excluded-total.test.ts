import { describe, expect, it } from 'vitest';
import type { CalcEntry, Holding } from '@cc/core';
import { vndTotal, vndTotalFromCache, type TotalCalcWallet } from '../src/wallets';

function makeWallet(
  overrides: Partial<TotalCalcWallet> & Pick<TotalCalcWallet, 'id' | 'currency'>,
): TotalCalcWallet {
  const defaultCost =
    overrides.currency === 'VND'
      ? null
      : (overrides.startAmount ?? 0) === 0
        ? null
        : 0;
  return {
    startAmount: 0,
    startDate: '2026-11-01',
    startCostVnd: defaultCost,
    archived: false,
    excludeFromReports: false,
    ...overrides,
  };
}

describe('vndTotal and vndTotalFromCache — excluded wallets', () => {
  it('leaves an excluded VND wallet out of totalVnd and perCurrency, and includes it when switched off again', () => {
    const normal = makeWallet({ id: 'w-normal', currency: 'VND', startAmount: 5_000_000 });
    const excluded = makeWallet({
      id: 'w-excl',
      currency: 'VND',
      startAmount: 2_000_000,
      excludeFromReports: true,
    });

    const whenExcluded = vndTotal([normal, excluded], []);
    expect(whenExcluded).toEqual({
      totalVnd: 5_000_000,
      approximate: false,
      perCurrency: [{ currency: 'VND', balance: 5_000_000 }],
      unratedWalletIds: [],
    });

    const whenIncludedAgain = vndTotal(
      [normal, { ...excluded, excludeFromReports: false }],
      [],
    );
    expect(whenIncludedAgain).toEqual({
      totalVnd: 7_000_000,
      approximate: false,
      perCurrency: [{ currency: 'VND', balance: 7_000_000 }],
      unratedWalletIds: [],
    });
  });

  it('leaves an excluded investment wallet out of cashVnd and totalVnd (including holdings), and restores both when switched off', () => {
    const normal = makeWallet({ id: 'w-day', currency: 'VND', startAmount: 2_000_000 });
    const excludedInv = makeWallet({
      id: 'w-inv',
      currency: 'VND',
      startAmount: 5_000_000,
      excludeFromReports: true,
    });
    const buyEntry: CalcEntry = {
      id: 'e-buy-1',
      walletId: 'w-inv',
      type: 'buy',
      amount: 3_000_000,
      date: '2026-11-02',
      time: null,
      createdAt: '2026-11-02T00:00:00.000Z',
      transferId: null,
      assetId: 'a-etf',
      quantity: 100,
      excludeFromReports: false,
    };

    const whenExcluded = vndTotal([normal, excludedInv], [buyEntry]);
    expect(whenExcluded.totalVnd).toBe(2_000_000);
    expect(whenExcluded.cashVnd).toBeUndefined();
    expect(whenExcluded.perCurrency).toEqual([{ currency: 'VND', balance: 2_000_000 }]);

    const whenIncludedAgain = vndTotal(
      [normal, { ...excludedInv, excludeFromReports: false }],
      [buyEntry],
    );
    expect(whenIncludedAgain.totalVnd).toBe(7_000_000);
    expect(whenIncludedAgain.cashVnd).toBe(4_000_000);
    expect(whenIncludedAgain.perCurrency).toEqual([{ currency: 'VND', balance: 4_000_000 }]);
  });

  it('leaves an excluded foreign wallet out of perCurrency, approximate, and unratedWalletIds', () => {
    const normal = makeWallet({ id: 'w-vnd', currency: 'VND', startAmount: 1_000_000 });
    const excludedUsd = makeWallet({
      id: 'w-usd',
      currency: 'USD',
      startAmount: 10_000,
      startCostVnd: 2_500_000,
      excludeFromReports: true,
    });
    const excludedUsdtUnrated = makeWallet({
      id: 'w-usdt',
      currency: 'USDT',
      startAmount: 0,
      startCostVnd: null,
      excludeFromReports: true,
    });
    const usdtIncome: CalcEntry = {
      id: 'e-usdt-in',
      walletId: 'w-usdt',
      type: 'income',
      amount: 50_000,
      date: '2026-11-02',
      time: null,
      createdAt: '2026-11-02T00:00:00.000Z',
      transferId: null,
      excludeFromReports: false,
    };

    const whenExcluded = vndTotal([normal, excludedUsd, excludedUsdtUnrated], [usdtIncome]);
    expect(whenExcluded).toEqual({
      totalVnd: 1_000_000,
      approximate: false,
      perCurrency: [{ currency: 'VND', balance: 1_000_000 }],
      unratedWalletIds: [],
    });

    const whenIncludedAgain = vndTotal(
      [
        normal,
        { ...excludedUsd, excludeFromReports: false },
        { ...excludedUsdtUnrated, excludeFromReports: false },
      ],
      [usdtIncome],
    );
    expect(whenIncludedAgain.totalVnd).toBe(3_500_000);
    expect(whenIncludedAgain.approximate).toBe(true);
    expect(whenIncludedAgain.unratedWalletIds).toEqual(['w-usdt']);
    expect(whenIncludedAgain.perCurrency).toEqual([
      { currency: 'VND', balance: 1_000_000 },
      { currency: 'USD', balance: 10_000 },
      { currency: 'USDT', balance: 50_000 },
    ]);
  });

  it('keeps archived wallets excluded alongside excluded wallets in vndTotalFromCache', () => {
    const normal = makeWallet({ id: 'w-normal', currency: 'VND', startAmount: 1_000_000 });
    const excluded = makeWallet({
      id: 'w-excl',
      currency: 'VND',
      startAmount: 2_000_000,
      excludeFromReports: true,
    });
    const archived = makeWallet({
      id: 'w-arch',
      currency: 'VND',
      startAmount: 3_000_000,
      archived: true,
    });

    const balances = new Map<string, number>([
      ['w-normal', 1_000_000],
      ['w-excl', 2_000_000],
      ['w-arch', 3_000_000],
    ]);
    const vndValues = new Map<string, number | null>([
      ['w-normal', 1_000_000],
      ['w-excl', 2_000_000],
      ['w-arch', 3_000_000],
    ]);
    const holdings = new Map<string, Holding[]>();

    const whenExcluded = vndTotalFromCache(
      [normal, excluded, archived],
      balances,
      vndValues,
      vndValues,
      holdings,
    );
    expect(whenExcluded.totalVnd).toBe(1_000_000);
    expect(whenExcluded.perCurrency).toEqual([{ currency: 'VND', balance: 1_000_000 }]);

    const whenIncludedAgain = vndTotalFromCache(
      [normal, { ...excluded, excludeFromReports: false }, archived],
      balances,
      vndValues,
      vndValues,
      holdings,
    );
    expect(whenIncludedAgain.totalVnd).toBe(3_000_000);
    expect(whenIncludedAgain.perCurrency).toEqual([{ currency: 'VND', balance: 3_000_000 }]);
  });

  it('still replays transfer cost basis from an excluded VND wallet into a normal USDT wallet', () => {
    const excludedVnd = makeWallet({
      id: 'w-excl-vnd',
      currency: 'VND',
      startAmount: 1_000_000,
      excludeFromReports: true,
    });
    const normalUsdt = makeWallet({
      id: 'w-normal-usdt',
      currency: 'USDT',
      startAmount: 0,
      startCostVnd: null,
    });
    const entries: CalcEntry[] = [
      {
        id: 'e-out',
        walletId: 'w-excl-vnd',
        type: 'transfer_out',
        amount: 250_000,
        date: '2026-11-02',
        time: null,
        createdAt: '2026-11-02T00:00:00.000Z',
        transferId: 't-1',
        excludeFromReports: true,
      },
      {
        id: 'e-in',
        walletId: 'w-normal-usdt',
        type: 'transfer_in',
        amount: 1_000,
        date: '2026-11-02',
        time: null,
        createdAt: '2026-11-02T00:00:00.000Z',
        transferId: 't-1',
        excludeFromReports: true,
      },
    ];

    const result = vndTotal([excludedVnd, normalUsdt], entries);
    expect(result.totalVnd).toBe(250_000);
    expect(result.approximate).toBe(true);
    expect(result.unratedWalletIds).toEqual([]);
    expect(result.perCurrency).toEqual([{ currency: 'USDT', balance: 1_000 }]);
  });
});
