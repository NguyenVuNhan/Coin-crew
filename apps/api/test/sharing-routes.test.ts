import { afterEach, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { SharingPurpose, SharingView } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { postJson, setSharing, switchOn } from './personal-helpers';

const path = '/api/me/sharing';
const get = (sid: string) => call(path, { headers: { Cookie: `sid=${sid}` } }).then(json<SharingView>);
const patch = (sid: string, purpose: SharingPurpose, choice = 'yes', textVersion = 1) =>
  postJson(path, sid, { purpose, choice, textVersion }, 'PATCH');
const old = (sid: string, choice: string) =>
  postJson('/api/me/personal/capture/consent', sid, { choice }, 'PUT');
const bindings = env as Record<string, unknown>;

afterEach(() => {
  for (const key of ['GEMINI_API_KEY', 'GEMINI_PLAN', 'GROQ_API_KEY', 'CAPTURE_SAMPLES_WEBHOOK_URL']) {
    delete bindings[key];
  }
});

it('requires sign-in but not a spending book, and starts with no answers', async () => {
  expect((await call(path)).status).toBe(401);
  expect((await postJson(path, null, {}, 'PATCH')).status).toBe(401);
  const sid = await memberSid('a');
  expect(await get(sid)).toMatchObject({
    answers: { messages: null, samples: null, bookingPictures: null }, askAgain: [],
  });
  expect((await patch(sid, 'samples')).status).toBe(200);
  expect((await get(sid)).answers).toEqual({ messages: null, samples: 'yes', bookingPictures: null });
  const row = await env.DB.prepare('SELECT samples_decided_at FROM personal_capture_consent').first();
  expect(row?.samples_decided_at).toBeTruthy();
});

it('keeps accounts separate', async () => {
  const a = await memberSid('a');
  const b = await memberSid('b');
  await patch(a, 'messages');
  expect((await get(b)).answers.messages).toBeNull();
  await patch(b, 'messages', 'no');
  expect((await get(a)).answers.messages).toBe('yes');
});

it('rejects bad input and stale yes, accepts a stale no', async () => {
  const sid = await memberSid('a');
  for (const body of [null, {}, { purpose: 'other', choice: 'yes', textVersion: 1 },
    { purpose: 'samples', choice: 'maybe', textVersion: 1 }, { purpose: 'messages', choice: 'yes' }]) {
    const r = await postJson(path, sid, body, 'PATCH');
    expect(r.status).toBe(422);
    expect(await r.json()).toMatchObject({ error: { code: 'VALIDATION' } });
  }
  const res = await patch(sid, 'messages', 'yes', 0);
  expect(res.status).toBe(409);
  expect(await res.json()).toMatchObject({ error: { code: 'CONFLICT' } });
  expect(await env.DB.prepare('SELECT * FROM personal_capture_consent').first()).toBeNull();
  expect((await patch(sid, 'messages', 'no', 0)).status).toBe(200);
  expect((await get(sid)).answers.messages).toBe('no');
});

it('asks again only when configured, and ignores a key without a paid plan', async () => {
  const sid = await memberSid('a');
  await setSharing('a', { messages: 'yes' });
  await env.DB.prepare('UPDATE personal_capture_consent SET messages_text_version = 0').run();
  bindings.GEMINI_API_KEY = 'test';
  expect(await get(sid)).toMatchObject({
    available: { messages: false, samples: false, bookingPictures: false }, askAgain: [],
  });
  bindings.GROQ_API_KEY = 'test';
  expect((await get(sid)).askAgain).toEqual(['messages']);
  delete bindings.GROQ_API_KEY;
  bindings.GEMINI_PLAN = 'paid';
  bindings.CAPTURE_SAMPLES_WEBHOOK_URL = 'https://example.invalid';
  expect(await get(sid)).toMatchObject({
    available: { messages: true, samples: true, bookingPictures: true }, askAgain: ['messages'],
  });
});

it('an old yes neither grants nor revokes a current yes, and cannot undo a no', async () => {
  const sid = await memberSid('a');
  await switchOn('a');
  expect(await (await old(sid, 'yes')).json()).toMatchObject({ consent: null, samples: null });
  expect((await get(sid)).answers.messages).toBeNull();
  await patch(sid, 'messages');
  await patch(sid, 'samples');
  expect(await (await old(sid, 'yes')).json()).toMatchObject({ consent: 'yes', samples: 'yes' });
  expect(await (await old(sid, 'no')).json()).toMatchObject({ consent: 'no', samples: 'no' });
  await old(sid, 'yes');
  expect((await get(sid)).answers).toMatchObject({ messages: null, samples: null });
});
