import { type CurrencyCode } from './currency';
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
