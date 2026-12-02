import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Env } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  personalAllocPlanDayTriggers,
  personalAllocPlans,
  personalPlannedItems,
  userPersonalSettings,
} from '@cc/api-db/schema';
import { newId } from '@cc/api-util/ids';
import { vnDate } from '@cc/core';

const PICK_LIMIT = 40;

/**
 * Queues one `alloc_suggestion` planned item per allocation plan whose fixed day-of-month
 * trigger matches `now` (in VN time), for users with the personal area enabled (spec §15 L3).
 * Uses `ref_key = <planId>:day:<YYYY-MM-DD>` with `ON CONFLICT DO NOTHING` so it is queued once.
 * Skips already-queued plans in SQL and orders by `plan_id` so >40 plans are not starved across ticks.
 *
 * §13 cost: 1 pick query + 1 batch of up to 40 inserts (<= 41 statements);
 * reads <= 40 matching trigger rows (+ joined plan/settings/planned index lookups), writes <= 40 rows.
 */
export async function runAllocDayTriggers(
  env: Env,
  now: Date,
): Promise<{ queued: number; statements: number }> {
  const today = vnDate(now);
  const day = Number(today.slice(8, 10));
  if (!Number.isInteger(day) || day < 1 || day > 28) {
    return { queued: 0, statements: 0 };
  }

  const db = getDb(env);
  const matches = await db
    .select({
      planId: personalAllocPlanDayTriggers.planId,
      userId: personalAllocPlanDayTriggers.userId,
      triggerWalletId: personalAllocPlans.triggerWalletId,
    })
    .from(personalAllocPlanDayTriggers)
    .innerJoin(
      personalAllocPlans,
      eq(personalAllocPlans.id, personalAllocPlanDayTriggers.planId),
    )
    .innerJoin(
      userPersonalSettings,
      eq(userPersonalSettings.userId, personalAllocPlanDayTriggers.userId),
    )
    .leftJoin(
      personalPlannedItems,
      and(
        eq(personalPlannedItems.userId, personalAllocPlanDayTriggers.userId),
        eq(personalPlannedItems.kind, 'alloc_suggestion'),
        eq(
          personalPlannedItems.refKey,
          sql`${personalAllocPlanDayTriggers.planId} || ':day:' || ${today}`,
        ),
      ),
    )
    .where(
      and(
        eq(personalAllocPlanDayTriggers.day, day),
        eq(userPersonalSettings.enabled, 1),
        isNull(personalPlannedItems.id),
      ),
    )
    .orderBy(asc(personalAllocPlanDayTriggers.planId))
    .limit(PICK_LIMIT)
    .all();

  if (matches.length === 0) {
    return { queued: 0, statements: 1 };
  }

  const stmts: BatchItem<'sqlite'>[] = matches.map((m) => {
    const refKey = `${m.planId}:day:${today}`;
    const meta = {
      planId: m.planId,
      amount: 0,
      sourceWalletId: m.triggerWalletId,
      trigger: 'day',
      day,
    };
    return db
      .insert(personalPlannedItems)
      .values({
        id: newId(),
        userId: m.userId,
        kind: 'alloc_suggestion',
        refKey,
        ruleId: null,
        dueOn: today,
        draft: null,
        meta: JSON.stringify(meta),
        status: 'waiting',
        transactionId: null,
        createdOn: today,
        resolvedAt: null,
      })
      .onConflictDoNothing() as unknown as BatchItem<'sqlite'>;
  });

  const results = await db.batch(stmts as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
  let queued = 0;
  for (const res of results) {
    const changes = (res as { meta?: { changes?: number } } | null)?.meta?.changes;
    if (typeof changes === 'number') {
      queued += changes;
    }
  }

  return { queued, statements: 1 + stmts.length };
}
