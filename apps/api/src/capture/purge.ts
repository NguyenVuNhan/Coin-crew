import { and, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { Env } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import { safeError } from '@cc/api-util/logSafe';
import {
  personalCaptureCounters,
  personalCaptureRaw,
  personalCaptureSeen,
  personalCaptureTemplates,
  personalPlannedItems,
} from '@cc/api-db/schema';

export const CAPTURE_PURGE_STATEMENT_BUDGET = 45;

const DAY_MS = 86_400_000;
const DISMISSED_RETENTION_DAYS = 30;
const SEEN_RETENTION_DAYS = 365;
const TEMPLATE_RETENTION_DAYS = 180;
const COUNTER_RETENTION_DAYS = 2;
const DISMISSED_BATCH_LIMIT = 30;

/**
 * Hourly capture cleanup job.
 * Runs within CAPTURE_PURGE_STATEMENT_BUDGET statements:
 * 1. Delete raw rows past expires_at
 * 2. Move dismissed capture items older than 30 days to personal_capture_seen then delete
 * 3. Delete seen rows older than 365 days
 * 4. Delete templates unused for 180 days
 * 5. Delete counter rows older than 2 days
 */
export async function purgeCapture(env: Env, now: Date): Promise<void> {
  try {
    const db = getDb(env);
    const nowIso = now.toISOString();
    const cutoff30d = new Date(now.getTime() - DISMISSED_RETENTION_DAYS * DAY_MS).toISOString();
    const cutoff365d = new Date(now.getTime() - SEEN_RETENTION_DAYS * DAY_MS).toISOString();
    const cutoff180d = new Date(now.getTime() - TEMPLATE_RETENTION_DAYS * DAY_MS).toISOString();
    const cutoff2dDate = new Date(now.getTime() - COUNTER_RETENTION_DAYS * DAY_MS)
      .toISOString()
      .slice(0, 10);

    // Reserve 4 statements for the table-wide deletes below.
    let statements = 4;

    await db.batch([
      db.delete(personalCaptureRaw).where(lt(personalCaptureRaw.expiresAt, nowIso)),
      db.delete(personalCaptureSeen).where(lt(personalCaptureSeen.seenAt, cutoff365d)),
      db.delete(personalCaptureTemplates).where(lt(personalCaptureTemplates.lastUsedAt, cutoff180d)),
      db
        .delete(personalCaptureCounters)
        .where(sql`substr(${personalCaptureCounters.window}, 3, 10) < ${cutoff2dDate}`),
    ]);

    while (statements + 3 <= CAPTURE_PURGE_STATEMENT_BUDGET) {
      const oldDismissed = await db
        .select({
          id: personalPlannedItems.id,
          userId: personalPlannedItems.userId,
          refKey: personalPlannedItems.refKey,
        })
        .from(personalPlannedItems)
        .where(
          and(
            eq(personalPlannedItems.kind, 'capture'),
            eq(personalPlannedItems.status, 'dismissed'),
            isNotNull(personalPlannedItems.resolvedAt),
            lt(personalPlannedItems.resolvedAt, cutoff30d),
          ),
        )
        .limit(DISMISSED_BATCH_LIMIT)
        .all();

      statements += 1;
      if (oldDismissed.length === 0) break;

      await db.batch([
        db
          .insert(personalCaptureSeen)
          .values(
            oldDismissed.map((r) => ({
              userId: r.userId,
              refKey: r.refKey,
              seenAt: nowIso,
            })),
          )
          .onConflictDoNothing(),
        db
          .delete(personalPlannedItems)
          .where(
            inArray(
              personalPlannedItems.id,
              oldDismissed.map((r) => r.id),
            ),
          ),
      ]);

      statements += 2;
      if (oldDismissed.length < DISMISSED_BATCH_LIMIT) break;
    }
  } catch (err) {
    console.error('Failed to purge capture data:', safeError(err));
  }
}
