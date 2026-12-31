import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { call, guestHeaders, linkMember, memberSid, PID, seedTrip, T, U } from './helpers';
import { postJson, setSharing } from './personal-helpers';

const base = `/api/trips/${T.tripId}`;
const bindings = env as Record<string, unknown>;
const view = async (headers: Record<string, string>) => (await call(base, { headers })).json();
const admin = async () => ({ Cookie: `sid=${await memberSid(U.minh)}` });
const extract = async () => postJson(`${base}/sport-booking/extract`, await memberSid(U.minh), {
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

it.each(['unset', 'no', 'outdated yes', 'messages only'])('%s prevents extraction', async (answer) => {
  if (answer === 'no') await setSharing(U.minh, { bookingPictures: 'no' });
  if (answer === 'messages only') await setSharing(U.minh, { messages: 'yes' });
  if (answer === 'outdated yes') {
    await setSharing(U.minh, { bookingPictures: 'yes' });
    await env.DB.prepare('UPDATE personal_capture_consent SET booking_pictures_text_version = 0').run();
  }
  const spy = mockGoogle();
  expect(await view(await admin())).toMatchObject({ aiBookingExtract: false, aiBookingAsk: answer !== 'no' });
  const res = await extract();
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ error: { code: 'SHARING_OFF' } });
  expect(spy).not.toHaveBeenCalled();
});

it('a current yes allows one call', async () => {
  const spy = mockGoogle();
  await setSharing(U.minh, { bookingPictures: 'yes' });
  expect(await view(await admin())).toMatchObject({ aiBookingExtract: true, aiBookingAsk: false });
  expect((await extract()).status).toBe(200);
  expect(spy).toHaveBeenCalledTimes(1);
});

it('ignores an undeclared plan even with a current yes', async () => {
  const spy = mockGoogle();
  delete bindings.GEMINI_PLAN;
  await setSharing(U.minh, { bookingPictures: 'yes' });
  expect((await extract()).status).toBe(501);
  expect(spy).not.toHaveBeenCalled();
});

it('never offers extraction to guests, plain members, other groups or without a key', async () => {
  const off = { aiBookingExtract: false, aiBookingAsk: false };
  expect(await view(await guestHeaders(PID.C))).toMatchObject(off);
  const sid = await linkMember(PID.A, U.an, 'Test');
  expect(await view({ Cookie: `sid=${sid}` })).toMatchObject(off);
  await env.DB.prepare("UPDATE trips SET version = version + 1, preset = 'trip'").run();
  expect(await view(await admin())).toMatchObject(off);
  await env.DB.prepare("UPDATE trips SET version = version + 1, preset = 'sport'").run();
  delete bindings.GEMINI_API_KEY;
  expect(await view(await admin())).toMatchObject(off);
});
