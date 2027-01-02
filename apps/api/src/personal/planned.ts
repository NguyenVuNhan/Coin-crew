import { inboxColumns } from './bankChecks';
import { Hono, type Context } from 'hono';
import { and, asc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalPlannedItems,
  personalRecurringRules,
  personalTransactions,
  personalWallets,
} from '@cc/api-db/schema';
import { markReachedGoals } from '@cc/api-db/savingGoals';
import { personalBumpStatement, personalVersionExpr } from '@cc/api-db/personalSync';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import { detectRepeat } from '@cc/api-domain';
import {
  vnDate,
  type ConfirmPlannedInput,
  type EntryView,
  type PersonalActivityOrigin,
  type PlannedItemsResponse,
  type PlannedItemView,
  type RecurringDraft,
  type RecurringSchedule,
} from '@cc/core';
import type { ActivityLogOption } from './activityLog';
import { parseEntryInput } from './entryInput';
import { prepareEntryWrite } from './entryWrite';
import { resumeRuleStmts } from './recurring';
import { draftToEntryInput } from './recurringApply';
import { captureKindHandler } from './inbox';

export type PlannedItemRow = typeof personalPlannedItems.$inferSelect;

// NOT NULL is checked before conflict resolution. A missing or resolved
// item aborts the whole batch, even if it disappeared after the read.
export function confirmWaiting(db: Db, item: PlannedItemRow, transactionId: string | null, resolvedAt: string) {
  const p = personalPlannedItems;
  const hadBankWords = Boolean(
    item.meta && typeof (JSON.parse(item.meta) as { bankWords?: unknown }).bankWords === 'string',
  );
  return db.insert(p).values({
    ...item,
    status: sql`(SELECT 'confirmed' FROM personal_planned_items
      WHERE id=${item.id} AND user_id=${item.userId} AND status='waiting'
        ${hadBankWords ? sql`AND json_extract(meta, '$.bankWords') IS NOT NULL` : sql``})`,
  }).onConflictDoUpdate({
    target: p.id,
    set: { status: 'confirmed', transactionId, resolvedAt },
  });
}

export function alreadyResolved(err: unknown) {
  return isDbError(err, 'UNIQUE') || isDbError(err, 'NOT NULL constraint failed: personal_planned_items.status');
}

export interface PlannedConfirmOptions {
  activity?: ActivityLogOption | false;
  device?: string | null;
}

export interface PlannedKindHandler {
  confirm(
    db: Db,
    userId: string,
    item: PlannedItemRow,
    body: ConfirmPlannedInput,
    now: string,
    opts?: PlannedConfirmOptions,
  ): Promise<{ transactionId: string | null; extra: BatchItem<'sqlite'>[]; entries?: EntryView[] }>;
}

export const plannedKinds: Record<string, PlannedKindHandler> = {
  recurring_occurrence: {
    async confirm(db, userId, item, body, now, opts) {
      let entryInput = body.entry;
      if (!entryInput) {
        if (!item.draft) {
          throw new ApiError('VALIDATION', 422, 'Missing draft');
        }
        const draft = JSON.parse(item.draft) as RecurringDraft;
        entryInput = draftToEntryInput(draft, item.dueOn);
      }

      const origin: PersonalActivityOrigin =
        entryInput.type === 'expense' && entryInput.loanAllocation ? 'loan' : 'recurring';

      const prepared = await prepareEntryWrite(db, userId, entryInput, {
        source: 'recurring',
        externalRef: item.refKey,
        now,
        activity: opts?.activity ?? { origin, device: opts?.device ?? null },
      });

      const today = vnDate(new Date(now));
      const extra: BatchItem<'sqlite'>[] = [
        personalBumpStatement(db, userId),
        ...prepared.items(personalVersionExpr(userId)),
        markReachedGoals(db, userId),
      ];

      if (item.ruleId) {
        extra.push(
          db
            .update(personalRecurringRules)
            .set({ lastConfirmedOn: today, updatedAt: now })
            .where(
              and(
                eq(personalRecurringRules.id, item.ruleId),
                eq(personalRecurringRules.userId, userId),
              ),
            ) as unknown as BatchItem<'sqlite'>,
        );
      }

      return { transactionId: prepared.entries[0]!.id, extra, entries: prepared.entries };
    },
  },

  recurring_checkin: {
    async confirm(db, userId, item, _body, now) {
      const today = vnDate(new Date(now));
      const extra: BatchItem<'sqlite'>[] = item.ruleId
        ? [
            db
              .update(personalRecurringRules)
              .set({ lastConfirmedOn: today, updatedAt: now })
              .where(
                and(
                  eq(personalRecurringRules.id, item.ruleId),
                  eq(personalRecurringRules.userId, userId),
                ),
              ) as unknown as BatchItem<'sqlite'>,
          ]
        : [];
      return { transactionId: null, extra };
    },
  },

  recurring_paused: {
    async confirm(db, userId, item, _body, now) {
      if (!item.ruleId) {
        return { transactionId: null, extra: [] };
      }
      const rule = await db
        .select({
          id: personalRecurringRules.id,
          schedule: personalRecurringRules.schedule,
        })
        .from(personalRecurringRules)
        .where(
          and(
            eq(personalRecurringRules.id, item.ruleId),
            eq(personalRecurringRules.userId, userId),
          ),
        )
        .get();
      if (!rule) {
        return { transactionId: null, extra: [] };
      }
      const schedule = JSON.parse(rule.schedule) as RecurringSchedule;
      const today = vnDate(new Date(now));
      const { stmts } = resumeRuleStmts(db, userId, rule.id, schedule, today, now);
      return { transactionId: null, extra: stmts };
    },
  },

  rule_suggestion: {
    async confirm() {
      return { transactionId: null, extra: [] };
    },
  },

  capture: captureKindHandler,
  alloc_suggestion: {
    async confirm() {
      return { transactionId: null, extra: [] };
    },
  },

  alloc_transfer: {
    async confirm(db, userId, item, body, now, opts) {
      let entryInput = body.entry;
      if (!entryInput) {
        if (!item.draft) {
          throw new ApiError('VALIDATION', 422, 'Missing draft');
        }
        const draft = JSON.parse(item.draft) as RecurringDraft;
        entryInput = draftToEntryInput(draft, item.dueOn);
      }

      if (entryInput.type !== 'transfer') {
        throw new ApiError('VALIDATION', 422, 'alloc_transfer must be a transfer');
      }

      const toWallet = await db
        .select({ currency: personalWallets.currency })
        .from(personalWallets)
        .where(
          and(eq(personalWallets.id, entryInput.toWalletId), eq(personalWallets.userId, userId)),
        )
        .get();

      const providedAmountReceived =
        body.entry?.type === 'transfer' ? body.entry.amountReceived : undefined;
      if (toWallet && toWallet.currency !== 'VND' && providedAmountReceived === undefined) {
        throw new ApiError('VALIDATION', 422, 'amountReceived is required for non-VND destination');
      }

      const prepared = await prepareEntryWrite(db, userId, entryInput, {
        source: 'allocation',
        externalRef: item.refKey,
        now,
        activity: opts?.activity ?? { origin: 'allocation', device: opts?.device ?? null },
      });

      const extra: BatchItem<'sqlite'>[] = [
        personalBumpStatement(db, userId),
        ...prepared.items(personalVersionExpr(userId)),
        markReachedGoals(db, userId),
      ];

      const inEntry = prepared.entries.find((e) => e.type === 'transfer_in');
      return {
        transactionId: inEntry?.id ?? prepared.entries[0]!.id,
        extra,
        entries: prepared.entries,
      };
    },
  },
};

function toPlannedItemView(row: PlannedItemRow): PlannedItemView {
  return {
    id: row.id,
    kind: row.kind as PlannedItemView['kind'],
    ruleId: row.ruleId ?? null,
    dueOn: row.dueOn,
    draft: row.draft ? (JSON.parse(row.draft) as RecurringDraft) : null,
    status: row.status as PlannedItemView['status'],
    meta: row.meta ? (JSON.parse(row.meta) as Record<string, unknown>) : null,
    createdOn: row.createdOn,
  };
}

async function parseOptionalJson(c: Context): Promise<Record<string, unknown>> {
  const text = await c.req.text();
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
}

export function plannedRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // Query cost: 1
  app.get('/me/personal/planned', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);

    const rows = await db
      .select(inboxColumns(c.env, user.id, new Date().toISOString(), true))
      .from(personalPlannedItems)
      .where(
        and(
          eq(personalPlannedItems.userId, user.id),
          eq(personalPlannedItems.status, 'waiting'),
        ),
      )
      .orderBy(asc(personalPlannedItems.dueOn), asc(personalPlannedItems.createdOn))
      .all();

    const body: PlannedItemsResponse = {
      items: rows.map(toPlannedItemView),
    };
    return c.json(body, 200);
  });

  // Query cost: <= 12 plus entry writes
  app.post('/me/personal/planned/:id/confirm', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const rawBody = await parseOptionalJson(c);
    const body: ConfirmPlannedInput =
      rawBody.entry !== undefined ? { entry: parseEntryInput(rawBody.entry) } : {};

    const db = getDb(c.env);
    const now = new Date().toISOString();
    const item = await db
      .select(inboxColumns(c.env, user.id, now))
      .from(personalPlannedItems)
      .where(and(eq(personalPlannedItems.id, id), eq(personalPlannedItems.userId, user.id)))
      .get();

    if (!item) {
      throw new ApiError('NOT_FOUND', 404, 'Planned item not found');
    }
    if (item.status !== 'waiting') {
      throw new ApiError('ALREADY_RESOLVED', 409, 'Planned item already resolved');
    }

    const handler = plannedKinds[item.kind];
    if (!handler) {
      throw new ApiError('VALIDATION', 422, 'Unknown planned item kind');
    }

    const { transactionId, extra } = await handler.confirm(db, user.id, item, body, now, {
      device: c.get('deviceHash') ?? null,
    });

    const updateItemStmt = confirmWaiting(db, item, transactionId, now);

    try {
      await db.batch([updateItemStmt, ...extra] as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    } catch (err) {
      if (alreadyResolved(err)) {
        throw new ApiError('ALREADY_RESOLVED', 409, 'Planned item already resolved');
      }
      throw err;
    }

    return c.json({ ok: true, transactionId }, 200);
  });

  // Query cost: <= 4
  app.post('/me/personal/planned/:id/skip', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);

    const item = await db
      .select()
      .from(personalPlannedItems)
      .where(and(eq(personalPlannedItems.id, id), eq(personalPlannedItems.userId, user.id)))
      .get();

    if (!item) {
      throw new ApiError('NOT_FOUND', 404, 'Planned item not found');
    }
    if (item.status !== 'waiting') {
      throw new ApiError('ALREADY_RESOLVED', 409, 'Planned item already resolved');
    }

    const now = new Date().toISOString();
    const nextStatus = item.kind === 'recurring_occurrence' ? 'skipped' : 'dismissed';

    const stmts: BatchItem<'sqlite'>[] = [
      db
        .update(personalPlannedItems)
        .set({ status: nextStatus, resolvedAt: now })
        .where(
          and(
            eq(personalPlannedItems.id, item.id),
            eq(personalPlannedItems.userId, user.id),
            eq(personalPlannedItems.status, 'waiting'),
          ),
        ) as unknown as BatchItem<'sqlite'>,
    ];

    if (item.kind === 'recurring_checkin' && item.ruleId) {
      stmts.push(
        db
          .update(personalRecurringRules)
          .set({
            status: 'paused',
            pausedReason: 'manual',
            updatedAt: now,
          })
          .where(
            and(
              eq(personalRecurringRules.id, item.ruleId),
              eq(personalRecurringRules.userId, user.id),
            ),
          ) as unknown as BatchItem<'sqlite'>,
      );
    }

    await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);

    return c.json({ ok: true }, 200);
  });

  return app;
}

/** The same day of the month before (clamped to that month's last day). */
function sameDayLastMonth(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const py = m === 1 ? (y ?? 1970) - 1 : (y ?? 1970);
  const pm = m === 1 ? 12 : (m ?? 1) - 1;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const pd = Math.min(d ?? 1, last);
  return `${String(py).padStart(4, '0')}-${String(pm).padStart(2, '0')}-${String(pd).padStart(2, '0')}`;
}

function subtractDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) - days));
  const ry = String(dt.getUTCFullYear()).padStart(4, '0');
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

/**
 * Query cost: <= 5. Suggests a recurring rule when repeated manual entries match a monthly or weekly pattern.
 * Two cheap LIMIT 1 probes come first (a similar amount around the same day last month, or exactly a week ago);
 * the 100-day read runs only when one of them hits, so a busy category costs few rows per save.
 */
export async function maybeSuggestRule(
  db: Db,
  userId: string,
  entry: EntryView,
  today: string,
): Promise<void> {
  if (
    (entry.type !== 'expense' && entry.type !== 'income') ||
    !entry.categoryId ||
    entry.amount <= 0
  ) {
    return;
  }

  const sameCandidate = and(
    eq(personalTransactions.userId, userId),
    eq(personalTransactions.categoryId, entry.categoryId),
    eq(personalTransactions.type, entry.type),
    eq(personalTransactions.walletId, entry.walletId),
    // |amount - x| * 10 <= x, as a range so the index can seek it (amounts are whole numbers).
    gte(personalTransactions.amount, entry.amount - Math.floor(entry.amount / 10)),
    lte(personalTransactions.amount, entry.amount + Math.floor(entry.amount / 10)),
  );
  const lastMonthDay = sameDayLastMonth(entry.date);
  const monthProbe = await db
    .select({ id: personalTransactions.id })
    .from(personalTransactions)
    .where(
      and(
        sameCandidate,
        // "+date" keeps SQLite on personal_tx_wallet_cat_amount_idx instead of the wallet/date index.
        sql`+${personalTransactions.date} >= ${subtractDaysYmd(lastMonthDay, 3)}`,
        sql`+${personalTransactions.date} <= ${subtractDaysYmd(lastMonthDay, -3)}`,
      ),
    )
    .limit(1)
    .all();
  if (monthProbe.length === 0) {
    const weekProbe = await db
      .select({ id: personalTransactions.id })
      .from(personalTransactions)
      .where(and(sameCandidate, sql`+${personalTransactions.date} = ${subtractDaysYmd(entry.date, 7)}`))
      .limit(1)
      .all();
    if (weekProbe.length === 0) return;
  }

  const cutoff = subtractDaysYmd(entry.date, 100);
  const rows = await db
    .select({
      date: personalTransactions.date,
      amount: personalTransactions.amount,
    })
    .from(personalTransactions)
    .where(
      and(
        eq(personalTransactions.userId, userId),
        eq(personalTransactions.type, entry.type),
        eq(personalTransactions.categoryId, entry.categoryId),
        eq(personalTransactions.walletId, entry.walletId),
        gte(personalTransactions.date, cutoff),
        lte(personalTransactions.date, entry.date),
      ),
    )
    .all();

  const detected = detectRepeat(rows, { date: entry.date, amount: entry.amount });
  if (!detected) return;

  const existingRules = await db
    .select({
      draft: personalRecurringRules.draft,
    })
    .from(personalRecurringRules)
    .where(
      and(
        eq(personalRecurringRules.userId, userId),
        eq(personalRecurringRules.type, entry.type),
        inArray(personalRecurringRules.status, ['active', 'paused']),
      ),
    )
    .all();

  for (const r of existingRules) {
    const d = JSON.parse(r.draft) as RecurringDraft;
    if (
      d.categoryId === entry.categoryId &&
      d.walletId === entry.walletId &&
      Math.abs(d.amount - detected.amount) * 10 <= detected.amount
    ) {
      return;
    }
  }

  const band = Math.round(Math.log(detected.amount) / Math.log(1.1));
  const refKey = `${entry.categoryId}:${entry.walletId}:${band}`;
  const count = detected.schedule.unit === 'month' ? 3 : 4;
  const draft: RecurringDraft = {
    type: entry.type,
    walletId: entry.walletId,
    categoryId: entry.categoryId,
    amount: detected.amount,
    tags: entry.tags,
    note: entry.note,
    excludeFromReports: entry.excludeFromReports,
  };
  const meta = {
    pattern: {
      schedule: detected.schedule,
      amount: detected.amount,
      categoryId: entry.categoryId,
      walletId: entry.walletId,
      type: entry.type,
      count,
    },
  };

  await db
    .insert(personalPlannedItems)
    .values({
      id: newId(),
      userId,
      kind: 'rule_suggestion',
      refKey,
      ruleId: null,
      dueOn: today,
      draft: JSON.stringify(draft),
      meta: JSON.stringify(meta),
      status: 'waiting',
      transactionId: null,
      createdOn: today,
      resolvedAt: null,
    })
    .onConflictDoNothing()
    .run();
}
