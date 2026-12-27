import { and, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '@cc/api-db/client';
import {
  personalLoanPaymentAllocations as allocations,
  personalTermDeposits as deposits,
  personalTransactions as transactions,
  personalWallets as wallets,
} from '@cc/api-db/schema';
import { loanSavings, RETURNED_DAYS } from '@cc/api-domain';
import { ApiError } from '@cc/api-util/errors';
import { addDaysUtc, type LoanOverviewWallet, type LoanReturnedSaving } from '@cc/core';
import type { ReadinessHolding } from '@cc/core-loans';
import type { loadReservationOverview } from './loanReadiness';
import { reservationWriteVersion } from './reservations';
import { loadCachedWalletsSummary } from './wallets';

export async function loadLinkedSavings(
  db: Db, userId: string, loanId: string, today: string,
): Promise<(Awaited<ReturnType<typeof loadReservationOverview>> & { returnedSavings: LoanReturnedSaving[] }) | null> {
  const principal = alias(transactions, 'principal');
  const interest = alias(transactions, 'interest');
  const rows = await db.select({
    id: deposits.id, walletId: deposits.walletId, walletName: wallets.name,
    amount: deposits.amount, startDate: deposits.startDate, endDate: deposits.endDate,
    status: deposits.status, returnedOn: principal.date, credited: interest.amount,
    paidFromOther: sql<number>`EXISTS (
      SELECT 1 FROM personal_transactions pt
      WHERE pt.user_id = ${deposits.userId} AND pt.parent_tx_id = ${deposits.depositTxId}
        AND pt.type = 'transfer_out'
    )`,
  }).from(deposits)
    .innerJoin(wallets, and(eq(wallets.userId, userId), eq(wallets.id, deposits.walletId)))
    .leftJoin(principal, and(eq(principal.userId, userId), eq(principal.id, deposits.principalTxId)))
    .leftJoin(interest, and(eq(interest.userId, userId), eq(interest.id, deposits.interestTxId)))
    .where(and(eq(deposits.userId, userId), eq(deposits.loanId, loanId)));
  if (!rows.length) return null;

  const holdings: ReadinessHolding[] = [];
  const byWallet = new Map<string, LoanOverviewWallet>();
  const names = new Map(rows.map(row => [row.walletId, row.walletName]));
  let totalReserved = 0;
  for (const { id, amount, status, walletId, walletName, endDate } of rows) {
    if (status !== 'active') continue;
    totalReserved += amount;
    holdings.push({ amount, availableOn: endDate });
    const wallet: LoanOverviewWallet = byWallet.get(walletId) ?? { walletId, walletName, holdings: [] };
    wallet.holdings.push({
      kind: 'deposit', depositId: id, amount, maturityDate: endDate,
      availableOn: endDate >= today ? endDate : null, availableNow: false,
    });
    byWallet.set(walletId, wallet);
  }
  if (!Number.isSafeInteger(totalReserved)) {
    throw new ApiError('VALIDATION', 422, 'Reserved balance exceeds the safe whole VND range');
  }

  const savings = rows.map(({ id, walletId, amount, startDate, paidFromOther, status, returnedOn, credited }) => ({
    id, walletId, amount, startDate, paidFromOther: Boolean(paidFromOther),
    returned: status !== 'active' && returnedOn ? { date: returnedOn, amount: amount + (credited ?? 0) } : null,
  }));
  const payments = await db.select({
    walletId: transactions.walletId, amount: transactions.amount, date: allocations.date,
  }).from(allocations)
    .innerJoin(transactions, and(eq(transactions.userId, userId), eq(transactions.id, allocations.transactionId)))
    .where(and(eq(allocations.userId, userId), eq(allocations.loanId, loanId)));
  const cutoff = addDaysUtc(today, -RETURNED_DAYS);
  const balances = savings.some(({ returned }) => returned && returned.date >= cutoff && returned.date <= today)
    ? (await loadCachedWalletsSummary(db, userId)).walletBalances : new Map<string, number>();
  const { newThisMonth, returned } = loanSavings({ savings, payments, balances, today });
  const returnedSavings = returned.map(row => ({ ...row, walletName: names.get(row.walletId)! }));
  for (const { amount, returnedOn } of returned) holdings.push({ amount, availableOn: returnedOn });

  // Read last so the caller can retry if a write overlapped any of the reads.
  const version = await reservationWriteVersion(db, userId);
  return {
    version, holdings, holdingsByWallet: [...byWallet.values()], totalReserved, earnedInterest: 0,
    freshContributions: newThisMonth, returnedSavings,
  };
}
