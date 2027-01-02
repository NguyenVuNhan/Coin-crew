import type { Rect } from './types';

export type AmountDoubt = 'certainty' | 'readings' | 'balance';

export type LineDoubt = AmountDoubt | 'direction' | 'moment' | 'account' | 'overlap' | 'incomplete' | 'balanceConflict';

export interface Sighting { picture: number; card: Rect; amount: Rect }

export interface BankLine {
  id: string; // `${picture}:${index}`, unique in one import
  bank: 'VCB';
  kind: 'account' | 'card';
  last4: string | null;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM:SS
  direction: 'in' | 'out' | null;
  amount: number; // whole smallest units
  currency: string;
  balanceAfter: number | null; // stays on the device
  code: string | null; // account numbers of this card masked
  words: string; // cleaned, before display limits
  certainty: number; // minimum on the device
  unsafeToMerge?: boolean; // A decline or spliced message cannot be repaired by another sighting.
  cut: boolean; // incomplete at a picture edge
  doubts: LineDoubt[];
  seen: Sighting[];
}

export interface UnreadCard extends Rect {
  kind?: BankLine['kind'];
  reason?: 'anchor' | 'account' | 'purchase' | 'card-ending' | 'gap' | 'wrap' | 'amount' | 'moment';
  last4?: string;
  date?: string;
  time?: string;
  exactTime?: string;
  amount?: number;
  direction?: 'in' | 'out';
  words?: string;
}

export interface PictureLines { picture: number; identity?: string; known: boolean; lines: BankLine[]; unread: UnreadCard[] } // top to bottom

export interface BankGap {
  id: string;
  last4: string | null;
  from: string; // YYYY-MM-DDTHH:MM:SS
  to: string; // YYYY-MM-DDTHH:MM:SS
  amount: number;
  hint: boolean;
}
