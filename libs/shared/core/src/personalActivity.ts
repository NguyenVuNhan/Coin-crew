import { formatMoneyCode, type CurrencyCode } from './currency';
import type { PersonalEntryType } from './wallets';

export type PersonalActivityAction =
  | 'entry_added'
  | 'entry_edited'
  | 'entry_deleted'
  | 'entry_restored'
  | 'batch_added'
  | 'batch_undone'
  | 'entry_auto_added';

export type PersonalActivityOrigin =
  | 'manual'
  | 'inbox'
  | 'import'
  | 'recurring'
  | 'allocation'
  | 'loan'
  | 'deposit'
  | 'other';

export type ActivityFilter = 'all' | 'book' | 'group' | 'mine';

export interface EntrySnapshot {
  type: PersonalEntryType;
  amount: number;
  currency: CurrencyCode;
  note: string | null;
  date: string;
  time: string | null;
  walletName: string;
  counterpartWalletName: string | null; // transfer
  categoryName: string | null;
  tags: string[];
  assetName: string | null;
  quantity: number | null;
}

export type EntryChangeField =
  | 'amount'
  | 'wallet'
  | 'counterpartWallet'
  | 'cashWallet' // who pays for, or receives the money from, a direct buy, sale or deposit
  | 'category'
  | 'date'
  | 'time'
  | 'note'
  | 'type'
  | 'tags'
  | 'quantity';

export interface EntryChange {
  field: EntryChangeField;
  from: string | null;
  to: string | null;
}

export interface BatchSnapshot {
  count: number;
  totals: { currency: CurrencyCode; amount: number }[];
  preview: { transactionId: string; note: string | null; amount: number; currency: CurrencyCode }[]; // ≤ 20
  label: string | null;
}

export interface PersonalActivityDetails {
  entry?: EntrySnapshot;
  changes?: EntryChange[];
  batch?: BatchSnapshot;
}

function sameStringList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function entryChanges(before: EntrySnapshot, after: EntrySnapshot): EntryChange[] {
  const changes: EntryChange[] = [];

  if (before.amount !== after.amount || before.currency !== after.currency) {
    changes.push({
      field: 'amount',
      from: formatMoneyCode(before.amount, before.currency),
      to: formatMoneyCode(after.amount, after.currency),
    });
  }
  if (before.walletName !== after.walletName) {
    changes.push({
      field: 'wallet',
      from: before.walletName,
      to: after.walletName,
    });
  }
  if (before.counterpartWalletName !== after.counterpartWalletName) {
    changes.push({
      field: 'counterpartWallet',
      from: before.counterpartWalletName,
      to: after.counterpartWalletName,
    });
  }
  if (before.categoryName !== after.categoryName) {
    changes.push({
      field: 'category',
      from: before.categoryName,
      to: after.categoryName,
    });
  }
  if (before.date !== after.date) {
    changes.push({
      field: 'date',
      from: before.date,
      to: after.date,
    });
  }
  if (before.time !== after.time) {
    changes.push({
      field: 'time',
      from: before.time,
      to: after.time,
    });
  }
  if (before.note !== after.note) {
    changes.push({
      field: 'note',
      from: before.note,
      to: after.note,
    });
  }
  if (before.type !== after.type) {
    changes.push({
      field: 'type',
      from: before.type,
      to: after.type,
    });
  }

  const beforeTags = [...before.tags].sort();
  const afterTags = [...after.tags].sort();
  if (!sameStringList(beforeTags, afterTags)) {
    changes.push({
      field: 'tags',
      from: beforeTags.length > 0 ? beforeTags.join(', ') : null,
      to: afterTags.length > 0 ? afterTags.join(', ') : null,
    });
  }

  if (before.quantity !== after.quantity) {
    changes.push({
      field: 'quantity',
      from: before.quantity === null ? null : String(before.quantity),
      to: after.quantity === null ? null : String(after.quantity),
    });
  }

  return changes;
}
