import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { memberSid, seedTrip, T, U } from './helpers';
import { postJson, setSharing, switchOn } from './personal-helpers';
import { getDb } from '@cc/api-db/client';
import { sharingPermits } from '@cc/api-db/sharing';
import { runCaptureAi } from '../src/capture/ai/runner';
import { retryUndeliveredSamples } from '../src/capture/samples';

const base = `/api/trips/${T.tripId}`;
const bindings = env as Record<string, unknown>;
const extract = (sid: string) => postJson(`${base}/sport-booking/extract`, sid, {
  imageDataUrl: 'data:image/png;base64,AAAA',
});
const mockGoogle = () => vi.spyOn(globalThis, 'fetch').mockResolvedValue(
  Response.json({ candidates: [{ content: { parts: [{ text: '{"clubName":"Test"}' }] } }] }),
);

beforeEach(async () => {
  await seedTrip();
  await env.DB.prepare("UPDATE trips SET version = version + 1, preset = 'sport'").run();
  bindings.GEMINI_API_KEY = 'test';
  bindings.GEMINI_PLAN = 'paid';
});

afterEach(() => {
  vi.restoreAllMocks();
  delete bindings.GEMINI_API_KEY;
  delete bindings.GEMINI_PLAN;
});

it('pauses sharing during deletion and cancels without restoring waiting work', async () => {
  const id = U.minh;
  const sid = await memberSid(id);
  await switchOn(id);
  await setSharing(id, { messages: 'yes', samples: 'yes', bookingPictures: 'yes' });
  await env.DB.prepare(
    `INSERT INTO capture_samples (id, source, fingerprint, masked_text, reason, created_at, owner_user_id)
     VALUES (?, 'test', ?, 'masked', 'unknown', '2026-12-01', ?)`,
  ).bind(id, id, id).run();
  const spy = mockGoogle();
  const db = getDb(env);
  const checkWaiting = async (count: number) => {
    for (const sql of [
      'SELECT COUNT(*) FROM personal_capture_ai_queue WHERE user_id = ?',
      'SELECT COUNT(*) FROM capture_samples WHERE owner_user_id = ?',
    ]) expect(await env.DB.prepare(sql).bind(id).first('COUNT(*)')).toBe(count);
  };
  await seedQueueRow(id, 'waiting');
  await checkWaiting(1);
  expect((await postJson('/api/me/delete', sid, {})).status).toBe(200);
  await checkWaiting(0);
  const now = new Date(Date.now() + 3600000);
  await runCaptureAi({ ...env, GROQ_API_KEY: 'test' }, now);
  await retryUndeliveredSamples({ ...env, CAPTURE_SAMPLES_WEBHOOK_URL: 'https://example.invalid' }, now);
  expect((await extract(sid)).status).toBe(403);
  expect(spy).not.toHaveBeenCalled();
  for (const purpose of ['messages', 'samples'] as const) {
    expect((await sharingPermits(db, [id], purpose)).has(id)).toBe(false);
  }
  expect((await postJson('/api/me/delete/cancel', sid, {})).status).toBe(204);
  await checkWaiting(0);
  for (const purpose of ['messages', 'samples'] as const) {
    expect((await sharingPermits(db, [id], purpose)).has(id)).toBe(true);
  }
  expect((await extract(sid)).status).toBe(200);
  expect(spy).toHaveBeenCalledTimes(1);
});

async function seedQueueRow(userId: string, itemId: string): Promise<void> {
  const now = '2026-12-09T01:00:00.000Z';
  await env.DB.prepare(
    `INSERT INTO personal_planned_items
     (id, user_id, kind, ref_key, due_on, status, created_on)
     VALUES (?, ?, 'capture', ?, '2026-12-09', 'waiting', '2026-12-09')`,
  )
    .bind(itemId, userId, `ref-${itemId}`)
    .run();

  await env.DB.prepare(
    `INSERT INTO personal_capture_ai_queue
     (item_id, user_id, attempts, next_run_at, created_at)
     VALUES (?, ?, 0, ?, ?)`,
  )
    .bind(itemId, userId, now, now)
    .run();
}
