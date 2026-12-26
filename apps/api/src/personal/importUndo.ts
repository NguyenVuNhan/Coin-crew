import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalAssets,
  personalCaptureFlags,
  personalCaptureRaw,
  personalCaptureSeen,
  personalImportItems,
  personalImportReplaced,
  personalImports,
  personalPlannedItems,
  personalTransactions,
  personalWallets,
} from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import {
  isBeforeStart,
  type CalcEntry,
  type CalcWallet,
  type CurrencyCode,
  type EntryInput,
  type PersonalEntryType,
} from '@cc/core';
import {
  type ImportDetailView,
  type ImportListResponse,
  type ImportUndoOversellWarning,
  type ImportUndoPreview,
  type ImportUndoResult,
  type ImportView,
} from '@cc/core-capture';
import { personalActivityStmt } from '@cc/api-db/personalActivity';
import { deleteTransactionStmts } from './entryDelete';
import { prepareEntryWrite, type EntryWriteOptions } from './entryWrite';
import { loadImportItemCounts, toImportView } from './importWrite';
import { EntryReservationBatch } from './reservations';
import { commitGuardedWrite } from './writeGuards';

export type {
  ImportDetailView,
  ImportListResponse,
  ImportUndoOversellWarning,
  ImportUndoPreview,
  ImportUndoResult,
};

const MAX_LIST_IMPORTS = 50;
// Keep each undo request well within the <= 50 D1 queries budget.
// Leave room for reservation snapshot and reconciliation statements in each undo chunk.
const UNDO_TX_BATCH = 4;
// Each prepareEntryWrite call does 2..3 SELECTs + 3..5 batch statements (~6..8 queries).
const UNDO_RESTORE_BATCH = 4;

interface ReplacedTxSnapshot {
  entry: EntryInput;
  source: EntryWriteOptions['source'];
  externalRef: string | null;
}

function entryOrderKey(t: PersonalEntryType): number {
  if (t === 'transfer_out') return 0;
  if (t === 'transfer_in') return 1;
  if (t === 'sell') return 3;
  return 2;
}

function compareTradeEntries(a: CalcEntry, b: CalcEntry): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const ta = a.time ?? '';
  const tb = b.time ?? '';
  if (ta !== tb) return ta < tb ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return entryOrderKey(a.type) - entryOrderKey(b.type);
}

/**
 * List up to 50 imports for the user, newest first, with waiting/confirmed item counts.
 */
export async function listUserImports(db: Db, userId: string): Promise<ImportListResponse> {
  const rows = await db
    .select()
    .from(personalImports)
    .where(eq(personalImports.userId, userId))
    .orderBy(desc(personalImports.createdAt), desc(personalImports.id))
    .limit(MAX_LIST_IMPORTS)
    .all();

  if (rows.length === 0) {
    return { imports: [] };
  }

  const importIds = rows.map((r) => r.id);
  const countRows = await db
    .select({
      importId: personalImportItems.importId,
      waiting: sql<number>`coalesce(sum(case when ${personalPlannedItems.status} = 'waiting' then 1 else 0 end), 0)`,
      confirmed: sql<number>`coalesce(sum(case when ${personalPlannedItems.status} = 'confirmed' then 1 else 0 end), 0)`,
    })
    .from(personalImportItems)
    .innerJoin(
      personalPlannedItems,
      and(
        eq(personalPlannedItems.id, personalImportItems.itemId),
        eq(personalPlannedItems.userId, userId),
      ),
    )
    .where(
      and(
        eq(personalImportItems.userId, userId),
        inArray(personalImportItems.importId, importIds),
      ),
    )
    .groupBy(personalImportItems.importId)
    .all();

  const countsByImportId = new Map<string, { waiting: number; confirmed: number }>();
  for (const c of countRows) {
    countsByImportId.set(c.importId, {
      waiting: Number(c.waiting ?? 0),
      confirmed: Number(c.confirmed ?? 0),
    });
  }

  return {
    imports: rows.map((row) =>
      toImportView(row, countsByImportId.get(row.id) ?? { waiting: 0, confirmed: 0 }),
    ),
  };
}

/**
 * Load a single import with its undo preview (counts + any asset oversell warnings).
 */
export async function getImportDetail(
  db: Db,
  userId: string,
  importId: string,
): Promise<ImportDetailView> {
  const importRow = await db
    .select()
    .from(personalImports)
    .where(and(eq(personalImports.id, importId), eq(personalImports.userId, userId)))
    .get();

  if (!importRow) {
    throw new ApiError('NOT_FOUND', 404, 'Import not found');
  }

  if (importRow.status === 'undone') {
    return {
      ...toImportView(importRow, { waiting: 0, confirmed: 0 }),
      undoPreview: {
        confirmed: 0,
        waiting: 0,
        replaced: 0,
        oversellWarnings: [],
      },
    };
  }

  const [itemCounts, replacedCountRow, importTradeRows] = await Promise.all([
    db
      .select({
        waiting: sql<number>`coalesce(sum(case when ${personalPlannedItems.status} = 'waiting' then 1 else 0 end), 0)`,
        confirmedItems: sql<number>`coalesce(sum(case when ${personalPlannedItems.status} = 'confirmed' then 1 else 0 end), 0)`,
        confirmedExisting: sql<number>`coalesce(sum(case when ${personalPlannedItems.status} = 'confirmed' and ${personalTransactions.id} is not null then 1 else 0 end), 0)`,
      })
      .from(personalImportItems)
      .innerJoin(
        personalPlannedItems,
        and(
          eq(personalPlannedItems.id, personalImportItems.itemId),
          eq(personalPlannedItems.userId, userId),
        ),
      )
      .leftJoin(
        personalTransactions,
        and(
          eq(personalTransactions.id, personalPlannedItems.transactionId),
          eq(personalTransactions.userId, userId),
        ),
      )
      .where(
        and(
          eq(personalImportItems.importId, importId),
          eq(personalImportItems.userId, userId),
        ),
      )
      .get(),
    db
      .select({ count: sql<number>`count(*)` })
      .from(personalImportReplaced)
      .where(
        and(
          eq(personalImportReplaced.importId, importId),
          eq(personalImportReplaced.userId, userId),
        ),
      )
      .get(),
    db
      .select({
        txId: personalTransactions.id,
        walletId: personalTransactions.walletId,
        type: personalTransactions.type,
      })
      .from(personalImportItems)
      .innerJoin(
        personalPlannedItems,
        and(
          eq(personalPlannedItems.id, personalImportItems.itemId),
          eq(personalPlannedItems.userId, userId),
        ),
      )
      .innerJoin(
        personalTransactions,
        and(
          eq(personalTransactions.id, personalPlannedItems.transactionId),
          eq(personalTransactions.userId, userId),
        ),
      )
      .where(
        and(
          eq(personalImportItems.importId, importId),
          eq(personalImportItems.userId, userId),
          inArray(personalTransactions.type, ['buy', 'sell']),
        ),
      )
      .all(),
  ]);

  const waiting = Number(itemCounts?.waiting ?? 0);
  const confirmedItems = Number(itemCounts?.confirmedItems ?? 0);
  const confirmedExisting = Number(itemCounts?.confirmedExisting ?? 0);
  const replaced = Number(replacedCountRow?.count ?? 0);

  const buyWalletIds = Array.from(
    new Set(importTradeRows.filter((t) => t.type === 'buy').map((t) => t.walletId)),
  );
  const oversellWarnings: ImportUndoOversellWarning[] = [];

  if (buyWalletIds.length > 0) {
    const importTradeIdSet = new Set(importTradeRows.map((t) => t.txId));
    const [walletRows, allTrades, assetRows] = await Promise.all([
      db
        .select({
          id: personalWallets.id,
          currency: personalWallets.currency,
          startDate: personalWallets.startDate,
        })
        .from(personalWallets)
        .where(
          and(
            eq(personalWallets.userId, userId),
            inArray(personalWallets.id, buyWalletIds),
          ),
        )
        .all(),
      db
        .select({
          id: personalTransactions.id,
          walletId: personalTransactions.walletId,
          type: personalTransactions.type,
          amount: personalTransactions.amount,
          date: personalTransactions.date,
          time: personalTransactions.time,
          createdAt: personalTransactions.createdAt,
          transferId: personalTransactions.transferId,
          excludeFromReports: personalTransactions.excludeFromReports,
          assetId: personalTransactions.assetId,
          quantity: personalTransactions.quantity,
        })
        .from(personalTransactions)
        .where(
          and(
            eq(personalTransactions.userId, userId),
            inArray(personalTransactions.walletId, buyWalletIds),
            inArray(personalTransactions.type, ['buy', 'sell']),
          ),
        )
        .all(),
      db
        .select({
          id: personalAssets.id,
          name: personalAssets.name,
        })
        .from(personalAssets)
        .where(eq(personalAssets.userId, userId))
        .all(),
    ]);

    const assetNameById = new Map(assetRows.map((a) => [a.id, a.name]));
    const tradesByWallet = new Map<string, CalcEntry[]>();
    for (const r of allTrades) {
      if (importTradeIdSet.has(r.id)) continue;
      const list = tradesByWallet.get(r.walletId) ?? [];
      list.push({
        id: r.id,
        walletId: r.walletId,
        type: r.type as PersonalEntryType,
        amount: r.amount,
        date: r.date,
        time: r.time ?? null,
        createdAt: r.createdAt,
        transferId: r.transferId ?? null,
        excludeFromReports: Boolean(r.excludeFromReports),
        assetId: r.assetId ?? null,
        quantity: r.quantity ?? null,
      });
      tradesByWallet.set(r.walletId, list);
    }

    for (const w of walletRows) {
      const calcWallet: CalcWallet = {
        id: w.id,
        currency: w.currency as CurrencyCode,
        startAmount: 0,
        startDate: w.startDate,
        startCostVnd: null,
        archived: false,
      };
      const remaining = (tradesByWallet.get(w.id) ?? [])
        .filter((e) => !isBeforeStart(e, calcWallet))
        .sort(compareTradeEntries);

      const held = new Map<string, number>();
      for (const e of remaining) {
        if (!e.assetId || !e.quantity || e.quantity <= 0) continue;
        const cur = held.get(e.assetId) ?? 0;
        if (e.type === 'buy') {
          held.set(e.assetId, cur + e.quantity);
        } else {
          if (e.quantity > cur) {
            oversellWarnings.push({
              assetName: assetNameById.get(e.assetId) ?? e.assetId,
              date: e.date,
            });
            held.set(e.assetId, 0);
          } else {
            held.set(e.assetId, cur - e.quantity);
          }
        }
      }
    }
  }

  return {
    ...toImportView(importRow, { waiting, confirmed: confirmedItems }),
    undoPreview: {
      confirmed: confirmedExisting,
      waiting,
      replaced,
      oversellWarnings,
    },
  };
}

/**
 * Execute one chunk of undo for an import. Clients call repeatedly until `done` is true.
 *
 * Phase 1: Delete up to UNDO_TX_BATCH confirmed transactions (skipping oversell checks)
 *          and their planned items via commitPersonalWrite.
 * Phase 2: Restore up to UNDO_RESTORE_BATCH replaced transactions from snapshots via
 *          prepareEntryWrite + commitPersonalWrite.
 * Phase 3: Clean up remaining planned items (waiting/dismissed/already-deleted), flags,
 *          raw rows, and personal_capture_seen tombstones for the import's ref_keys,
 *          and mark the import 'undone'.
 */
export async function undoImportStep(
  db: Db,
  userId: string,
  importId: string,
  opts?: { device?: string | null },
): Promise<ImportUndoResult> {
  const importRow = await db
    .select()
    .from(personalImports)
    .where(and(eq(personalImports.id, importId), eq(personalImports.userId, userId)))
    .get();

  if (!importRow) {
    throw new ApiError('NOT_FOUND', 404, 'Import not found');
  }

  if (importRow.status === 'undone') {
    return {
      done: true,
      removed: 0,
      import: toImportView(importRow, { waiting: 0, confirmed: 0 }),
    };
  }

  const now = nowIso();

  // Phase 1: Confirmed transactions still existing in personal_transactions
  const confirmedWithTx = await db
    .select({
      itemId: personalPlannedItems.id,
      transactionId: personalTransactions.id,
    })
    .from(personalImportItems)
    .innerJoin(
      personalPlannedItems,
      and(
        eq(personalPlannedItems.id, personalImportItems.itemId),
        eq(personalPlannedItems.userId, userId),
      ),
    )
    .innerJoin(
      personalTransactions,
      and(
        eq(personalTransactions.id, personalPlannedItems.transactionId),
        eq(personalTransactions.userId, userId),
      ),
    )
    .where(
      and(
        eq(personalImportItems.importId, importId),
        eq(personalImportItems.userId, userId),
      ),
    )
    .limit(UNDO_TX_BATCH)
    .all();

  if (confirmedWithTx.length > 0) {
    const deleteStmts: BatchItem<'sqlite'>[] = [];
    const reservations = new EntryReservationBatch(db, userId, now);
    const seenDeletedTxIds = new Set<string>();
    const processedItemIds: string[] = [];
    let removedTxCount = 0;

    for (const row of confirmedWithTx) {
      processedItemIds.push(row.itemId);
      if (seenDeletedTxIds.has(row.transactionId)) continue;
      try {
        const res = await deleteTransactionStmts(reservations.entriesDb, userId, row.transactionId, {
          now,
          skipOversellCheck: true,
          activity: false,
        });
        for (const id of res.deletedIds) {
          seenDeletedTxIds.add(id);
        }
        deleteStmts.push(...res.stmts);
        removedTxCount += 1;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'NOT_FOUND') {
          continue;
        }
        throw err;
      }
    }

    const deletePlannedStmt = db
      .delete(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.userId, userId),
          inArray(personalPlannedItems.id, processedItemIds),
        ),
      ) as unknown as BatchItem<'sqlite'>;

    const updateImportStmt = db
      .update(personalImports)
      .set({
        status: 'undoing',
        updatedAt: now,
      })
      .where(
        and(eq(personalImports.id, importId), eq(personalImports.userId, userId)),
      ) as unknown as BatchItem<'sqlite'>;

    const cash = reservations.statements();
    await commitGuardedWrite(db, userId, () => [
      ...cash.before,
      ...cash.after, // Detach movement references before deleting their transactions.
      ...deleteStmts,
      deletePlannedStmt,
      updateImportStmt,
    ]);

    const counts = await loadImportItemCounts(db, userId, importId);
    return {
      done: false,
      removed: removedTxCount,
      import: toImportView({ ...importRow, status: 'undoing', updatedAt: now }, counts),
    };
  }

  // Phase 2: Restore transactions replaced during conflict resolution
  const replacedRows = await db
    .select({
      itemId: personalImportReplaced.itemId,
      snapshot: personalImportReplaced.snapshot,
    })
    .from(personalImportReplaced)
    .where(
      and(
        eq(personalImportReplaced.importId, importId),
        eq(personalImportReplaced.userId, userId),
      ),
    )
    .limit(UNDO_RESTORE_BATCH)
    .all();

  if (replacedRows.length > 0) {
    const reservations = new EntryReservationBatch(db, userId, now);
    const preparedList: Awaited<ReturnType<typeof prepareEntryWrite>>[] = [];
    for (const row of replacedRows) {
      const snap = JSON.parse(row.snapshot) as ReplacedTxSnapshot;
      preparedList.push(await prepareEntryWrite(reservations.entriesDb, userId, snap.entry, {
        source: snap.source,
        externalRef: snap.externalRef ?? null,
        now,
        activity: false,
      }));
    }

    const restoredItemIds = replacedRows.map((r) => r.itemId);
    const deleteReplacedStmt = db
      .delete(personalImportReplaced)
      .where(
        and(
          eq(personalImportReplaced.importId, importId),
          eq(personalImportReplaced.userId, userId),
          inArray(personalImportReplaced.itemId, restoredItemIds),
        ),
      ) as unknown as BatchItem<'sqlite'>;

    const updateImportStmt = db
      .update(personalImports)
      .set({
        status: 'undoing',
        updatedAt: now,
      })
      .where(
        and(eq(personalImports.id, importId), eq(personalImports.userId, userId)),
      ) as unknown as BatchItem<'sqlite'>;

    const cash = reservations.statements();
    await commitGuardedWrite(db, userId, (v) => [
      ...cash.before,
      ...preparedList.flatMap((p) => p.items(v)),
      ...cash.after,
      deleteReplacedStmt,
      updateImportStmt,
    ]);

    const counts = await loadImportItemCounts(db, userId, importId);
    return {
      done: false,
      removed: 0,
      import: toImportView({ ...importRow, status: 'undoing', updatedAt: now }, counts),
    };
  }

  // Phase 3: Delete remaining waiting/dismissed/orphaned planned items, flags, raw rows,
  // and personal_capture_seen tombstones for every ref_key in this import, then mark 'undone'.
  const waitingRow = await db
    .select({
      count: sql<number>`coalesce(sum(case when ${personalPlannedItems.status} = 'waiting' then 1 else 0 end), 0)`,
    })
    .from(personalImportItems)
    .innerJoin(
      personalPlannedItems,
      and(
        eq(personalPlannedItems.id, personalImportItems.itemId),
        eq(personalPlannedItems.userId, userId),
      ),
    )
    .where(
      and(
        eq(personalImportItems.importId, importId),
        eq(personalImportItems.userId, userId),
      ),
    )
    .get();

  const removedWaiting = Number(waitingRow?.count ?? 0);

  const importItemIdsSubquery = db
    .select({ itemId: personalImportItems.itemId })
    .from(personalImportItems)
    .where(
      and(
        eq(personalImportItems.importId, importId),
        eq(personalImportItems.userId, userId),
      ),
    );

  const importRefKeysSubquery = db
    .select({ refKey: personalImportItems.refKey })
    .from(personalImportItems)
    .where(
      and(
        eq(personalImportItems.importId, importId),
        eq(personalImportItems.userId, userId),
      ),
    );

  await db.batch([
    db
      .delete(personalCaptureFlags)
      .where(
        or(
          inArray(personalCaptureFlags.itemId, importItemIdsSubquery),
          and(
            eq(personalCaptureFlags.matchKind, 'item'),
            inArray(personalCaptureFlags.matchId, importItemIdsSubquery),
          ),
        ),
      ),
    db
      .delete(personalCaptureRaw)
      .where(
        and(
          eq(personalCaptureRaw.userId, userId),
          inArray(personalCaptureRaw.itemId, importItemIdsSubquery),
        ),
      ),
    db
      .delete(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.userId, userId),
          inArray(personalPlannedItems.id, importItemIdsSubquery),
        ),
      ),
    db
      .delete(personalCaptureSeen)
      .where(
        and(
          eq(personalCaptureSeen.userId, userId),
          inArray(personalCaptureSeen.refKey, importRefKeysSubquery),
        ),
      ),
    db
      .update(personalImports)
      .set({
        status: 'undone',
        undoneAt: now,
        updatedAt: now,
      })
      .where(and(eq(personalImports.id, importId), eq(personalImports.userId, userId))),
    personalActivityStmt(db, {
      userId,
      action: 'batch_undone',
      origin: 'import',
      batchRef: `import:${importId}`,
      details: {
        batch: {
          count: importRow.sentCount || removedWaiting,
          totals: [],
          preview: [],
          label: importRow.provider,
        },
      },
      device: opts?.device ?? null,
      now,
    }),
  ]);

  return {
    done: true,
    removed: removedWaiting,
    import: toImportView(
      { ...importRow, status: 'undone', undoneAt: now, updatedAt: now },
      { waiting: 0, confirmed: 0 },
    ),
  };
}
