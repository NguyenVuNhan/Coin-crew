import { seedUser } from './helpers';
import { setSharing } from './personal-helpers';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { deliverSamples, retryUndeliveredSamples } from '../src/capture/samples';

const URL_ = 'https://script.example.com/exec';
const sheetEnv = { ...env, CAPTURE_SAMPLES_WEBHOOK_URL: URL_, CAPTURE_SAMPLES_TOKEN: 'tok' };
const CREATED = '2026-12-01T10:00:00.000Z';

async function insert(id: string, deliveredAt: string | null = null, correctedFields: string | null = null) {
  await seedUser('owner', 'Test');
  await setSharing('owner', { samples: 'yes' });
  await env.DB.prepare(
    "INSERT INTO capture_samples (owner_user_id, id, source, fingerprint, masked_text, reason, corrected_fields, created_at, delivered_at) VALUES ('owner', ?, 'com.example.bank', ?, 'masked', ?, ?, ?, ?)",
  ).bind(id, `fp-${id}`, correctedFields ? 'corrected' : 'unknown', correctedFields, CREATED, deliveredAt).run();
}

async function rows(): Promise<{ id: string; delivered_at: string | null }[]> {
  return (
    await env.DB.prepare('SELECT id, delivered_at FROM capture_samples ORDER BY id').all<{ id: string; delivered_at: string | null }>()
  ).results;
}

function mockSheet(status = 200) {
  const bodies: { token: string; rows: Record<string, unknown>[] }[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== URL_) throw new Error(`unexpected fetch ${url}`);
    bodies.push(JSON.parse(String(init?.body)));
    return new Response('{"ok":true}', { status });
  });
  return { spy, bodies };
}

afterEach(() => vi.restoreAllMocks());

describe('capture sample delivery', () => {
  it('with the URL unset, fetches nothing and keeps the rows', async () => {
    await insert('s1');
    const { spy } = mockSheet();
    const unset = { ...env, CAPTURE_SAMPLES_WEBHOOK_URL: undefined };
    await deliverSamples(unset, ['s1']);
    await retryUndeliveredSamples(unset, new Date('2026-12-01T12:00:00.000Z'));
    expect(spy).not.toHaveBeenCalled();
    expect(await rows()).toEqual([{ id: 's1', delivered_at: null }]);
  });

  it('a 2xx marks the rows delivered and posts exactly the seven columns', async () => {
    await insert('s1');
    await insert('s2', null, '["amount","merchant"]');
    const { bodies } = mockSheet();
    await deliverSamples(sheetEnv, ['s1', 's2']);

    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.token).toBe('tok');
    const shared = { createdAt: CREATED, source: 'com.example.bank', maskedText: 'masked' };
    expect(bodies[0]!.rows.sort((a, b) => String(a.id).localeCompare(String(b.id)))).toStrictEqual([
      { ...shared, id: 's1', fingerprint: 'fp-s1', reason: 'unknown', correctedFields: null },
      { ...shared, id: 's2', fingerprint: 'fp-s2', reason: 'corrected', correctedFields: ['amount', 'merchant'] },
    ]);
    for (const row of await rows()) expect(row.delivered_at).not.toBeNull();
  });

  it('a 500 leaves the rows undelivered', async () => {
    await insert('s1');
    const { spy } = mockSheet(500);
    await expect(deliverSamples(sheetEnv, ['s1'])).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await rows()).toEqual([{ id: 's1', delivered_at: null }]);
  });

  it('a 200 with ok:false (wrong token) leaves the rows undelivered', async () => {
    await insert('s1');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"ok":false}', { status: 200 }));
    await deliverSamples(sheetEnv, ['s1']);
    expect(await rows()).toEqual([{ id: 's1', delivered_at: null }]);
  });

  it('purges rows delivered more than 30 days ago', async () => {
    await insert('old', '2026-11-01T11:00:00.000Z');
    await insert('recent', '2026-11-03T11:00:00.000Z');
    await insert('waiting');
    const { bodies } = mockSheet();
    await retryUndeliveredSamples(sheetEnv, new Date('2026-12-02T12:00:00.000Z'));

    expect((await rows()).map((r) => r.id)).toEqual(['recent', 'waiting']);
    expect(bodies.map((b) => b.rows.map((r) => r.id))).toEqual([['waiting']]);
  });
});
