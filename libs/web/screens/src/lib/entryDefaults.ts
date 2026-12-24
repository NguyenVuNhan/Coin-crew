import { CURRENCIES, formatMoney, type CategoryView, type CurrencyCode, type WalletDetailView } from '@cc/core';
import { readLastWallet } from '@cc/web-data-access/personalMoney';
import { remembersAsLast } from '../screens/entry/walletForm';

export type FormEntryType = 'expense' | 'income';

export type TabValue = FormEntryType | 'transfer';

export function isLoanLinkCategory(c: CategoryView): boolean {
  return (
    c.systemKey === 'lend' ||
    c.systemKey === 'borrow' ||
    c.id.endsWith(':lend') ||
    c.id.endsWith(':borrow')
  );
}

export function parseInitialType(
  rawType: string | null,
  rawTile: string | null,
): {
  tab: TabValue;
  type: FormEntryType;
  transfer: boolean;
  trade: boolean;
} {
  if (rawTile === 'buy') {
    return { tab: 'expense', type: 'expense', transfer: false, trade: true };
  }
  if (rawTile === 'sell') {
    return { tab: 'income', type: 'income', transfer: false, trade: true };
  }
  if (rawType === 'income') {
    return { tab: 'income', type: 'income', transfer: false, trade: false };
  }
  if (rawType === 'transfer') {
    return { tab: 'transfer', type: 'expense', transfer: true, trade: false };
  }
  return { tab: 'expense', type: 'expense', transfer: false, trade: false };
}

export function nowDatetimeLocal(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

export function formatImpliedRate(
  fromCur: CurrencyCode,
  toCur: CurrencyCode,
  sentMinor: number,
  receivedMinor: number,
): string {
  const sentMajor = sentMinor / 10 ** CURRENCIES[fromCur].decimals;
  const recMajor = receivedMinor / 10 ** CURRENCIES[toCur].decimals;
  if (sentMajor <= 0 || recMajor <= 0) return '';

  if (fromCur === 'VND' && toCur !== 'VND') {
    const vndPerUnit = Math.round(sentMajor / recMajor);
    return `1 ${toCur} ≈ ${formatMoney(vndPerUnit, 'VND')}`;
  }
  if (toCur === 'VND' && fromCur !== 'VND') {
    const vndPerUnit = Math.round(recMajor / sentMajor);
    return `1 ${fromCur} ≈ ${formatMoney(vndPerUnit, 'VND')}`;
  }
  const ratio = recMajor / sentMajor;
  return `1 ${fromCur} ≈ ${ratio.toLocaleString('vi-VN', { maximumFractionDigits: 4 })} ${toCur}`;
}

export function pickDefaultWallet(activeWallets: WalletDetailView[]): string {
  const lastId = readLastWallet();
  const last = lastId ? activeWallets.find((w) => w.id === lastId) : undefined;
  if (last && remembersAsLast(last.kind)) {
    return last.id;
  }
  const defaultRemembered = activeWallets.find((w) => w.isDefault && remembersAsLast(w.kind));
  if (defaultRemembered) return defaultRemembered.id;
  const firstRemembered = activeWallets.find((w) => remembersAsLast(w.kind));
  if (firstRemembered) return firstRemembered.id;
  return (activeWallets.find((w) => w.isDefault) ?? activeWallets[0])?.id ?? '';
}
