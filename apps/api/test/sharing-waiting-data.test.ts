import { afterEach, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, type CaptureKeyCreated } from '@cc/core-capture';
import { runCaptureAi } from '../src/capture/ai/runner';
import { deliverSamples } from '../src/capture/samples';
import { call, json, memberSid, PID, seedTrip } from './helpers';
import { postJson, setSharing, switchOn } from './personal-helpers';

const sheet = { ...env, CAPTURE_SAMPLES_WEBHOOK_URL: 'https://example.invalid' };
const ai = { ...env, GEMINI_API_KEY: 'test', GROQ_API_KEY: 'test' };
const later = () => new Date(Date.now() + 60_000);
const patch = (sid: string, purpose: string, choice: string) =>
  postJson('/api/me/sharing', sid, { purpose, choice, textVersion: 1 }, 'PATCH');
const queue = async () => (await env.DB.prepare(
  'SELECT user_id FROM personal_capture_ai_queue ORDER BY created_at',
).all<{ user_id: string }>()).results.map((row) => row.user_id);
const sample = (id: string) => env.DB.prepare(
  'SELECT owner_user_id, delivered_at FROM capture_samples WHERE id = ?',
).bind(id).first();

afterEach(() => { vi.restoreAllMocks(); });

async function waiting(id: string, owner: string | null = id) {
  const sid = await memberSid(id);
  await switchOn(id);
  await setSharing(id, { messages: 'yes', samples: 'yes' });
  await env.DB.prepare(
    `INSERT INTO capture_samples (id, source, fingerprint, masked_text, reason, created_at, owner_user_id)
     VALUES (?, 'test', ?, 'masked', 'unknown', '2026-12-01', ?)`,
  ).bind(id, id, owner).run();
  return sid;
}

async function enqueue(id: string, order: number) {
  const sid = await memberSid(id);
  await switchOn(id);
  await setSharing(id, { messages: 'yes' });
  const { secret } = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'Test' }),
  );
  const res = await call('/api/capture/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
    body: [CAPTURE_LINE_MAGIC, 'com.VCB', String(Date.UTC(2026, 11, 9, 2, 0, order)),
      'Test', 'Tai khoan vua co bien dong. Mo ung dung de xem chi tiet'].join('\n'),
  });
  expect(res.status).toBe(200);
  await env.DB.prepare('UPDATE personal_capture_ai_queue SET created_at = ? WHERE user_id = ?')
    .bind(`2026-12-0${order}`, id).run();
  return sid;
}

function mockPayment() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    const content = JSON.stringify({ items: [{
      i: 0, amount: '50000', currency: 'USD', direction: 'out', merchant: 'Test',
      occurred_at: null, account_last4: '1234', not_payment: false,
    }] });
    return Response.json({ choices: [{ message: { content } }] });
  });
}

it.each(['old', 'new'])('%s no removes only the owner’s queue and waiting samples', async (route) => {
  const sid = await waiting('a');
  await waiting('b');
  await enqueue('a', 1);
  await enqueue('b', 2);
  expect(await queue()).toEqual(['a', 'b']);
  if (route === 'old') await postJson('/api/me/personal/capture/consent', sid, { choice: 'no' }, 'PUT');
  else {
    await patch(sid, 'messages', 'no');
    await patch(sid, 'samples', 'no');
  }
  expect(await queue()).toEqual(['b']);
  expect(await sample('a')).toBeNull();
  expect(await sample('b')).toBeTruthy();
});

it('only a new effective yes clears the queue', async () => {
  const sid = await enqueue('a', 1);
  await patch(sid, 'messages', 'yes');
  expect(await queue()).toEqual(['a']);
  await env.DB.prepare('UPDATE personal_capture_consent SET messages_text_version = 0').run();
  await patch(sid, 'messages', 'yes');
  expect(await queue()).toEqual([]);
});

it('clears outdated, refused and disabled rows without sending', async () => {
  await enqueue('a', 1);
  await enqueue('b', 2);
  await enqueue('c', 3);
  await env.DB.prepare("UPDATE personal_capture_consent SET messages_text_version = 0 WHERE user_id = 'a'").run();
  await setSharing('b', { messages: 'no' });
  await switchOn('c', 0);
  const spy = mockPayment();
  await runCaptureAi(ai, later());
  expect(spy).not.toHaveBeenCalled();
  expect(await queue()).toEqual([]);
});

it('processes the oldest three people via Groq without a paid Gemini plan, then the rest', async () => {
  for (const n of [4, 2, 1, 3]) await enqueue(`u${n}`, n);
  const spy = mockPayment();
  await runCaptureAi(ai, later());
  expect(spy).toHaveBeenCalledTimes(3);
  expect(spy.mock.calls.every(([url]) => String(url).includes('api.groq.com'))).toBe(true);
  expect(await queue()).toEqual(['u4']);
  await runCaptureAi(ai, new Date(Date.now() + 3_600_000));
  expect(spy).toHaveBeenCalledTimes(4);
  expect(await queue()).toEqual([]);
});

it('keeps a full run of successful payment readings with group lookups below 50 calls', async () => {
  await seedTrip();
  for (const [index, pid] of [PID.A, PID.B, PID.C].entries()) {
    const id = `user-${index}`;
    await enqueue(id, index + 1);
    await env.DB.prepare('UPDATE participants SET user_id = ? WHERE id = ?').bind(id, pid).run();
  }
  const spy = mockPayment();
  // Count D1 round trips. Statements prepared for a batch travel in a single request.
  const prepare = vi.spyOn(env.DB, 'prepare');
  const batch = vi.spyOn(env.DB, 'batch');
  await runCaptureAi({ ...ai, GEMINI_PLAN: 'paid' }, later());
  const calls = prepare.mock.calls.length + spy.mock.calls.length
    + batch.mock.calls.reduce((n, [statements]) => n + 1 - statements.length, 0);
  expect(spy).toHaveBeenCalledTimes(6);
  expect(calls).toBeLessThan(50);
  expect(await queue()).toEqual([]);
  expect(await env.DB.prepare("SELECT count(*) FROM personal_planned_items WHERE json_extract(meta,'$.ai') = 1")
    .first('count(*)')).toBe(3);
});

it('keeps the owner on failure and erases it on success without sending it', async () => {
  await waiting('sample');
  const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ok: true }));
  await deliverSamples(sheet, ['sample']);
  expect(await sample('sample')).toEqual({ owner_user_id: 'sample', delivered_at: null });
  await deliverSamples(sheet, ['sample']);
  expect(await sample('sample')).toEqual({ owner_user_id: null, delivered_at: expect.any(String) });
  expect(String(spy.mock.calls[1]?.[1]?.body)).not.toMatch(/owner|userId/);
});

it('deletes ownerless or unpermitted waiting samples without sending', async () => {
  await waiting('a', null);
  await waiting('b');
  await setSharing('b', { samples: 'no' });
  const spy = mockPayment();
  await deliverSamples(sheet, ['a', 'b']);
  expect(spy).not.toHaveBeenCalled();
  expect(await sample('a')).toBeNull();
  expect(await sample('b')).toBeNull();
});

it('a no followed by yes cannot revive an old sample', async () => {
  const sid = await waiting('a');
  await patch(sid, 'samples', 'no');
  await patch(sid, 'samples', 'yes');
  const spy = mockPayment();
  await deliverSamples(sheet, ['a']);
  expect(spy).not.toHaveBeenCalled();
  expect(await sample('a')).toBeNull();
});

it('deleting an account removes its waiting samples', async () => {
  await waiting('a');
  await env.DB.prepare("DELETE FROM users WHERE id = 'a'").run();
  expect(await sample('a')).toBeNull();
});
