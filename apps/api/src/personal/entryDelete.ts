// Builds statements only: every caller commits them through commitPersonalWrite (entries.ts DELETE, inbox.ts replace, importUndo.ts).
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalTransactionFx,
  personalSyncDeletions,
  personalTransactions,
  personalTransactionTags,
  personalWallets,
  personalWalletSettings,
} from '@cc/api-db/schema';
import { personalActivityStmt } from '@cc/api-db/personalActivity';
import { personalVersionExpr, recordDeletions } from '@cc/api-db/personalSync';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import type { CurrencyCode, PersonalEntryType, WalletKind } from '@cc/core';
import { snapshotWithDbTags, type ActivityLogOption } from './activityLog';
import {
  assetCountDeltaStmts,
  markAllNonVndOrInvestmentReplayStmt,
  signedPersonalAmount,
  walletBalanceDeltaStmts,
} from './balanceCache';
import { assertNoOversell, loadWalletTrades, walletNeedsReplay } from './entryWrite';
import { assertNotManualDraw, loadLegacyLoanExpense, loadLinkedLoanExpense, prepareLoanExpenseChange } from './loanExpense';
import { prepareLoanExpenseSnapshot } from './loanHistory';
import { prepareEntryReservationWrite } from './reservations';

export interface DeleteTransactionOptions {
  now?: string;
  skipOversellCheck?: boolean;
  loanExpense?: { requestId?: string; previousLoanRevision?: number; previousBaselinePrincipal?: number };
  /** The loan reversal batch already owns the linked loan rows and their revision. */
  loanHistoryReversal?: boolean;
  activity?: ActivityLogOption | false;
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
  parentTxId: string | null;
  date: string;
  time: string | null;
  note: string | null;
  excludeFromReports: number;
  createdAt: string;
  currency: string;
  startDate: string;
  kind: string | null;
  externalRef: string | null;
  source: string;
}

function recordDeletionsWithoutReservations(db: Db, userId: string, txIds: string[], now: string): BatchItem<'sqlite'> {
  // A first reservation could race this deletion. A null version rolls back the whole batch.
  return db.insert(personalSyncDeletions).select(sql`
    SELECT user_id, id, CASE WHEN NOT EXISTS (
      SELECT 1 FROM personal_reservation_movements WHERE user_id = ${userId}
    ) THEN ${personalVersionExpr(userId)} END, ${now}
    FROM personal_transactions WHERE user_id = ${userId} AND ${inArray(personalTransactions.id, txIds)}
  `).onConflictDoUpdate({
    target: [personalSyncDeletions.userId, personalSyncDeletions.transactionId],
    set: { version: sql`excluded.version`, deletedAt: sql`excluded.deleted_at` },
  });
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
  removedLoan?: Awaited<ReturnType<typeof prepareLoanExpenseChange>>['removed'];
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
      parentTxId: personalTransactions.parentTxId,
      date: personalTransactions.date,
      time: personalTransactions.time,
      note: personalTransactions.note,
      excludeFromReports: personalTransactions.excludeFromReports,
      createdAt: personalTransactions.createdAt,
      currency: personalWallets.currency,
      startDate: personalWallets.startDate,
      kind: personalWalletSettings.kind,
      externalRef: personalTransactions.externalRef,
      source: personalTransactions.source,
      expectedVersion: sql<number>`coalesce(${personalVersionExpr(userId)}, 0)`,
      hasReservations: sql<number>`EXISTS (SELECT 1 FROM personal_reservation_movements WHERE user_id = ${userId})`,
    })
    .from(personalTransactions)
    .innerJoin(personalWallets, eq(personalWallets.id, personalTransactions.walletId))
    .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
    .where(
      and(
        eq(personalTransactions.userId, userId),
        or(
          eq(personalTransactions.id, id),
          eq(personalTransactions.parentTxId, id),
          sql`${personalTransactions.transferId} IS NOT NULL AND ${personalTransactions.transferId} = (SELECT ${personalTransactions.transferId} FROM ${personalTransactions} WHERE ${personalTransactions.id} = ${id} AND ${personalTransactions.userId} = ${userId})`,
        ),
      ),
    )
    .all();

  if (rows.length === 0) {
    throw new ApiError('NOT_FOUND', 404, 'Transaction not found');
  }

  const target = rows.find((row) => row.id === id)!;
  if (target.parentTxId) {
    throw new ApiError('CONFLICT', 409, 'Edit this through the linked entry');
  }

  const rank = (r: { parentTxId: string | null; type: string }) => {
    if (!r.parentTxId && r.type !== 'transfer_out' && r.type !== 'transfer_in') return 0;
    if (r.type === 'transfer_out') return 1;
    if (r.type === 'transfer_in') return 2;
    return 3;
  };
  const sortedRows = [...rows].sort((a, b) => rank(a) - rank(b));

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
  let loanStmts: BatchItem<'sqlite'>[] = [];
  let removedLoan: Awaited<ReturnType<typeof prepareLoanExpenseChange>>['removed'];
  if (opts?.loanHistoryReversal) {
    loanStmts = [prepareLoanExpenseSnapshot(db, userId, target.expectedVersion)];
  } else if (target.type === 'expense' || target.type === 'income') {
    await assertNotManualDraw(db, userId, id);
    const [existing, legacy] = target.type === 'expense' ? await Promise.all([
      loadLinkedLoanExpense(db, userId, id), loadLegacyLoanExpense(db, userId, id),
    ]) : [];
    if (existing || legacy?.manualLoanId) {
      if (!opts?.loanExpense) throw new ApiError('CONFLICT', 409, 'Delete this payment through the transaction or loan history');
      const loan = await prepareLoanExpenseChange(db, userId, now, {
        ...opts.loanExpense, transactionId: id, allocation: null,
        expectedVersion: target.expectedVersion, existing, legacy,
      });
      loanStmts = [...loan.before, ...loan.after];
      removedLoan = loan.removed;
    } else {
      loanStmts = [prepareLoanExpenseSnapshot(db, userId, target.expectedVersion)];
    }
  }
  const deleteTouchesNonVndTransfer =
    sortedRows.some((r) => r.type === 'transfer_out' || r.type === 'transfer_in') &&
    sortedRows.some((r) => r.currency !== 'VND');
  const cash = rows[0]!.hasReservations ? await prepareEntryReservationWrite(db, userId, now, {
    expectedVersion: rows[0]!.expectedVersion,
    deltas: sortedRows.map((row) => ({
      walletId: row.walletId, netDelta: -signedPersonalAmount(row.type as PersonalEntryType, row.amount),
    })),
    reverseTransactionIds: txIds,
    deleteTransactions: true,
  }) : null;

  let activityStmts: BatchItem<'sqlite'>[] = [];
  if (opts?.activity !== false) {
    const primaryId = sortedRows[0]!.id;
    const snapshots = await snapshotWithDbTags(
      db,
      userId,
      sortedRows.map((r) => {
        const other = sortedRows.length === 2 ? sortedRows.find((o) => o.id !== r.id) ?? null : null;
        return {
          id: r.id,
          walletId: r.walletId,
          type: r.type as PersonalEntryType,
          amount: r.amount,
          currency: r.currency as CurrencyCode,
          categoryId: r.categoryId ?? null,
          assetId: r.assetId ?? null,
          quantity: r.quantity ?? null,
          transferId: r.transferId ?? null,
          counterpartWalletId: other ? other.walletId : null,
          date: r.date,
          time: r.time ?? null,
          note: r.note ?? null,
          tags: [],
        };
      }),
    );
    const snapshot = snapshots.get(primaryId);
    if (snapshot) {
      activityStmts = [
        personalActivityStmt(db, {
          userId,
          action: 'entry_deleted',
          origin: opts?.activity?.origin ?? 'manual',
          transactionId: primaryId,
          details: { entry: snapshot },
          device: opts?.activity?.device ?? null,
          now,
        }),
      ];
    }
  }

  const stmts: BatchItem<'sqlite'>[] = [
    ...loanStmts,
    ...(cash ? [...cash.before, ...cash.after, recordDeletions(db, userId, inArray(personalTransactions.id, txIds))]
      : [recordDeletionsWithoutReservations(db, userId, txIds, now)]),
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
    ...activityStmts,
  ];

  return { stmts, deletedIds: txIds, rows: sortedRows, removedLoan };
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
