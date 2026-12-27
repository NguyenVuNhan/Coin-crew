import { addDaysUtc } from '@cc/core';

export interface LinkedSaving {
  id: string;
  walletId: string;
  amount: number;
  startDate: string;
  /** Another wallet paid for it. */
  paidFromOther: boolean;
  /** Principal plus the interest really credited; null while active. */
  returned: { amount: number; date: string } | null;
}
export interface LoanSavingsInput {
  /** Every saving linked to this loan, active and ended. */
  savings: readonly LinkedSaving[];
  /** This loan's payments from a wallet. */
  payments: readonly { walletId: string; date: string; amount: number }[];
  /** Today's balance per wallet. A wallet not listed counts as 0. */
  balances: ReadonlyMap<string, number>;
  today: string;
}
export interface ReturnedSaving { depositId: string; walletId: string; amount: number; returnedOn: string }
export const RETURNED_DAYS = 31;

type SavingsEvent = { date: string; id: string; walletId: string; amount: number } & (
  | { kind: 'return' | 'payment' }
  | { kind: 'opening'; paidFromOther: boolean }
);

const order = { return: 0, payment: 1, opening: 2 };

export function loanSavings(input: LoanSavingsInput): { newThisMonth: number; returned: ReturnedSaving[] } {
  const { today, savings, payments, balances } = input;
  const events: SavingsEvent[] = payments.map(payment => ({ ...payment, kind: 'payment', id: '' }));
  for (const { id, walletId, amount, startDate, paidFromOther, returned } of savings) {
    events.push({ kind: 'opening', id, walletId, amount, date: startDate, paidFromOther });
    if (returned) events.push({ kind: 'return', id, walletId, ...returned });
  }
  events.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]
    || a.id.localeCompare(b.id));

  const lots: ReturnedSaving[] = [];
  const byWallet = new Map<string, ReturnedSaving[]>();
  const fresh = new Map<string, number>();
  for (const event of events) {
    const { date, id, walletId, amount } = event;
    if (date > today) break;
    const queue = byWallet.get(walletId) ?? [];
    if (event.kind === 'return') {
      const lot = { depositId: id, walletId, amount, returnedOn: date };
      lots.push(lot);
      queue.push(lot);
      byWallet.set(walletId, queue);
      continue;
    }

    let remaining = amount;
    if (event.kind === 'payment' || (event.kind === 'opening' && !event.paidFromOther)) {
      const cutoff = addDaysUtc(date, -RETURNED_DAYS);
      for (const lot of [...queue]) {
        if (remaining <= 0) break;
        // Closed on the day it opened: its own money cannot have paid for it.
        if (lot.depositId === id) continue;
        if (lot.returnedOn >= cutoff) {
          const used = Math.min(remaining, lot.amount);
          remaining -= used;
          lot.amount -= used;
          if (lot.amount > 0) break;
        }
        queue.splice(queue.indexOf(lot), 1);
      }
    }
    if (event.kind === 'opening' && date.startsWith(today.slice(0, 7))) fresh.set(id, remaining);
  }

  // Unused returns cancel only their own new contribution, before balance caps.
  let newThisMonth = 0;
  for (const amount of fresh.values()) newThisMonth += amount;
  const returned: ReturnedSaving[] = [];
  const available = new Map(balances);
  const cutoff = addDaysUtc(today, -RETURNED_DAYS);
  for (const lot of lots.sort((a, b) => b.returnedOn.localeCompare(a.returnedOn))) {
    newThisMonth -= Math.min(lot.amount, fresh.get(lot.depositId) ?? 0);
    if (lot.returnedOn < cutoff) continue;
    const balance = available.get(lot.walletId) ?? 0;
    const amount = Math.min(balance, lot.amount);
    if (amount <= 0) continue;
    returned.push({ ...lot, amount });
    available.set(lot.walletId, balance - amount);
  }
  return { newThisMonth: Math.max(0, newThisMonth), returned };
}
