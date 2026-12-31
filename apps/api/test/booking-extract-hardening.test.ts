import { setSharing } from './personal-helpers';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { call, json, seedTrip, memberSid, T, U } from './helpers';

const base = `/api/trips/${T.tripId}`;
const minh = async () => ({ Cookie: `sid=${await memberSid(U.minh, 'Minh')}` });
const sampleDataUrl =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

beforeEach(async () => {
  await seedTrip();
  await env.DB.prepare("UPDATE trips SET preset = 'sport' WHERE id = ?").bind(T.tripId).run();
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (env as Record<string, unknown>).GEMINI_API_KEY;
  delete (env as Record<string, unknown>).GEMINI_PLAN;
  delete (env as Record<string, unknown>).GEMINI_MODEL;
});

describe('POST /api/trips/:id/sport-booking/extract hardening', () => {
  it('sends GEMINI_API_KEY in x-goog-api-key header (not URL) and attaches an AbortSignal', async () => {
    const apiKey = 'secret-gemini-key-123';
    (env as Record<string, unknown>).GEMINI_API_KEY = apiKey;
    (env as Record<string, unknown>).GEMINI_PLAN = 'paid';
    await setSharing(U.minh, { bookingPictures: 'yes' });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"clubName":"Sân A"}' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const headers = await minh();
    const res = await call(`${base}/sport-booking/extract`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: sampleDataUrl }),
    });
    expect(res.status).toBe(200);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
    expect(String(calledUrl)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent',
    );
    expect(String(calledUrl)).not.toContain(apiKey);
    expect(String(calledUrl)).not.toContain('key=');

    const sentHeaders = new Headers(calledInit?.headers);
    expect(sentHeaders.get('x-goog-api-key')).toBe(apiKey);
    expect(calledInit?.signal).toBeInstanceOf(AbortSignal);
  });

  it('returns 502 with a generic message on Gemini timeout', async () => {
    const apiKey = 'secret-gemini-key-123';
    (env as Record<string, unknown>).GEMINI_API_KEY = apiKey;
    (env as Record<string, unknown>).GEMINI_PLAN = 'paid';
    await setSharing(U.minh, { bookingPictures: 'yes' });

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(
      new DOMException(`The operation timed out for ${apiKey}`, 'TimeoutError'),
    );

    const headers = await minh();
    const res = await call(`${base}/sport-booking/extract`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: sampleDataUrl }),
    });
    expect(res.status).toBe(502);
    const body = await json<{ error: { code: string; message: string } }>(res);
    expect(body.error.message).not.toContain(apiKey);
    expect(body.error.message).not.toContain('timed out');
  });

  it('returns 502 with a generic message on non-2xx Gemini response without echoing upstream text', async () => {
    const apiKey = 'secret-gemini-key-123';
    (env as Record<string, unknown>).GEMINI_API_KEY = apiKey;
    (env as Record<string, unknown>).GEMINI_PLAN = 'paid';
    await setSharing(U.minh, { bookingPictures: 'yes' });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(`Upstream error with ${apiKey} and internal stack`, { status: 500 }),
    );

    const headers = await minh();
    const res = await call(`${base}/sport-booking/extract`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: sampleDataUrl }),
    });
    expect(res.status).toBe(502);
    const body = await json<{ error: { code: string; message: string } }>(res);
    expect(body.error.message).not.toContain(apiKey);
    expect(body.error.message).not.toContain('internal stack');
  });

  it('answers 200 with nothing extracted when Gemini returns unparseable or non-object JSON', async () => {
    (env as Record<string, unknown>).GEMINI_API_KEY = 'test-key';
    (env as Record<string, unknown>).GEMINI_PLAN = 'paid';
    await setSharing(U.minh, { bookingPictures: 'yes' });
    const headers = await minh();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'not valid json at all' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res1 = await call(`${base}/sport-booking/extract`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: sampleDataUrl }),
    });
    expect(res1.status).toBe(200);
    expect(((await res1.json()) as { extracted: Record<string, unknown> }).extracted.clubName ?? null).toBeNull();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '["unexpected","array"]' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const res2 = await call(`${base}/sport-booking/extract`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: sampleDataUrl }),
    });
    expect(res2.status).toBe(200);
  });
});
