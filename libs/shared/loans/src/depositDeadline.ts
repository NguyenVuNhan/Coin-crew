import type { LoanOverview } from '@cc/core';
import { planReadiness } from './loanReadiness';

export interface LoanDepositDeadlineInput {
  overview: Pick<LoanOverview, 'holdingsByWallet' | 'returnedSavings' | 'obligations'
    | 'outstandingPrincipal' | 'monthlyTarget' | 'freshContributions'>;
  today: string;
  startDate: string;
  walletId: string;
  /** Cash this saving takes from its own wallet; 0 when another wallet pays. */
  ownCashUsed: number;
  /** When editing, the saved version to leave out. */
  replacesDepositId?: string;
}
/** Date of the first yearly bill that needs this saving, or null when all are covered. */
export function loanDepositDeadline(input: LoanDepositDeadlineInput): string | null {
  const { overview, today, startDate, walletId, replacesDepositId } = input;
  const holdings = overview.holdingsByWallet.flatMap(wallet =>
    wallet.holdings
      .filter(h => h.depositId !== replacesDepositId && (h.availableNow || h.availableOn))
      .map(({ amount, availableOn }) => ({ amount, availableOn })),
  );

  let debit = input.ownCashUsed;
  for (const saving of overview.returnedSavings ?? []) {
    const used = saving.walletId === walletId ? Math.min(debit, saving.amount) : 0;
    debit -= used;
    const amount = saving.amount - used;
    if (amount > 0) holdings.push({ amount, availableOn: saving.returnedOn });
  }

  return planReadiness({
    today, startDate, holdings,
    monthlyTarget: overview.monthlyTarget ?? 0,
    outstandingPrincipal: overview.outstandingPrincipal,
    freshContributions: overview.freshContributions,
    obligations: overview.obligations.map(due => ({
      id: due.id,
      date: due.date,
      kind: due.type,
      principalRemaining: Math.max(0, due.principal - due.paidPrincipal),
      interestRemaining: Math.max(0, due.interest - due.paidInterest),
    })),
  }).latestMaturity;
}
