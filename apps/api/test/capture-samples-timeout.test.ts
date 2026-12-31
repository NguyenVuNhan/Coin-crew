import { seedUser } from './helpers';
import { setSharing } from './personal-helpers';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { deliverSamples, retryUndeliveredSamples } from '../src/capture/samples';

const URL_ = 'https://script.example.com/exec';
const sheetEnv = { ...env, CAPTURE_SAMPLES_WEBHOOK_URL: URL_, CAPTURE_SAMPLES_TOKEN: 'tok' };
const CREATED = '2026-12-01T10:00:00.000Z';

async function insert(id: string) {
  await seedUser('owner', 'Test');
  await setSharing('owner', { samples: 'yes' });
  await env.DB.prepare(
    "INSERT INTO capture_samples (owner_user_id, id, source, fingerprint, masked_text, reason, corrected_fields, created_at, delivered_at) VALUES ('owner', ?, 'com.example.bank', ?, 'masked', 'unknown', NULL, ?, NULL)",
  )
    .bind(id, `fp-${id}`, CREATED)
    .run();
}

async function rows(): Promise<{ id: string; delivered_at: string | null }[]> {
  return (
    await env.DB.prepare('SELECT id, delivered_at FROM capture_samples ORDER BY id').all<{
      id: string;
      delivered_at: string | null;
    }>()
  ).results;
}

afterEach(() => vi.restoreAllMocks());

describe('capture sample delivery timeout', () => {
  it('attaches an AbortSignal and leaves timed-out rows undelivered so retryUndeliveredSamples delivers them later', async () => {
    await insert('s-timeout');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new DOMException('The operation timed out', 'TimeoutError'))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }));

    await expect(deliverSamples(sheetEnv, ['s-timeout'])).resolves.toBeUndefined();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(await rows()).toEqual([{ id: 's-timeout', delivered_at: null }]);

    await retryUndeliveredSamples(sheetEnv, new Date('2026-12-01T12:00:00.000Z'));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const updated = await rows();
    expect(updated).toHaveLength(1);
    expect(updated[0]!.id).toBe('s-timeout');
    expect(updated[0]!.delivered_at).not.toBeNull();
  });
});
