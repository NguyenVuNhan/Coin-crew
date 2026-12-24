import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { CaptureItemResult } from '@cc/api-domain';
import type { CaptureKeyCreated } from '@cc/core-capture';
import { call, json, memberSid } from './helpers';
import { postJson, switchOn } from './personal-helpers';
import { purgeCapture } from '../src/capture/purge';

function postCapture(secret: string, body: unknown): Promise<Response> {
  return call('/api/capture/items', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_wallet_credit').run();
  await env.DB.prepare('DELETE FROM personal_capture_flags').run();
  await env.DB.prepare('DELETE FROM personal_capture_raw').run();
  await env.DB.prepare('DELETE FROM personal_capture_seen').run();
  await env.DB.prepare('DELETE FROM personal_capture_counters').run();
  await env.DB.prepare('DELETE FROM personal_capture_templates').run();
  await env.DB.prepare('DELETE FROM personal_capture_accounts').run();
  await env.DB.prepare('DELETE FROM personal_merchant_memory').run();
  await env.DB.prepare('DELETE FROM personal_capture_keys').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('capture purge job', () => {
  it('purges expired raw rows, old dismissed items, old seen rows, unused templates, and old counters', async () => {
    const userId = 'u-purge-1';
    await memberSid(userId, 'PurgeUser');
    await switchOn(userId, 1);

    const now = new Date('2026-11-29T12:00:00.000Z');
    const iso = (daysDelta: number) =>
      new Date(now.getTime() + daysDelta * 86_400_000).toISOString();

    // Seed planned items: 1 old dismissed (35d), 1 recent dismissed (10d), 1 waiting
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO personal_planned_items (id, user_id, kind, ref_key, due_on, status, created_on, resolved_at)
         VALUES (?, ?, 'capture', ?, '2026-10-20', 'dismissed', '2026-10-20', ?)`,
      ).bind('item-old-dismissed', userId, 'sms:VCB:old-1', iso(-35)),
      env.DB.prepare(
        `INSERT INTO personal_planned_items (id, user_id, kind, ref_key, due_on, status, created_on, resolved_at)
         VALUES (?, ?, 'capture', ?, '2026-11-19', 'dismissed', '2026-11-19', ?)`,
      ).bind('item-recent-dismissed', userId, 'sms:VCB:recent-1', iso(-10)),
      env.DB.prepare(
        `INSERT INTO personal_planned_items (id, user_id, kind, ref_key, due_on, status, created_on)
         VALUES (?, ?, 'capture', ?, '2026-11-29', 'waiting', '2026-11-29')`,
      ).bind('item-waiting', userId, 'sms:VCB:wait-1'),
    ]);

    // Seed raw rows: 1 expired, 1 not expired
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO personal_capture_raw (item_id, user_id, raw_text, expires_at) VALUES (?, ?, 'old raw', ?)`,
      ).bind('item-recent-dismissed', userId, iso(-1)),
      env.DB.prepare(
        `INSERT INTO personal_capture_raw (item_id, user_id, raw_text, expires_at) VALUES (?, ?, 'fresh raw', ?)`,
      ).bind('item-waiting', userId, iso(30)),
    ]);

    // Seed seen rows: 1 old (400d), 1 recent (100d)
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO personal_capture_seen (user_id, ref_key, seen_at) VALUES (?, ?, ?)`,
      ).bind(userId, 'seen-old', iso(-400)),
      env.DB.prepare(
        `INSERT INTO personal_capture_seen (user_id, ref_key, seen_at) VALUES (?, ?, ?)`,
      ).bind(userId, 'seen-recent', iso(-100)),
    ]);

    // Seed templates: 1 unused 185d, 1 used 30d
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO personal_capture_templates (id, user_id, source, fingerprint, slots, kind, last_used_at)
         VALUES (?, ?, 'sms:VCB', 'fp-old', '[]', 'payment', ?)`,
      ).bind('tpl-old', userId, iso(-185)),
      env.DB.prepare(
        `INSERT INTO personal_capture_templates (id, user_id, source, fingerprint, slots, kind, last_used_at)
         VALUES (?, ?, 'sms:VCB', 'fp-recent', '[]', 'payment', ?)`,
      ).bind('tpl-recent', userId, iso(-30)),
    ]);

    // Seed counters: old (>2d) and recent (<=2d)
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO personal_capture_counters (scope, window, count) VALUES (?, ?, 5)`,
      ).bind(`user:${userId}`, 'd:2026-11-26'),
      env.DB.prepare(
        `INSERT INTO personal_capture_counters (scope, window, count) VALUES (?, ?, 5)`,
      ).bind(`key:k1`, 'm:2026-11-26T10:00'),
      env.DB.prepare(
        `INSERT INTO personal_capture_counters (scope, window, count) VALUES (?, ?, 2)`,
      ).bind(`user:${userId}`, 'd:2026-11-29'),
    ]);

    await purgeCapture(env, now);

    // Raw: expired gone, fresh kept
    const rawIds = (
      await env.DB.prepare('SELECT item_id FROM personal_capture_raw').all<{ item_id: string }>()
    ).results.map((r) => r.item_id);
    expect(rawIds).toEqual(['item-waiting']);

    // Planned items: old dismissed gone, recent dismissed and waiting kept
    const itemIds = (
      await env.DB.prepare('SELECT id FROM personal_planned_items ORDER BY id').all<{ id: string }>()
    ).results.map((r) => r.id);
    expect(itemIds).toEqual(['item-recent-dismissed', 'item-waiting']);

    // Seen: old gone, recent kept + old dismissed moved to seen
    const seenKeys = (
      await env.DB.prepare('SELECT ref_key FROM personal_capture_seen ORDER BY ref_key').all<{
        ref_key: string;
      }>()
    ).results.map((r) => r.ref_key);
    expect(seenKeys).toEqual(['seen-recent', 'sms:VCB:old-1']);

    // Templates: old gone, recent kept
    const tplIds = (
      await env.DB.prepare('SELECT id FROM personal_capture_templates').all<{ id: string }>()
    ).results.map((r) => r.id);
    expect(tplIds).toEqual(['tpl-recent']);

    // Counters: old (>2d) gone, recent kept
    const counterWindows = (
      await env.DB.prepare('SELECT window FROM personal_capture_counters').all<{ window: string }>()
    ).results.map((r) => r.window);
    expect(counterWindows).toEqual(['d:2026-11-29']);
  });

  it('returns duplicate: true when a purged dismissed message is re-sent', async () => {
    const userId = 'u-purge-dup';
    const sid = await memberSid(userId, 'PurgeDupUser');
    await switchOn(userId, 1);

    const keyCreated = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'Shortcut' }),
    );

    const first = await postCapture(keyCreated.secret, {
      source: 'sms:VCB',
      rawText: 'TK 0011****1234 -50,000VND luc 10:00 01/10/2026. GRAB',
      externalRef: 'vcb-dup-purged',
    });
    expect(first.status).toBe(200);
    const { id: itemId } = await json<CaptureItemResult>(first);

    // Dismiss the item 35 days ago
    const oldResolved = new Date(Date.now() - 35 * 86_400_000).toISOString();
    await env.DB.prepare(
      `UPDATE personal_planned_items SET status = 'dismissed', resolved_at = ? WHERE id = ?`,
    )
      .bind(oldResolved, itemId)
      .run();

    await purgeCapture(env, new Date());

    // Confirm row was purged
    const row = await env.DB.prepare('SELECT id FROM personal_planned_items WHERE id = ?')
      .bind(itemId)
      .first();
    expect(row).toBeNull();

    // Re-send the same message -> must return duplicate: true
    const retry = await postCapture(keyCreated.secret, {
      source: 'sms:VCB',
      rawText: 'TK 0011****1234 -50,000VND luc 10:00 01/10/2026. GRAB',
      externalRef: 'vcb-dup-purged',
    });
    expect(retry.status).toBe(200);
    const retryBody = await json<CaptureItemResult>(retry);
    expect(retryBody.duplicate).toBe(true);
  });
});
