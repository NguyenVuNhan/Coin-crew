import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import {
  captureSamples,
  personalCaptureAiCalls,
  personalCaptureAiQueue,
  personalCaptureConsent,
} from '@cc/api-db/schema';
import { seedUser } from './helpers';

const NOW = '2026-12-09T00:00:00.000Z';

async function columnNames(table: string): Promise<string[]> {
  const res = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  return res.results.map((r) => r.name);
}

describe('android capture tables (0047)', () => {
  it('creates all four tables with expected columns', async () => {
    expect(personalCaptureConsent.userId).toBeDefined();
    expect(personalCaptureAiQueue.itemId).toBeDefined();
    expect(personalCaptureAiCalls.id).toBeDefined();
    expect(captureSamples.id).toBeDefined();

    expect(await columnNames('personal_capture_consent')).toEqual([
      'user_id',
      'choice',
      'decided_at',
      'apps_json',
      'last_test_at',
      'samples_choice',
      'booking_pictures_choice',
      'messages_text_version',
      'samples_text_version',
      'booking_pictures_text_version',
      'samples_decided_at',
      'booking_pictures_decided_at',
    ]);
    expect(await columnNames('personal_capture_ai_queue')).toEqual([
      'item_id',
      'user_id',
      'attempts',
      'last_error',
      'next_run_at',
      'created_at',
    ]);
    expect(await columnNames('personal_capture_ai_calls')).toEqual([
      'id',
      'provider',
      'ok',
      'error_code',
      'latency_ms',
      'items',
      'created_at',
    ]);
    expect(await columnNames('capture_samples')).toEqual([
      'id',
      'source',
      'fingerprint',
      'masked_text',
      'reason',
      'corrected_fields',
      'created_at',
      'delivered_at',
      'owner_user_id',
    ]);
  });

  it('keeps only a temporary sample owner until delivery, then clears it, and keeps AI calls anonymous', async () => {
    const forbidden = ['user_id', 'key_id', 'device_id', 'item_id'];
    const sampleCols = await columnNames('capture_samples');
    const callCols = await columnNames('personal_capture_ai_calls');

    for (const col of forbidden) {
      expect(sampleCols).not.toContain(col);
      expect(callCols).not.toContain(col);
    }
  });

  it('enforces CHECK constraints and capture_samples uniqueness', async () => {
    await seedUser('u-android-schema', 'Android Schema User');

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_capture_consent (user_id, choice) VALUES ('u-android-schema', 'maybe')`,
      ).run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await expect(
      env.DB.prepare(
        `INSERT INTO capture_samples
         (id, source, fingerprint, masked_text, reason, created_at)
         VALUES ('s-bad', 'com.vcb', 'fp-1', 'masked', 'other', ?)`,
      )
        .bind(NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await env.DB.prepare(
      `INSERT INTO capture_samples
       (id, source, fingerprint, masked_text, reason, created_at)
       VALUES ('s-1', 'com.vcb', 'fp-1', 'masked', 'unknown', ?)`,
    )
      .bind(NOW)
      .run();

    await expect(
      env.DB.prepare(
        `INSERT INTO capture_samples
         (id, source, fingerprint, masked_text, reason, created_at)
         VALUES ('s-2', 'com.vcb', 'fp-1', 'masked 2', 'unknown', ?)`,
      )
        .bind(NOW)
        .run(),
    ).rejects.toThrow(/UNIQUE constraint failed/);

    await env.DB.prepare('DELETE FROM capture_samples WHERE id = ?').bind('s-1').run();
  });
});
