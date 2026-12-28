import {
  type CalcEntry,
  type CalcWallet,
  compareEntries,
  type CountedRow,
  CURRENCY_CODES,
  type CurrencyCode,
  type Holding,
  isBeforeStart,
  replayWalletsInternal,
  walletBalance,
  type WalletRate,
} from '@cc/core';

export function replayWallets(
  wallets: CalcWallet[],
  entries: CalcEntry[],
  opts?: { rates?: WalletRate[] },
): {
  vndValues: Map<string, number | null>;
  cashVndValues: Map<string, number | null>;
  holdingsByWallet: Map<string, Holding[]>;
} {
  return replayWalletsInternal(wallets, entries, opts);
}

export function walletHoldings(
  wallet: CalcWallet,
  entries: CalcEntry[],
  allWallets?: CalcWallet[],
): Holding[] {
  return replayWallets(allWallets ?? [wallet], entries).holdingsByWallet.get(wallet.id) ?? [];
}

export function findOversell(
  wallet: CalcWallet,
  entries: CalcEntry[],
): { assetId: string; date: string } | null {
  const trades = entries
    .filter(
      (e) =>
        e.walletId === wallet.id &&
        !isBeforeStart(e, wallet) &&
        (e.type === 'buy' || e.type === 'sell'),
    )
    .sort(compareEntries);

  const held = new Map<string, number>();
  for (const e of trades) {
    if (!e.assetId || !e.quantity || e.quantity <= 0) continue;
    const cur = held.get(e.assetId) ?? 0;
    if (e.type === 'buy') {
      held.set(e.assetId, cur + e.quantity);
    } else {
      if (e.quantity > cur) {
        return { assetId: e.assetId, date: e.date };
      }
      held.set(e.assetId, cur - e.quantity);
    }
  }
  return null;
}

export function walletVndValues(
  wallets: CalcWallet[],
  entries: CalcEntry[],
): Map<string, number | null> {
  return replayWallets(wallets, entries).vndValues;
}

export interface VndTotal {
  totalVnd: number;
  cashVnd?: number;
  approximate: boolean;
  perCurrency: { currency: CurrencyCode; balance: number }[];
  unratedWalletIds: string[];
}

export type TotalCalcWallet = CalcWallet & { excludeFromReports?: boolean };

export function vndTotalFromCache(
  wallets: TotalCalcWallet[],
  walletBalances: Map<string, number>,
  vndValues: Map<string, number | null>,
  cashVndValues: Map<string, number | null>,
  holdingsByWallet: Map<string, Holding[]>,
): VndTotal {
  let totalVnd = 0;
  let cashVnd = 0;
  let approximate = false;
  const unratedWalletIds: string[] = [];
  const currencyBalances = new Map<CurrencyCode, number>();

  for (const w of wallets) {
    if (w.archived || w.excludeFromReports) continue;
    const bal = walletBalances.get(w.id) ?? w.startAmount;
    currencyBalances.set(w.currency, (currencyBalances.get(w.currency) ?? 0) + bal);

    const hasHoldings = (holdingsByWallet.get(w.id)?.length ?? 0) > 0;
    if (w.currency !== 'VND' && (bal !== 0 || hasHoldings)) {
      approximate = true;
    }

    const vndVal = vndValues.get(w.id) ?? null;
    if (vndVal === null) {
      unratedWalletIds.push(w.id);
    } else {
      totalVnd += vndVal;
    }

    const cashVal = cashVndValues.get(w.id) ?? null;
    if (cashVal !== null) {
      cashVnd += cashVal;
    }
  }

  const perCurrency: { currency: CurrencyCode; balance: number }[] = [];
  for (const code of CURRENCY_CODES) {
    const bal = currencyBalances.get(code);
    if (bal !== undefined) {
      perCurrency.push({ currency: code, balance: bal });
    }
  }

  return {
    totalVnd,
    ...(cashVnd !== totalVnd ? { cashVnd } : {}),
    approximate,
    perCurrency,
    unratedWalletIds,
  };
}

export function vndTotal(wallets: TotalCalcWallet[], entries: CalcEntry[]): VndTotal {
  const { vndValues, cashVndValues, holdingsByWallet } = replayWallets(wallets, entries);
  const walletBalances = new Map<string, number>();
  for (const w of wallets) {
    if (w.archived || w.excludeFromReports) continue;
    walletBalances.set(w.id, walletBalance(w, entries));
  }
  return vndTotalFromCache(wallets, walletBalances, vndValues, cashVndValues, holdingsByWallet);
} // − for money out

export function sumCounted(
  rows: CountedRow[],
): { currency: CurrencyCode; spent: number; income: number }[] {
  const map = new Map<CurrencyCode, { spent: number; income: number }>();

  for (const row of rows) {
    if (!row.counted) continue;
    let acc = map.get(row.currency);
    if (!acc) {
      acc = { spent: 0, income: 0 };
      map.set(row.currency, acc);
    }
    if (row.signedAmount < 0) {
      acc.spent += -row.signedAmount;
    } else if (row.signedAmount > 0) {
      acc.income += row.signedAmount;
    }
  }

  const result: { currency: CurrencyCode; spent: number; income: number }[] = [];
  for (const code of CURRENCY_CODES) {
    const acc = map.get(code);
    if (acc && (acc.spent !== 0 || acc.income !== 0)) {
      result.push({ currency: code, spent: acc.spent, income: acc.income });
    }
  }

  return result;
}
