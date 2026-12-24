import { describe, it, expect } from 'vitest';
import { replayWallets } from '../src/wallets';
import {
  type CalcEntry,
  type CalcWallet,
  type PersonalEntryType,
  replayEntryVndAmounts,
  type WalletRate,
} from '@cc/core';

let nextId = 1;

function wallet(
  overrides: Partial<CalcWallet> & Pick<CalcWallet, 'id' | 'currency'>,
): CalcWallet {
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
    ...overrides,
  };
}

function entry(
  walletId: string,
  type: PersonalEntryType,
  amount: number,
  date: string,
  overrides?: Partial<CalcEntry>,
): CalcEntry {
  const id = `wr${nextId++}`;
  return {
    id,
    walletId,
    type,
    amount,
    date,
    time: null,
    createdAt: `${date}T00:00:00Z`,
    transferId: null,
    excludeFromReports: false,
    ...overrides,
  };
}

function transfer(
  id: string,
  fromWalletId: string,
  amountSent: number,
  toWalletId: string,
  amountReceived: number,
  date: string,
): [CalcEntry, CalcEntry] {
  return [
    {
      id: `${id}-out`,
      walletId: fromWalletId,
      type: 'transfer_out',
      amount: amountSent,
      date,
      time: null,
      createdAt: `${date}T00:00:00Z`,
      transferId: id,
      excludeFromReports: true,
    },
    {
      id: `${id}-in`,
      walletId: toWalletId,
      type: 'transfer_in',
      amount: amountReceived,
      date,
      time: null,
      createdAt: `${date}T00:00:00Z`,
      transferId: id,
      excludeFromReports: true,
    },
  ];
}

describe('wallets rate replay', () => {
  it('no rates → identical output to replayWallets(w, e)', () => {
    const bank = wallet({ id: 'b', currency: 'VND', startAmount: 50_000_000 });
    const usdt = wallet({ id: 'x', currency: 'USDT', startAmount: 0, startCostVnd: null });
    const usd = wallet({ id: 'u', currency: 'USD', startAmount: 100_000, startCostVnd: 25_000_000 });
    const unrated = wallet({ id: 'z', currency: 'USDT', startAmount: 50_000, startCostVnd: null });
    const wallets = [bank, usdt, usd, unrated];
    const entries: CalcEntry[] = [
      ...transfer('t1', 'b', 25_000_000, 'x', 100_000, '2026-11-10'),
      ...transfer('t2', 'b', 13_000_000, 'x', 50_000, '2026-11-12'),
      entry('x', 'buy', 30_000, '2026-11-13', { assetId: 'btc', quantity: 100 }),
      entry('u', 'expense', 20_000, '2026-11-14'),
      entry('z', 'income', 10_000, '2026-11-15'),
    ];

    const baseline = replayWallets(wallets, entries);
    expect(replayWallets(wallets, entries, undefined)).toEqual(baseline);
    expect(replayWallets(wallets, entries, {})).toEqual(baseline);
    expect(replayWallets(wallets, entries, { rates: [] })).toEqual(baseline);
  });

  it('USDT wallet start 1250, no startCostVnd, rate {1250 → 32_500_000} → vndValue 32_500_000', () => {
    const usdt = wallet({
      id: 'x',
      currency: 'USDT',
      startAmount: 1250,
      startCostVnd: null,
    });
    const rates: WalletRate[] = [
      { walletId: 'x', forAmount: 1250, vndAmount: 32_500_000, setOn: '2026-11-29' },
    ];

    expect(replayWallets([usdt], []).vndValues.get('x')).toBeNull();

    const res = replayWallets([usdt], [], { rates });
    expect(res.vndValues.get('x')).toBe(32_500_000);
    expect(res.cashVndValues.get('x')).toBe(32_500_000);

    const entryRes = replayEntryVndAmounts([usdt], [], { rates });
    expect(entryRes.unratedWalletIds.has('x')).toBe(false);
  });

  it('transfer in after setOn keeps averaging', () => {
    const bank = wallet({ id: 'b', currency: 'VND', startAmount: 50_000_000 });
    const usdt = wallet({
      id: 'x',
      currency: 'USDT',
      startAmount: 1250,
      startCostVnd: null,
    });
    const rates: WalletRate[] = [
      { walletId: 'x', forAmount: 1250, vndAmount: 32_500_000, setOn: '2026-11-10' },
    ];
    // At setOn 2026-11-10: 1250 USDT = 32_500_000 VND (26,000/USDT)
    // On 2026-11-15: transfer 21_500_000 VND → 750 USDT => total 2000 USDT = 54_000_000 VND (avg 27,000/USDT)
    // On 2026-11-20: spend 500 USDT => removes 13_500_000 VND => 1500 USDT = 40_500_000 VND
    const entries: CalcEntry[] = [
      ...transfer('t1', 'b', 21_500_000, 'x', 750, '2026-11-15'),
      entry('x', 'expense', 500, '2026-11-20'),
    ];

    const res = replayWallets([bank, usdt], entries, { rates });
    expect(res.vndValues.get('x')).toBe(40_500_000);
    expect(res.cashVndValues.get('x')).toBe(40_500_000);
  });

  it('rates a 0-start wallet funded by income before setOn and backfills entryVnd', () => {
    const usdt = wallet({ id: 'x', currency: 'USDT', startAmount: 0, startCostVnd: null });
    const inc = entry('x', 'income', 1000, '2026-11-05');
    const rates: WalletRate[] = [
      { walletId: 'x', forAmount: 1000, vndAmount: 26_000_000, setOn: '2026-11-10' },
    ];

    const res = replayWallets([usdt], [inc], { rates });
    expect(res.vndValues.get('x')).toBe(26_000_000);

    const entryRes = replayEntryVndAmounts([usdt], [inc], { rates });
    expect(entryRes.entryVnd.get(inc.id)).toBe(26_000_000);
    expect(entryRes.unratedWalletIds.size).toBe(0);
  });

  it('ignores rate if wallet was already rated before setOn', () => {
    const usdt = wallet({ id: 'x', currency: 'USDT', startAmount: 1000, startCostVnd: 25_000_000 });
    const rates: WalletRate[] = [
      { walletId: 'x', forAmount: 1000, vndAmount: 30_000_000, setOn: '2026-11-10' },
    ];

    const res = replayWallets([usdt], [], { rates });
    expect(res.vndValues.get('x')).toBe(25_000_000);
  });
});
