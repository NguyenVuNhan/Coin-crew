import type { PersonKey } from '@cc/core';
import type { DupCandidate } from '@cc/core';
import type { ImportView } from '../api-types';
import type { BankGap } from './lines';

export type LineState = 'matched' | 'waiting' | 'different_date' | 'different_wallet' | 'unsure' | 'missing';

export type BankDoubt = 'amount' | 'direction' | 'moment' | 'account' | 'overlap' | 'partial';

export interface BankLineInput {
  refKey: string;
  kind: 'account' | 'card';
  last4: string | null;
  date: string;
  time: string;
  direction: 'in' | 'out' | null;
  amount: number;
  currency: string;
  code: string | null;
  words: string;
  doubts: BankDoubt[];
}

export interface BankCandidate extends DupCandidate { // `at` in +07:00
  title: string | null;
  categoryId: string | null;
  walletName: string | null;
  group: { tripId: string; name: string; share: number } | null;
  editable: boolean; // an expense or income not tied to a loan or deposit
}

export interface SavedGap extends BankGap { accepted: boolean }

export interface SavedDifferenceReason {
  kind: 'gap' | 'missing' | 'wallet' | 'unexplained';
  amount: number;
}

export interface SavedDifference {
  last4: string;
  at: string;
  amount: number;
  unexplained: number;
  reasons?: SavedDifferenceReason[];
}

export interface CheckedLine extends BankLineInput {
  id: string;
  walletId: string | null;
  state: LineState;
  match: BankCandidate | null;
  options: BankCandidate[];
  added: boolean; // its entry was made by this import
  corrected: boolean; // its entry is an earlier one that this import rewrote
  usual: { categoryId: string; count: number } | null; // shop memory, card payments only
  before: { title: string } | null; // money in: what the same sender was last time
  nearby: { title: string; time: string }[]; // entries within 3 hours that day, at most 3
  /** Paid-back group payments recorded for this line that are not linked to a wallet yet. */
  unlinkedPayments?: string[];
}

/** An entry the import made, as it is now. Sent once the bank lines are removed; no bank words. */
export interface CheckEntry {
  transactionId: string;
  date: string;
  time: string | null;
  amount: number;
  currency: string;
  direction: 'in' | 'out';
  title: string | null;
}

/** "Checked up to" for each of the person's wallets, over all their kept checks. */
export interface CheckedUpToResponse { marks: { walletId: string; at: string }[] }

export interface BankCheckView {
  import: ImportView;
  lines: CheckedLine[];
  gaps: SavedGap[];
  differences: SavedDifference[];
  unreadCards: number;
  unknownPictures: number;
  checkedUpTo: { walletId: string; at: string }[];
  keptUntil: string;
  removed: boolean;
  revision?: string; // changes only when pictures are added
  latestEntryDate?: string | null;
  entries?: CheckEntry[]; // only when removed
  allowance: { userLeft: number; appLeft: number };
}

export interface BankLinesInput {
  lines: BankLineInput[];
  gaps: BankGap[];
  unreadCards: number;
  unknownPictures: number;
  complete: boolean;
  last: boolean;
  baseRevision?: string; // the revision `complete` was worked out from
}

export type BankDecision =
  | { action: 'same' | 'not_same' | 'keep_mine'; lineId: string; matchKind: DupCandidate['kind']; matchId: string }
  | { action: 'amount'; lineId: string; amount: number }
  | { action: 'direction'; lineId: string; direction: 'in' | 'out' }
  | { action: 'moment'; lineId: string; date: string; time: string }
  | { action: 'account'; lineId: string; last4: string }
  | { action: 'overlap'; lineId: string; keep: boolean } // true: a separate payment; false: drop the copy
  | { action: 'partial'; lineId: string; keep: boolean } // a notification only partly read: keep it, or remove it
  | { action: 'wallet'; last4: string; walletId: string }
  | { action: 'accept_gap'; gapId: string };

export interface BankSaveInput {
  rows: { lineId: string; walletId: string | null; categoryId: string | null; toUpdate: boolean }[];
}

export interface BankSaveResult { rows: { lineId: string; itemId: string; state: 'added' | 'waiting' | 'done' }[] }

export interface ToUpdateItem {
  transactionId: string;
  type: 'expense' | 'income';
  amount: number;
  currency: string;
  date: string;
  time: string | null;
  walletId: string;
  bankWords: string | null;
  last4?: string | null;
  keptUntil?: string | null;
}
export interface BankCorrectInput { lineId: string; use: 'date' | 'wallet' }
export interface BankPaidBackInput { lineId: string; personKey: PersonKey; tripId: string | null }
export interface ImportGroupPayment {
  tripId: string;
  paymentId: string;
  personName: string;
  amount: number;
  open: boolean; // still confirmed
  tripName: string; // empty when the group can't be read any more
}
