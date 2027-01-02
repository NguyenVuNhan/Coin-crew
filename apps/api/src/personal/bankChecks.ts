import { Hono } from 'hono';
import { and, desc, eq, getTableColumns, inArray, isNull, lte, ne, notExists, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings, Env } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalBankChecked,
  personalBankLines,
  personalCategories,
  personalEntriesToUpdate,
  personalImportDetails,
  personalImportItems,
  personalPlannedItems,
  personalTransactions,
  personalWallets,
} from '@cc/api-db/schema';
import { pictureImportFor } from '@cc/api-auth/me';
import { requirePersonal } from '@cc/api-auth/personal';
import { getSessionUser } from '@cc/api-auth/session';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import type { ImportGroupPayment, ToUpdateItem } from '@cc/core-capture';

/** 12 hourly runs cover a peak day, leaving 12 spare. */
const PURGE_LINE_LIMIT = 500;

const hasBankWords = sql`json_extract(${personalPlannedItems.meta}, '$.bankWords') IS NOT NULL`;
// A payment not confirmed as an entry keeps no shop name either: on a card payment it is the bank's words.
const confirmed = sql`${personalPlannedItems.status} = 'confirmed' AND EXISTS (
  SELECT 1 FROM personal_transactions t WHERE t.id = personal_planned_items.transaction_id
    AND t.user_id = personal_planned_items.user_id)`;
const withoutBankWords = sql<string | null>`CASE WHEN ${confirmed}
  THEN json_remove(${personalPlannedItems.meta}, '$.bankWords', '$.bankWordsUntil')
  ELSE json_replace(json_remove(${personalPlannedItems.meta}, '$.bankWords', '$.bankWordsUntil'), '$.merchantKey', NULL) END`;
const withoutShopName = sql<string | null>`CASE WHEN ${confirmed} THEN ${personalPlannedItems.draft}
  ELSE json_replace(${personalPlannedItems.draft}, '$.merchant', NULL) END`;
const removal = { meta: withoutBankWords, draft: withoutShopName };

/** An entry on the to-update list is open while it still has one of the two "Other" categories. */
function stillOther(db: Db) {
  return db
    .select({ one: sql`1` })
    .from(personalTransactions)
    .innerJoin(
      personalCategories,
      and(eq(personalCategories.id, personalTransactions.categoryId), eq(personalCategories.userId, personalTransactions.userId)),
    )
    .where(
      and(
        eq(personalTransactions.id, personalEntriesToUpdate.transactionId),
        eq(personalTransactions.userId, personalEntriesToUpdate.userId),
        inArray(personalCategories.systemKey, ['general', 'other-income']),
      ),
    );
}

/**
 * Removes a check's lines, code, words (also in its inbox items), gaps, counts, difference and marks.
 * Transactions, inbox items, the to-update list and the import itself stay, so undo still works.
 */
export function deleteCheckStmts(db: Db, userId: string, importId: string | 'all'): BatchItem<'sqlite'>[] {
  const now = nowIso();
  const one = importId === 'all' ? undefined : importId;
  const details = and(eq(personalImportDetails.userId, userId), one ? eq(personalImportDetails.importId, one) : undefined);
  const items = db
    .select({ itemId: personalImportItems.itemId })
    .from(personalImportItems)
    .where(
      and(
        eq(personalImportItems.userId, userId),
        inArray(personalImportItems.importId, db.select({ id: personalImportDetails.importId }).from(personalImportDetails).where(details)),
      ),
    );
  return [
    db
      .update(personalPlannedItems)
      .set(removal)
      .where(and(eq(personalPlannedItems.userId, userId), inArray(personalPlannedItems.id, items), hasBankWords)),
    db
      .delete(personalBankLines)
      .where(and(eq(personalBankLines.userId, userId), one ? eq(personalBankLines.importId, one) : undefined)),
    db
      .delete(personalBankChecked)
      .where(and(eq(personalBankChecked.userId, userId), one ? eq(personalBankChecked.importId, one) : undefined)),
    db
      .update(personalImportDetails)
      .set({
        counts: '{}',
        gaps: '[]',
        differences: '[]',
        updatedAt: now,
        linesRemovedAt: sql`coalesce(${personalImportDetails.linesRemovedAt}, ${now})`,
      })
      .where(details),
  ];
}

// delete_after and keep_until are the hard deadline. Begin removal a day early.
export async function purgeBankChecks(env: Env, now: Date) {
  const db = getDb(env);
  const nowStr = now.toISOString();
  const dueBy = new Date(now.getTime() + 86_400_000).toISOString();
  // The same lines in the two statements that use it: neither changes what it selects from.
  const due = db
    .select({ id: personalBankLines.id })
    .from(personalBankLines)
    .where(lte(personalBankLines.deleteAfter, dueBy))
    .orderBy(personalBankLines.deleteAfter, personalBankLines.id)
    .limit(PURGE_LINE_LIMIT);
  // Only items still under the line's own import: one moved to a newer check has that check's words.
  const items = db
    .select({ itemId: personalImportItems.itemId })
    .from(personalBankLines)
    .innerJoin(
      personalImportItems,
      and(
        eq(personalImportItems.importId, personalBankLines.importId),
        eq(personalImportItems.itemId, personalBankLines.itemId),
        eq(personalImportItems.userId, personalBankLines.userId),
      ),
    )
    .innerJoin(
      personalPlannedItems,
      and(eq(personalPlannedItems.id, personalBankLines.itemId), eq(personalPlannedItems.userId, personalBankLines.userId)),
    )
    .where(inArray(personalBankLines.id, due));

  await db.batch([
    db.delete(personalEntriesToUpdate).where(notExists(stillOther(db))),
    db.update(personalPlannedItems).set(removal).where(and(inArray(personalPlannedItems.id, items), hasBankWords)),
    db.delete(personalBankLines).where(inArray(personalBankLines.id, due)),
    db
      .update(personalImportDetails)
      .set({ linesRemovedAt: nowStr, updatedAt: nowStr })
      .where(
        and(
          isNull(personalImportDetails.linesRemovedAt),
          lte(personalImportDetails.keepUntil, dueBy),
          notExists(
            db
              .select({ one: sql`1` })
              .from(personalBankLines)
              .where(eq(personalBankLines.importId, personalImportDetails.importId)),
          ),
        ),
      ),
  ]);
}

// Correlated with the outer planned item. Missing, expired and cross-owner links fail closed.
function liveBankLine(now: string) {
  return sql`EXISTS (SELECT 1 FROM personal_bank_lines l
    WHERE l.item_id = personal_planned_items.id AND l.user_id = personal_planned_items.user_id
      AND l.import_id = json_extract(personal_planned_items.meta, '$.importId')
      AND l.delete_after > ${now})`;
}

/**
 * Project once before the base item and nested capture are constructed. `display`: the row is only shown,
 * so without access its picture label goes too. A write needs the real source: it decides what is learned.
 */
export function inboxColumns(env: Env, userId: string, now: string, display = false) {
  const enabled = pictureImportFor(env.PICTURE_IMPORT_USERS, userId).pictureImport;
  const hidden = sql`${hasBankWords} AND NOT ${enabled ? liveBankLine(now) : sql`0`}`;
  const liveDeadline = sql`(SELECT l.delete_after FROM personal_bank_lines l
    WHERE l.item_id = personal_planned_items.id AND l.user_id = personal_planned_items.user_id
      AND l.import_id = json_extract(personal_planned_items.meta, '$.importId')
      AND l.delete_after > ${now} LIMIT 1)`;
  const stripped = sql<string | null>`CASE WHEN ${hidden} THEN ${withoutBankWords} ELSE ${personalPlannedItems.meta} END`;
  const meta = enabled
    ? sql<string | null>`CASE
        WHEN ${hidden} THEN ${withoutBankWords}
        WHEN ${hasBankWords} THEN json_set(${personalPlannedItems.meta}, '$.bankWordsUntil', ${liveDeadline})
        ELSE ${personalPlannedItems.meta}
      END`
    : !display ? stripped : sql<string | null>`CASE
        WHEN json_extract(${stripped}, '$.source') LIKE 'picture:%'
          THEN json_set(${stripped}, '$.source', 'sheet')
        ELSE ${stripped}
      END`;
  return {
    ...getTableColumns(personalPlannedItems),
    draft: sql<string | null>`CASE WHEN ${hidden} THEN ${withoutShopName} ELSE ${personalPlannedItems.draft} END`,
    meta,
  };
}

async function listToUpdate(db: Db, userId: string): Promise<ToUpdateItem[]> {
  const now = nowIso();
  const rows = await db
    .select({
      transactionId: personalTransactions.id,
      type: personalTransactions.type,
      amount: personalTransactions.amount,
      currency: personalWallets.currency,
      date: personalTransactions.date,
      time: personalTransactions.time,
      walletId: personalTransactions.walletId,
      bankWords: sql<string | null>`(SELECT json_extract(meta, '$.bankWords') FROM personal_planned_items
        WHERE user_id = ${userId} AND transaction_id = ${personalTransactions.id} AND kind = 'capture'
          AND ${liveBankLine(now)} LIMIT 1)`,
      last4: sql<string | null>`(SELECT l.last4 FROM personal_planned_items
        JOIN personal_bank_lines l ON l.item_id = personal_planned_items.id
          AND l.user_id = personal_planned_items.user_id
          AND l.import_id = json_extract(personal_planned_items.meta, '$.importId')
          AND l.delete_after > ${now}
        WHERE personal_planned_items.user_id = ${userId}
          AND personal_planned_items.transaction_id = ${personalTransactions.id}
          AND personal_planned_items.kind = 'capture'
        LIMIT 1)`,
      keptUntil: sql<string | null>`(SELECT l.delete_after FROM personal_planned_items
        JOIN personal_bank_lines l ON l.item_id = personal_planned_items.id
          AND l.user_id = personal_planned_items.user_id
          AND l.import_id = json_extract(personal_planned_items.meta, '$.importId')
          AND l.delete_after > ${now}
        WHERE personal_planned_items.user_id = ${userId}
          AND personal_planned_items.transaction_id = ${personalTransactions.id}
          AND personal_planned_items.kind = 'capture'
        LIMIT 1)`,
    })
    .from(personalEntriesToUpdate)
    .innerJoin(personalTransactions, eq(personalTransactions.id, personalEntriesToUpdate.transactionId))
    .innerJoin(personalWallets, and(eq(personalWallets.id, personalTransactions.walletId), eq(personalWallets.userId, userId)))
    .where(and(eq(personalEntriesToUpdate.userId, userId), sql`EXISTS ${stillOther(db)}`))
    .orderBy(desc(personalTransactions.date), desc(personalTransactions.time), desc(personalTransactions.id))
    .all();
  return rows.map((r) => ({ ...r, type: r.type as ToUpdateItem['type'] }));
}

/** The group payments an import recorded. A group the person can't read any more has no name. */
export async function groupPayments(db: Db, userId: string, importId: string): Promise<ImportGroupPayment[]> {
  const rows = await db.all<Omit<ImportGroupPayment, 'open'> & { open: number }>(sql`
    SELECT g.trip_id AS tripId, g.payment_id AS paymentId, g.person_name AS personName,
      coalesce(h.amount_confirmed, g.amount) AS amount, h.status='confirmed' AS open,
      coalesce((SELECT t.name FROM trips t JOIN participants m ON m.trip_id=t.id AND m.user_id=${userId}
        AND m.status='active' WHERE t.id=g.trip_id AND t.delete_after IS NULL LIMIT 1), '') AS tripName
    FROM personal_import_group_payments g
    LEFT JOIN transactions h ON h.root_id=g.payment_id AND h.trip_id=g.trip_id AND h.is_latest=1
    WHERE g.user_id=${userId} AND g.import_id=${importId}
    ORDER BY g.rowid`);
  return rows.map((r) => ({ ...r, open: !!r.open }));
}

export function bankCheckRoutes() {
  const app = new Hono<AppBindings>();

  app.delete('/me/personal/imports/bank/:id/check', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const importId = c.req.param('id');
    const found = await db
      .select({ id: personalImportDetails.importId })
      .from(personalImportDetails)
      .where(and(eq(personalImportDetails.importId, importId), eq(personalImportDetails.userId, user.id)))
      .get();
    if (!found) throw new ApiError('NOT_FOUND', 404, 'Import not found');
    await db.batch(deleteCheckStmts(db, user.id, importId) as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    return c.body(null, 204);
  });

  app.delete('/me/personal/imports/bank/checks', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    // A check is kept while anything of it is left.
    const kept = await db
      .select({ count: sql<number>`count(*)` })
      .from(personalImportDetails)
      .where(
        and(
          eq(personalImportDetails.userId, user.id),
          or(
            isNull(personalImportDetails.linesRemovedAt),
            ne(personalImportDetails.counts, '{}'),
            ne(personalImportDetails.gaps, '[]'),
            ne(personalImportDetails.differences, '[]'),
          ),
        ),
      )
      .get();
    await db.batch(deleteCheckStmts(db, user.id, 'all') as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    return c.json({ deleted: Number(kept?.count ?? 0) });
  });

  app.get('/me/personal/to-update', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    if (!pictureImportFor(c.env.PICTURE_IMPORT_USERS, user.id).pictureImport) {
      throw new ApiError('NOT_FOUND', 404, 'Not found');
    }
    return c.json({ items: await listToUpdate(getDb(c.env), user.id) });
  });

  app.delete('/me/personal/to-update/:transactionId', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    await getDb(c.env)
      .delete(personalEntriesToUpdate)
      .where(
        and(
          eq(personalEntriesToUpdate.userId, user.id),
          eq(personalEntriesToUpdate.transactionId, c.req.param('transactionId')),
        ),
      );
    return c.body(null, 204);
  });

  return app;
}
