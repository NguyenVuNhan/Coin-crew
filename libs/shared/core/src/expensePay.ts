import type { PaymentView } from './api-types';
export { canRevisePayment } from './permissions';

export function linkedPaid(payments: PaymentView[], expenseRootId: string, fromId: string): number {
  let sum = 0;
  for (const p of payments) {
    if (p.expenseId !== expenseRootId || p.fromId !== fromId) continue;
    if (p.notArrived) continue;
    if (p.status !== 'says_paid' && p.status !== 'confirmed') continue;
    sum += p.amountConfirmed ?? p.amountClaimed;
  }
  return sum;
}

export function expenseRemaining(share: number, paid: number, pairOwed: number): number {
  return Math.max(0, Math.min(share - paid, pairOwed));
}
