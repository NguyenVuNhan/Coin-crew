// Builds statements only: every caller commits them through commitPersonalWrite (entryWrite.ts, entries.ts, termDeposits.ts).
import { and, eq, inArray, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import { recordDeletions } from '@cc/api-db/personalSync';
import { personalTransactions } from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import {
  markAllNonVndOrInvestmentReplayStmt,
  walletBalanceDeltaStmts,
} from './balanceCache';
import type { WalletInfo } from './entryWrite';

export interface LinkedMove {
  transferId: string;
  outId: string;
  inId: string;
  outWalletId: string;
  inWalletId: string;
  amount: number;
}

export interface LinkedMoveSpec {
  parentId: string;
  parentCreatedAt: string;
  direction: 'to_parent' | 'from_parent'; // buy and deposit | sell
  parentWallet: WalletInfo;
  cashWallet: WalletInfo;
  amount: number;
  date: string;
  time: string | null;
  ids?: { transferId: string; outId: string; inId: string };
}

function needsReplay(w: Pick<WalletInfo, 'currency' | 'kind'>): boolean {
  return w.currency !== 'VND' || w.kind === 'investment';
}

export function linkedLegCreatedAt(
  parentCreatedAt: string,
  direction: 'to_parent' | 'from_parent',
): string {
  // For a sale, legs sit 1ms after the parent so replays see sale cash before it leaves.
  if (direction === 'from_parent') {
    return new Date(Date.parse(parentCreatedAt) + 1).toISOString();
  }
  return parentCreatedAt;
}

export async function loadLinkedMove(
  db: Db,
  userId: string,
  parentId: string,
): Promise<LinkedMove | null> {
  const rows = await db
    .select({
      id: personalTransactions.id,
      type: personalTransactions.type,
      walletId: personalTransactions.walletId,
      transferId: personalTransactions.transferId,
      amount: personalTransactions.amount,
    })
    .from(personalTransactions)
    .where(
      and(
        eq(personalTransactions.userId, userId),
        eq(personalTransactions.parentTxId, parentId),
      ),
    )
    .all();

  const outRow = rows.find((r) => r.type === 'transfer_out');
  const inRow = rows.find((r) => r.type === 'transfer_in');
  if (!outRow || !inRow || !outRow.transferId) {
    return null;
  }

  return {
    transferId: outRow.transferId,
    outId: outRow.id,
    inId: inRow.id,
    outWalletId: outRow.walletId,
    inWalletId: inRow.walletId,
    amount: outRow.amount,
  };
}

/** Inserts, updates in place (ids kept) or removes the legs so they match `next`. */
export function linkedMoveStmts(
  db: Db,
  userId: string,
  current: LinkedMove | null,
  next: LinkedMoveSpec | null,
  v: SQL,
  now: string,
): BatchItem<'sqlite'>[] {
  if (!current && !next) {
    return [];
  }

  if (current && !next) {
    const legIds = [current.outId, current.inId];
    return [
      recordDeletions(db, userId, inArray(personalTransactions.id, legIds)),
      db
        .delete(personalTransactions)
        .where(
          and(
            eq(personalTransactions.userId, userId),
            inArray(personalTransactions.id, legIds),
          ),
        ) as unknown as BatchItem<'sqlite'>,
      markAllNonVndOrInvestmentReplayStmt(db, userId, now),
    ];
  }

  const spec = next!;
  const outWallet = spec.direction === 'to_parent' ? spec.cashWallet : spec.parentWallet;
  const inWallet = spec.direction === 'to_parent' ? spec.parentWallet : spec.cashWallet;
  const createdAt = linkedLegCreatedAt(spec.parentCreatedAt, spec.direction);
  const nonVnd = outWallet.currency !== 'VND' || inWallet.currency !== 'VND';

  if (!current) {
    const transferId = spec.ids?.transferId ?? newId();
    const outId = spec.ids?.outId ?? newId();
    const inId = spec.ids?.inId ?? newId();

    return [
      db.insert(personalTransactions).values({
        id: outId,
        userId,
        walletId: outWallet.id,
        type: 'transfer_out',
        amount: spec.amount,
        categoryId: null,
        transferId,
        parentTxId: spec.parentId,
        assetId: null,
        quantity: null,
        date: spec.date,
        time: spec.time,
        note: null,
        excludeFromReports: 1,
        source: 'manual',
        externalRef: null,
        createdAt,
        updatedAt: now,
        syncVersion: v,
      }) as unknown as BatchItem<'sqlite'>,
      db.insert(personalTransactions).values({
        id: inId,
        userId,
        walletId: inWallet.id,
        type: 'transfer_in',
        amount: spec.amount,
        categoryId: null,
        transferId,
        parentTxId: spec.parentId,
        assetId: null,
        quantity: null,
        date: spec.date,
        time: spec.time,
        note: null,
        excludeFromReports: 1,
        source: 'manual',
        externalRef: null,
        createdAt,
        updatedAt: now,
        syncVersion: v,
      }) as unknown as BatchItem<'sqlite'>,
      ...walletBalanceDeltaStmts(
        db,
        userId,
        [
          {
            walletId: outWallet.id,
            netDelta: -spec.amount,
            countDelta: 1,
            needsReplay: needsReplay(outWallet),
          },
          {
            walletId: inWallet.id,
            netDelta: spec.amount,
            countDelta: 1,
            needsReplay: needsReplay(inWallet),
          },
        ],
        now,
      ),
      ...(nonVnd ? [markAllNonVndOrInvestmentReplayStmt(db, userId, now)] : []),
    ];
  }

  return [
    db
      .update(personalTransactions)
      .set({
        walletId: outWallet.id,
        amount: spec.amount,
        date: spec.date,
        time: spec.time,
        createdAt,
        updatedAt: now,
        syncVersion: v,
      })
      .where(
        and(
          eq(personalTransactions.id, current.outId),
          eq(personalTransactions.userId, userId),
        ),
      ) as unknown as BatchItem<'sqlite'>,
    db
      .update(personalTransactions)
      .set({
        walletId: inWallet.id,
        amount: spec.amount,
        date: spec.date,
        time: spec.time,
        createdAt,
        updatedAt: now,
        syncVersion: v,
      })
      .where(
        and(
          eq(personalTransactions.id, current.inId),
          eq(personalTransactions.userId, userId),
        ),
      ) as unknown as BatchItem<'sqlite'>,
    ...walletBalanceDeltaStmts(
      db,
      userId,
      [
        {
          walletId: outWallet.id,
          netDelta: 0,
          countDelta: 0,
          needsReplay: needsReplay(outWallet),
        },
        {
          walletId: inWallet.id,
          netDelta: 0,
          countDelta: 0,
          needsReplay: needsReplay(inWallet),
        },
      ],
      now,
    ),
    ...(nonVnd ? [markAllNonVndOrInvestmentReplayStmt(db, userId, now)] : []),
  ];
}

/** 422 unless the wallet exists, is active, differs from the parent's and shares its currency. */
export function requireCashWallet(parent: WalletInfo, cash: WalletInfo): void {
  if (cash.archived) {
    throw new ApiError('VALIDATION', 422, 'Wallet is archived');
  }
  if (cash.id === parent.id) {
    throw new ApiError('VALIDATION', 422, 'Cash wallet must differ from entry wallet');
  }
  if (cash.currency !== parent.currency) {
    throw new ApiError('VALIDATION', 422, 'Cash wallet currency must match');
  }
}

export async function assertNotLinkedLeg(
  db: Db,
  userId: string,
  txId: string,
): Promise<void> {
  const row = await db
    .select({ parentTxId: personalTransactions.parentTxId })
    .from(personalTransactions)
    .where(
      and(
        eq(personalTransactions.id, txId),
        eq(personalTransactions.userId, userId),
      ),
    )
    .get();

  if (row?.parentTxId) {
    throw new ApiError('CONFLICT', 409, 'Edit this through the linked entry');
  }
}
