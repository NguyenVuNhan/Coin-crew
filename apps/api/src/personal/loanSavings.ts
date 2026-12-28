import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '@cc/api-db/client';
import {
  personalContractLoans as loans,
  personalLoanPaymentAllocations as allocations,
  personalLoanSettings as loanSettings,
  personalTermDeposits as deposits,
  personalTransactions as transactions,
  personalWallets as wallets,
} from '@cc/api-db/schema';
import { groupSavings, RETURNED_DAYS, type GroupResult, type GroupSaving } from '@cc/api-domain';
import { addDaysUtc } from '@cc/core';
import { depositLinksMetaQuery, indexDepositLinks, savingLinks } from './depositLoans';
import { annualBillsAt, loadLoanHistories, loanPrincipalAt, type LoadedLoanHistory } from './loanHistory';
import { loadCachedWalletsSummary } from './wallets';
import { personalWriteVersion } from './writeGuards';

export interface SavingsGroup {
  version: number;
  histories: Map<string, LoadedLoanHistory>;
  savings: GroupSaving[];
  result: GroupResult;
}

export interface LoadedOverviewGroup extends SavingsGroup {
  walletNames: Map<string, string>;
  loanNames: Map<string, string>;
}

async function loadSavingsGroupInternal(
  db: Db,
  userId: string,
  today: string,
  loanId: string | null,
  draft?: GroupSaving,
): Promise<LoadedOverviewGroup> {
  const principal = alias(transactions, 'principal');
  const interest = alias(transactions, 'interest');

  const depositsQuery = db.select({
    id: deposits.id,
    loanId: deposits.loanId,
    loanArchivedAt: loans.archivedAt,
    // D1 batches key rows by SQL column name. Keep both names and both amounts distinct.
    loanName: sql<string | null>`${loans.name}`.as('loan_name'),
    walletId: deposits.walletId,
    walletName: wallets.name,
    amount: deposits.amount,
    startDate: deposits.startDate,
    endDate: deposits.endDate,
    createdAt: deposits.createdAt,
    status: deposits.status,
    returnedOn: principal.date,
    credited: sql<number | null>`${interest.amount}`.as('credited_interest'),
    paidFromOther: sql<number>`EXISTS (
      SELECT 1 FROM personal_transactions pt
      WHERE pt.user_id = ${deposits.userId} AND pt.parent_tx_id = ${deposits.depositTxId}
        AND pt.type = 'transfer_out'
    )`,
  }).from(deposits)
    .innerJoin(wallets, and(eq(wallets.userId, userId), eq(wallets.id, deposits.walletId)))
    .leftJoin(principal, and(eq(principal.userId, userId), eq(principal.id, deposits.principalTxId)))
    .leftJoin(interest, and(eq(interest.userId, userId), eq(interest.id, deposits.interestTxId)))
    .leftJoin(loans, and(eq(loans.userId, userId), eq(loans.id, deposits.loanId)))
    .where(and(
      eq(deposits.userId, userId),
      or(
        isNotNull(deposits.loanId),
        sql`EXISTS (
          SELECT 1 FROM personal_deposit_loans dl
          WHERE dl.user_id = ${deposits.userId} AND dl.deposit_id = ${deposits.id}
        )`,
      ),
    ))
    .orderBy(asc(deposits.endDate), asc(deposits.createdAt), asc(deposits.id));

  const linksQuery = depositLinksMetaQuery(db, userId);

  let depositRows;
  let linkRows;
  let activeLoanIds: string[] = [];

  if (loanId === null) {
    const [dRows, lRows, aRows] = await db.batch([
      depositsQuery,
      linksQuery,
      db.select({ id: loans.id })
        .from(loans)
        .innerJoin(loanSettings, and(eq(loanSettings.userId, userId), eq(loanSettings.loanId, loans.id)))
        .where(and(eq(loans.userId, userId), isNull(loans.archivedAt)))
        .orderBy(asc(loans.createdAt), asc(loans.id)),
    ]);
    depositRows = dRows;
    linkRows = lRows;
    activeLoanIds = aRows.map((row) => row.id);
  } else {
    const [dRows, lRows] = await db.batch([depositsQuery, linksQuery]);
    depositRows = dRows;
    linkRows = lRows;
  }

  const { archived, loanNames, linksByDeposit } = indexDepositLinks(linkRows);
  const walletNames = new Map<string, string>();
  const cutoff = addDaysUtc(today, -RETURNED_DAYS);
  const recentReturns = new Set<string>();
  const parsedSavings: GroupSaving[] = [];
  const adjacency = new Map<string, Set<string>>();
  const connect = (links: GroupSaving['links']) => {
    const ids = links.map((link) => link.loanId).filter((id) => id === loanId || !archived.has(id));
    // Connecting each loan to the first is enough to traverse the whole saving.
    const first = ids[0];
    if (!first || ids.length < 2) return;
    const neighbors = adjacency.get(first) ?? new Set<string>();
    adjacency.set(first, neighbors);
    for (const other of ids.slice(1)) {
      neighbors.add(other);
      const reverse = adjacency.get(other) ?? new Set<string>();
      reverse.add(first);
      adjacency.set(other, reverse);
    }
  };

  for (const row of depositRows) {
    walletNames.set(row.walletId, row.walletName);
    if (row.loanId !== null) {
      if (row.loanArchivedAt !== null) archived.add(row.loanId);
      if (row.loanName !== null) loanNames.set(row.loanId, row.loanName);
    }
    if (row.id === draft?.id) continue;
    const active = row.status === 'active';

    const links = savingLinks(row.loanId, linksByDeposit.get(row.id) ?? [], archived, active);
    if (links.length === 0) continue;

    // Inbox replacement can remove the principal entry. Keep the opening,
    // but model a zero net return so it is neither a holding nor available cash.
    const returned = active ? null : row.returnedOn
      ? { date: row.returnedOn, interest: row.credited ?? 0 }
      : { date: row.endDate, interest: -row.amount };
    if (!active && row.returnedOn && row.returnedOn >= cutoff && row.returnedOn <= today) {
      recentReturns.add(row.id);
    }
    const saving: GroupSaving = {
      id: row.id,
      walletId: row.walletId,
      amount: row.amount,
      startDate: row.startDate,
      endDate: row.endDate,
      createdAt: row.createdAt,
      paidFromOther: Boolean(row.paidFromOther),
      links,
      returned,
    };
    parsedSavings.push(saving);

    if (loanId === null || (!active && !recentReturns.has(row.id))) continue;
    connect(links);
  }
  if (draft) {
    parsedSavings.push(draft);
    connect(draft.links);
  }

  const groupLoanIds = new Set(loanId === null ? activeLoanIds : [loanId]);
  // Set iteration visits newly discovered loans too, including transitive links.
  for (const id of groupLoanIds) {
    for (const next of adjacency.get(id) ?? []) groupLoanIds.add(next);
  }

  const histories = await loadLoanHistories(db, userId, [...groupLoanIds]);
  const historyIds = [...histories.keys()];
  for (const history of histories.values()) {
    loanNames.set(history.loan.id, history.loan.name);
  }

  const paymentRows = historyIds.length === 0
    ? []
    : await db.select({
        loanId: allocations.loanId,
        walletId: transactions.walletId,
        amount: transactions.amount,
        date: allocations.date,
      }).from(allocations)
        .innerJoin(transactions, and(eq(transactions.userId, userId), eq(transactions.id, allocations.transactionId)))
        .where(and(
          eq(allocations.userId, userId),
          sql`${allocations.loanId} IN (SELECT value FROM json_each(${JSON.stringify(historyIds)}))`,
        ))
        .all();

  const paymentsByLoan = new Map<string, { walletId: string; date: string; amount: number }[]>();
  for (const row of paymentRows) {
    const list = paymentsByLoan.get(row.loanId);
    const payment = { walletId: row.walletId, date: row.date, amount: row.amount };
    if (list) list.push(payment);
    else paymentsByLoan.set(row.loanId, [payment]);
  }

  const savings = parsedSavings.filter((saving) =>
    saving.links.some((link) => histories.has(link.loanId)),
  );

  const hasRecentReturn = savings.some(({ id }) => recentReturns.has(id));
  const balances = hasRecentReturn
    ? (await loadCachedWalletsSummary(db, userId)).walletBalances
    : new Map<string, number>();

  const result = groupSavings({
    loans: historyIds.map((id) => {
      const history = histories.get(id)!;
      return {
        id: history.loan.id,
        name: history.loan.name,
        outstandingPrincipal: loanPrincipalAt(history, today),
        bills: annualBillsAt(history, today),
        payments: paymentsByLoan.get(id) ?? [],
      };
    }),
    savings,
    balances,
    today,
  });

  // Read last so the caller can retry if a write overlapped any of the reads.
  const version = await personalWriteVersion(db, userId);

  return { version, histories, savings, result, walletNames, loanNames };
}

export async function loadSavingsGroup(
  db: Db,
  userId: string,
  today: string,
  loanId: string | null,
): Promise<SavingsGroup> {
  const { version, histories, savings, result } = await loadSavingsGroupInternal(db, userId, today, loanId);
  return { version, histories, savings, result };
}

/** The group as it will be once `draft` is written: it is added, or replaces the saved one with its id. */
export async function loadSavingsGroupWith(
  db: Db,
  userId: string,
  today: string,
  draft: GroupSaving,
): Promise<SavingsGroup> {
  return loadSavingsGroupInternal(db, userId, today, draft.links[0]!.loanId, draft);
}

export async function loadLoanOverviewGroup(
  db: Db,
  userId: string,
  today: string,
  loanId: string,
): Promise<LoadedOverviewGroup> {
  return loadSavingsGroupInternal(db, userId, today, loanId);
}
