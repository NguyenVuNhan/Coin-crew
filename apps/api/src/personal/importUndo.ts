import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalAssets,
  personalEntriesToUpdate,
  personalCaptureFlags,
  personalCaptureRaw,
  personalCaptureSeen,
  personalImportDetails,
  personalImportItems,
  personalImportReplaced,
  personalImports,
  personalPlannedItems,
  personalTransactions,
  personalWallets,
} from '@cc/api-db/schema';
import { ApiError, isDbError } from '@cc/api-util/errors';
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
import { deleteCheckStmts, groupPayments } from './bankChecks';
import { deleteTransactionStmts } from './entryDelete';
import { prepareEntryWrite, type EntryWriteOptions } from './entryWrite';
import { loadImportItemCounts, toImportView } from './importWrite';
import { personalVersionExpr } from '@cc/api-db/personalSync';
import { commitGuardedWrite, requireWriteVersion, writeConflict } from './writeGuards';

export type {
  ImportDetailView,
  ImportListResponse,
  ImportUndoOversellWarning,
  ImportUndoPreview,
  ImportUndoResult,
};

const MAX_LIST_IMPORTS = 50;
// Keep each undo request well within the <= 50 D1 queries budget.
const UNDO_TX_BATCH = 4;
// Each prepareEntryWrite call does 2..3 SELECTs + 3..5 batch statements (~6..8 queries).
const UNDO_RESTORE_BATCH = 4;

interface ReplacedTxSnapshot {
  links?: string[];
  toUpdate?: string | null;
  entry: EntryInput;
  source: EntryWriteOptions['source'];
  externalRef: string | null;
}

/**
 * False for a bank correction whose entry is gone while its item is still there: the person deleted or
 * replaced that entry since, so putting the old one back would count the payment again. Undo itself
 * removes the item together with the entry.
 */
const restorable = sql`NOT (json_type(personal_import_replaced.snapshot, '$.links') IS 'array' AND EXISTS (
  SELECT 1 FROM personal_planned_items p
  LEFT JOIN personal_transactions t ON t.id = p.transaction_id AND t.user_id = p.user_id
  WHERE p.id = personal_import_replaced.item_id AND p.user_id = personal_import_replaced.user_id AND t.id IS NULL))`;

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
    .select({
      entry: personalImports,
      detail: personalImportDetails,
      openPayments: sql<number>`(SELECT count(*) FROM personal_import_group_payments g
        JOIN transactions h ON h.root_id = g.payment_id AND h.trip_id = g.trip_id AND h.is_latest = 1 AND h.status = 'confirmed'
        WHERE g.user_id = ${userId} AND g.import_id = ${personalImports.id})`,
    })
    .from(personalImports)
    .leftJoin(personalImportDetails, and(eq(personalImportDetails.importId, personalImports.id), eq(personalImportDetails.userId, userId)))
    .where(eq(personalImports.userId, userId))
    .orderBy(desc(personalImports.createdAt), desc(personalImports.id))
    .limit(MAX_LIST_IMPORTS)
    .all();

  if (rows.length === 0) {
    return { imports: [] };
  }

  const importIds = rows.map((r) => r.entry.id);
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
    imports: rows.map(({ entry: row, detail, openPayments }) =>
      toImportView(row, countsByImportId.get(row.id) ?? { waiting: 0, confirmed: 0 }, detail, Number(openPayments ?? 0)),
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

  const detail = importRow.headerFingerprint === 'bank:VCB' ? await db.select().from(personalImportDetails)
    .where(and(eq(personalImportDetails.importId, importId), eq(personalImportDetails.userId, userId))).get() : null;
  if (importRow.status === 'undone') {
    return {
      ...toImportView(importRow, { waiting: 0, confirmed: 0 }, detail),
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
          restorable,
          sql`${personalImportReplaced.itemId} NOT IN (SELECT link.value
            FROM personal_import_replaced r, json_each(r.snapshot, '$.links') link
            WHERE r.user_id = ${userId})`,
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
    ...toImportView(importRow, { waiting, confirmed: confirmedItems }, detail),
    ...(detail ? { groupPayments: await groupPayments(db, userId, importId) } : {}),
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
  opts?: { device?: string | null; reviewedPaymentIds?: string[] },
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

  // Every phase changes the import in the same batch as its other writes.
  // Payments already reversed may disappear, but no unseen one may stay open.
  const reviewedAt = importRow.headerFingerprint === 'bank:VCB' ? sql`CASE WHEN NOT EXISTS (
    SELECT 1 FROM personal_import_group_payments g JOIN transactions h
      ON h.root_id=g.payment_id AND h.is_latest=1 AND h.status='confirmed'
    WHERE g.import_id=${importId} AND g.user_id=${userId}
      AND g.payment_id NOT IN (SELECT value FROM json_each(${JSON.stringify(opts?.reviewedPaymentIds ?? [])}))
  ) THEN ${now} END` : now;

  // Phase 1: Confirmed transactions still existing in personal_transactions
  // A newer correction can be between deleting the entry and restoring
  // its snapshot. Its links still establish order during that interval.
  // One list for all items: a correlated lookup would read every snapshot again for each item.
  const newer = sql<number>`personal_planned_items.id IN (SELECT link.value
    FROM personal_import_replaced r, json_each(r.snapshot,'$.links') link WHERE r.user_id=${userId})`;
  const confirmedWithTx = await db
    .select({
      itemId: personalPlannedItems.id,
      transactionId: personalTransactions.id,
      version: sql<number>`coalesce(${personalVersionExpr(userId)}, 0)`,
      title: sql<string>`coalesce(nullif(personal_transactions.note,''),
        personal_transactions.date || ' · ' || personal_transactions.amount,
        (SELECT coalesce(nullif(json_extract(r.snapshot,'$.entry.note'),''),
          json_extract(r.snapshot,'$.entry.date') || ' · ' || json_extract(r.snapshot,'$.entry.amount'))
          FROM personal_import_replaced r WHERE r.user_id=${userId} AND r.item_id=personal_planned_items.id))`,
      correction: sql<number>`EXISTS (SELECT 1 FROM personal_import_replaced r
        WHERE r.user_id=${userId} AND r.item_id=personal_planned_items.id AND json_type(r.snapshot,'$.links')='array')`,
      newer,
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
        or(sql`${personalTransactions.id} IS NOT NULL`, newer),
        eq(personalImportItems.importId, importId),
        eq(personalImportItems.userId, userId),
      ),
    )
    .limit(UNDO_TX_BATCH)
    .all();

  if (confirmedWithTx.length > 0) {
    const deleteStmts: BatchItem<'sqlite'>[] = [];
    const seenDeletedTxIds = new Set<string>();
    const processedItemIds: string[] = [];
    const kept: string[] = [];
    const skipped: string[] = [];
    const originals: string[] = [];
    let removedTxCount = 0;

    for (const row of confirmedWithTx) {
      processedItemIds.push(row.itemId);
      if (row.newer && row.correction) {
        kept.push(row.title);
        skipped.push(row.itemId);
        continue;
      }
      if (row.newer) originals.push(row.itemId);
      if (!row.transactionId || seenDeletedTxIds.has(row.transactionId)) continue;
      try {
        const res = await deleteTransactionStmts(db, userId, row.transactionId, {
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
        updatedAt: reviewedAt,
      })
      .where(
        and(eq(personalImports.id, importId), eq(personalImports.userId, userId)),
      ) as unknown as BatchItem<'sqlite'>;

    await commitGuardedWrite(db, userId, () => [
      requireWriteVersion(db, userId, confirmedWithTx[0]!.version),
      ...deleteStmts,
      // A skipped correction must not restore an old snapshot. Deleting an
      // original (including edits) also retires its later corrections.
      ...(skipped.length || originals.length ? [db.delete(personalImportReplaced).where(and(
        eq(personalImportReplaced.userId, userId),
        or(inArray(personalImportReplaced.itemId, skipped),
          sql`EXISTS (SELECT 1 FROM json_each(snapshot,'$.links') WHERE value IN
            (SELECT value FROM json_each(${JSON.stringify(originals)})))`),
      ))] : []),
      deletePlannedStmt,
      updateImportStmt,
    ]);

    const counts = await loadImportItemCounts(db, userId, importId);
    return {
      done: false,
      removed: removedTxCount,
      ...(kept.length ? { kept } : {}),
      import: toImportView({ ...importRow, status: 'undoing', updatedAt: now }, counts),
    };
  }

  // Phase 2: Restore transactions replaced during conflict resolution
  const replacedRows = await db
    .select({
      itemId: personalImportReplaced.itemId,
      snapshot: personalImportReplaced.snapshot,
      version: sql<number>`coalesce(${personalVersionExpr(userId)}, 0)`,
    })
    .from(personalImportReplaced)
    .where(
      and(
        eq(personalImportReplaced.importId, importId),
        eq(personalImportReplaced.userId, userId),
        restorable,
      ),
    )
    .limit(UNDO_RESTORE_BATCH)
    .all();

  if (replacedRows.length > 0) {
    const reconnect: BatchItem<'sqlite'>[] = [];
    const reminders: (typeof personalEntriesToUpdate.$inferInsert)[] = [];
    const preparedList: Awaited<ReturnType<typeof prepareEntryWrite>>[] = [];
    for (const row of replacedRows) {
      const snap = JSON.parse(row.snapshot) as ReplacedTxSnapshot;
      preparedList.push(await prepareEntryWrite(db, userId, snap.entry, {
        source: snap.source,
        externalRef: snap.externalRef ?? null,
        now,
        activity: false,
      }));
      if (snap.links?.length) {
        reconnect.push(db.update(personalPlannedItems).set({ transactionId: preparedList.at(-1)!.entries[0]!.id })
          .where(and(eq(personalPlannedItems.userId, userId),
            sql`id IN (SELECT value FROM json_each(${JSON.stringify(snap.links)}))`)));
      }
      if (snap.toUpdate) {
        reminders.push({ userId, transactionId: preparedList.at(-1)!.entries[0]!.id, createdAt: snap.toUpdate });
      }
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
        updatedAt: reviewedAt,
      })
      .where(
        and(eq(personalImports.id, importId), eq(personalImports.userId, userId)),
      ) as unknown as BatchItem<'sqlite'>;

    await commitGuardedWrite(db, userId, (v) => [
      // A retry overlapping another restore must never insert the same original twice.
      requireWriteVersion(db, userId, replacedRows[0]!.version),
      ...preparedList.flatMap((p) => p.items(v)),
      ...reconnect,
      ...(reminders.length ? [db.insert(personalEntriesToUpdate).values(reminders)] : []),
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
    // Before deleting links, ensure a concurrent confirmation has not created
    // another entry for phase 1. NULL rolls back the entire cleanup.
    db.update(personalImports).set({
      status: sql`CASE WHEN NOT EXISTS (
        SELECT 1 FROM personal_planned_items p JOIN personal_transactions t
          ON t.id=p.transaction_id AND t.user_id=p.user_id
        WHERE p.user_id=${userId} AND p.id IN ${importItemIdsSubquery}
      ) THEN 'undone' END`,
      undoneAt: now,
      updatedAt: reviewedAt,
    }).where(and(eq(personalImports.id, importId), eq(personalImports.userId, userId))),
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
    ...(importRow.headerFingerprint === 'bank:VCB'
      ? [
          // Only the snapshots that must not be restored are left.
          db
            .delete(personalImportReplaced)
            .where(and(eq(personalImportReplaced.importId, importId), eq(personalImportReplaced.userId, userId))),
          ...deleteCheckStmts(db, userId, importId),
        ]
      : []),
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
  ]).catch((error) => {
    if (isDbError(error, 'NOT NULL constraint failed: personal_imports.status')) throw writeConflict();
    throw error;
  });

  return {
    done: true,
    removed: removedWaiting,
    import: toImportView(
      { ...importRow, status: 'undone', undoneAt: now, updatedAt: now },
      { waiting: 0, confirmed: 0 },
    ),
  };
}
