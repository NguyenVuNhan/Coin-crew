// Builds statements only: every caller commits them through commitPersonalWrite (entries.ts DELETE, inbox.ts replace, importUndo.ts).
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalTransactionFx,
  personalTransactions,
  personalTransactionTags,
  personalWallets,
  personalWalletSettings,
} from '@cc/api-db/schema';
import { recordDeletions } from '@cc/api-db/personalSync';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import type { CurrencyCode, PersonalEntryType, WalletKind } from '@cc/core';
import {
  assetCountDeltaStmts,
  markAllNonVndOrInvestmentReplayStmt,
  signedPersonalAmount,
  walletBalanceDeltaStmts,
} from './balanceCache';
import { assertNoOversell, loadWalletTrades, walletNeedsReplay } from './entryWrite';

export interface DeleteTransactionOptions {
  now?: string;
  skipOversellCheck?: boolean;
}

export interface DeletedTransactionRow {
  id: string;
  walletId: string;
  type: string;
  amount: number;
  categoryId: string | null;
  assetId: string | null;
  quantity: number | null;
  transferId: string | null;
  date: string;
  time: string | null;
  note: string | null;
  excludeFromReports: number;
  createdAt: string;
  currency: string;
  startDate: string;
  kind: string | null;
}

export async function prepareTransactionDelete(
  db: Db,
  userId: string,
  id: string,
  opts?: DeleteTransactionOptions,
): Promise<{
  stmts: BatchItem<'sqlite'>[];
  deletedIds: string[];
  rows: DeletedTransactionRow[];
}> {
  const rows = await db
    .select({
      id: personalTransactions.id,
      walletId: personalTransactions.walletId,
      type: personalTransactions.type,
      amount: personalTransactions.amount,
      categoryId: personalTransactions.categoryId,
      assetId: personalTransactions.assetId,
      quantity: personalTransactions.quantity,
      transferId: personalTransactions.transferId,
      date: personalTransactions.date,
      time: personalTransactions.time,
      note: personalTransactions.note,
      excludeFromReports: personalTransactions.excludeFromReports,
      createdAt: personalTransactions.createdAt,
      currency: personalWallets.currency,
      startDate: personalWallets.startDate,
      kind: personalWalletSettings.kind,
    })
    .from(personalTransactions)
    .innerJoin(personalWallets, eq(personalWallets.id, personalTransactions.walletId))
    .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
    .where(
      and(
        eq(personalTransactions.userId, userId),
        or(
          eq(personalTransactions.id, id),
          sql`${personalTransactions.transferId} IS NOT NULL AND ${personalTransactions.transferId} = (SELECT ${personalTransactions.transferId} FROM ${personalTransactions} WHERE ${personalTransactions.id} = ${id} AND ${personalTransactions.userId} = ${userId})`,
        ),
      ),
    )
    .all();

  if (rows.length === 0) {
    throw new ApiError('NOT_FOUND', 404, 'Transaction not found');
  }

  const sortedRows = [...rows].sort((a, b) => {
    if (a.type === 'transfer_out' && b.type === 'transfer_in') return -1;
    if (a.type === 'transfer_in' && b.type === 'transfer_out') return 1;
    return 0;
  });

  const txIds = sortedRows.map((r) => r.id);
  const deletedIdSet = new Set(txIds);

  if (!opts?.skipOversellCheck) {
    for (const r of sortedRows) {
      if (r.type === 'buy') {
        const existingTrades = await loadWalletTrades(db, userId, r.walletId);
        assertNoOversell(
          {
            id: r.walletId,
            currency: r.currency as CurrencyCode,
            startAmount: 0,
            startDate: r.startDate,
            startCostVnd: null,
            archived: false,
          },
          existingTrades.filter((t) => !deletedIdSet.has(t.id)),
        );
      }
    }
  }

  const now = opts?.now ?? nowIso();
  const deleteTouchesNonVndTransfer =
    sortedRows.some((r) => r.type === 'transfer_out' || r.type === 'transfer_in') &&
    sortedRows.some((r) => r.currency !== 'VND');

  const stmts: BatchItem<'sqlite'>[] = [
    recordDeletions(db, userId, inArray(personalTransactions.id, txIds)),
    db
      .delete(personalTransactionFx)
      .where(inArray(personalTransactionFx.transactionId, txIds)) as unknown as BatchItem<'sqlite'>,
    db
      .delete(personalTransactionTags)
      .where(inArray(personalTransactionTags.transactionId, txIds)) as unknown as BatchItem<'sqlite'>,
    db
      .delete(personalTransactions)
      .where(
        and(
          eq(personalTransactions.userId, userId),
          inArray(personalTransactions.id, txIds),
        ),
      ) as unknown as BatchItem<'sqlite'>,
    ...walletBalanceDeltaStmts(
      db,
      userId,
      sortedRows.map((r) => ({
        walletId: r.walletId,
        netDelta: -signedPersonalAmount(r.type as PersonalEntryType, r.amount),
        countDelta: -1,
        needsReplay:
          r.type === 'buy' ||
          r.type === 'sell' ||
          walletNeedsReplay({
            currency: r.currency as CurrencyCode,
            kind: (r.kind ?? 'everyday') as WalletKind,
          }),
      })),
      now,
    ),
    ...assetCountDeltaStmts(
      db,
      userId,
      sortedRows
        .filter((r) => r.assetId)
        .map((r) => ({ assetId: r.assetId!, delta: -1 })),
    ),
    ...(deleteTouchesNonVndTransfer
      ? [markAllNonVndOrInvestmentReplayStmt(db, userId, now)]
      : []),
  ];

  return { stmts, deletedIds: txIds, rows: sortedRows };
}

export async function deleteTransactionStmts(
  db: Db,
  userId: string,
  id: string,
  opts?: DeleteTransactionOptions,
): Promise<{ stmts: BatchItem<'sqlite'>[]; deletedIds: string[] }> {
  const { stmts, deletedIds } = await prepareTransactionDelete(db, userId, id, opts);
  return { stmts, deletedIds };
}
