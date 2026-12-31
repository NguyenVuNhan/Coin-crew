import { sharingPermits } from '@cc/api-db/sharing';
import { sendShared } from '@cc/api-util/outgoing';
import { and, asc, inArray, isNull, lt } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Env } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import { captureSamples } from '@cc/api-db/schema';
import { newId, nowIso } from '@cc/api-util/ids';
import { safeError } from '@cc/api-util/logSafe';
import { fingerprintOf, maskCaptureText, normaliseCaptureText, skeletonOf, tokenizeCapture } from '@cc/api-domain';

const RETRY_BATCH = 50;
const DELIVERED_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Build an idempotent insert statement for a masked capture layout sample.
 * Deduplicated on `(source, fingerprint, reason)` via `ON CONFLICT DO NOTHING`.
 */
export function sampleInsertStmt(
  db: Db,
  args: {
    ownerUserId: string;
    source: string;
    text: string;
    reason: 'unknown' | 'corrected';
    correctedFields?: string[];
    now: string;
  },
): BatchItem<'sqlite'> {
  const maskedText = maskCaptureText(args.text, 'sample');
  const fingerprint = fingerprintOf(
    args.source,
    skeletonOf(tokenizeCapture(normaliseCaptureText(null, args.text))),
  );
  const correctedFieldsJson =
    args.correctedFields && args.correctedFields.length > 0
      ? JSON.stringify(args.correctedFields)
      : null;

  return db
    .insert(captureSamples)
    .values({
      id: newId(),
      ownerUserId: args.ownerUserId,
      source: args.source,
      fingerprint,
      maskedText,
      reason: args.reason,
      correctedFields: correctedFieldsJson,
      createdAt: args.now,
      deliveredAt: null,
    })
    .onConflictDoNothing({
      target: [captureSamples.source, captureSamples.fingerprint, captureSamples.reason],
    }) as unknown as BatchItem<'sqlite'>;
}

/**
 * Sends the samples to the Google Apps Script web app (docs/setup.md §4.11) and marks them delivered
 * on a 2xx. Never throws: D1 keeps undelivered rows and the hourly cron tries again.
 */
export async function deliverSamples(env: Env, ids: string[]): Promise<void> {
  if (!env.CAPTURE_SAMPLES_WEBHOOK_URL || ids.length === 0) return;
  try {
    const db = getDb(env);
    const found = await db.select().from(captureSamples).where(
      and(inArray(captureSamples.id, ids), isNull(captureSamples.deliveredAt)),
    );
    if (found.length === 0) return;

    const owners = [...new Set(found.flatMap((r) => r.ownerUserId ? [r.ownerUserId] : []))];
    const permits = await sharingPermits(db, owners, 'samples');
    const allowed = found.filter((r) => r.ownerUserId && permits.has(r.ownerUserId));
    const denied = found.filter((r) => !r.ownerUserId || !permits.has(r.ownerUserId));
    if (denied.length) {
      await db.delete(captureSamples).where(and(
        inArray(captureSamples.id, denied.map((r) => r.id)), isNull(captureSamples.deliveredAt),
      ));
    }
    if (!allowed.length) return;

    // Only the explicitly listed fields may leave the server.
    const rows = allowed.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      source: r.source,
      fingerprint: r.fingerprint,
      reason: r.reason,
      correctedFields: r.correctedFields ? (JSON.parse(r.correctedFields) as string[]) : null,
      maskedText: r.maskedText,
    }));
    const res = await sendShared('samplesSheet', [...permits.values()], env, env.CAPTURE_SAMPLES_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: env.CAPTURE_SAMPLES_TOKEN ?? '', rows }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.warn(`Capture sample delivery failed with status ${res.status}`);
      return;
    }
    // Apps Script answers 200 even for a wrong token, so only `{ ok: true }` counts as delivered.
    const reply = (await res.json().catch(() => null)) as { ok?: unknown } | null;
    if (reply?.ok !== true) {
      console.warn('Capture sample delivery refused by the Sheet script (check the token)');
      return;
    }
    await db
      .update(captureSamples)
      .set({ deliveredAt: nowIso(), ownerUserId: null })
      .where(inArray(captureSamples.id, rows.map((r) => r.id)));
  } catch (err) {
    console.warn('Capture sample delivery failed', safeError(err));
  }
}

/** Hourly: drop samples delivered over 30 days ago and re-send the oldest undelivered ones. */
export async function retryUndeliveredSamples(env: Env, now: Date): Promise<void> {
  const db = getDb(env);
  await db
    .delete(captureSamples)
    .where(lt(captureSamples.deliveredAt, new Date(now.getTime() - DELIVERED_TTL_MS).toISOString()));

  const pending = await db
    .select({ id: captureSamples.id })
    .from(captureSamples)
    .where(isNull(captureSamples.deliveredAt))
    .orderBy(asc(captureSamples.createdAt))
    .limit(RETRY_BATCH)
    .all();
  await deliverSamples(env, pending.map((r) => r.id));
}
