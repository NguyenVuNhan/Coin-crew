import { env } from 'cloudflare:test';
import { expect, vi } from 'vitest';
import type { BankLineInput, ImportView } from '@cc/core-capture';
import { app } from './helpers';

export const bankLine = (n = 1): BankLineInput => ({
  refKey: 'bank:VCB:1234:' + n.toString(16).padStart(32, '0'),
  kind: 'account',
  last4: '1234',
  date: '2026-08-01',
  time: '12:00:00',
  direction: 'out',
  amount: 50000 + n,
  currency: 'VND',
  code: 'REF' + n,
  words: 'River Cafe',
  doubts: [],
});
export const batch = (...lines: BankLineInput[]) => ({
  lines,
  last: true,
  complete: true,
  gaps: [],
  unreadCards: 0,
  unknownPictures: 0,
});
export function request(sid: string, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') {
  return Promise.resolve(
    app.request(
      '/api/me/personal/' + path,
      {
        method,
        headers: { Cookie: 'sid=' + sid, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      {
        ...env,
        PICTURE_IMPORT_USERS: '*',
        GEMINI_API_KEY: 'fictional',
        GROQ_API_KEY: 'fictional',
        CAPTURE_SAMPLES_WEBHOOK_URL: 'https://example.invalid',
        CAPTURE_SAMPLES_TOKEN: 'fictional',
      },
    ),
  );
}
export const bank = (sid: string, path = '', body?: unknown, method?: string) =>
  request(sid, 'imports/bank' + path, body, method);
export async function ok<T>(response: Promise<Response>): Promise<T> {
  const res = await response;
  if (!res.ok) throw new Error(res.status + ' ' + (await res.text()));
  return res.json() as Promise<T>;
}
export const start = async (sid: string, requestId: string = crypto.randomUUID()) =>
  '/' + (await ok<ImportView>(bank(sid, '', { kind: 'pictures', requestId }))).id;
export const put = (sid: string, path: string, body: unknown) => bank(sid, path + '/lines', body, 'PUT');

export async function budget<T>(label: string, action: () => Promise<T>, max = 50) {
  const spy = vi.spyOn(env.DB, 'prepare');
  try {
    const result = await action();
    const queries = spy.mock.calls.length;
    expect(queries, label).toBeGreaterThan(0);
    expect(queries).toBeLessThanOrEqual(max);
    return result;
  } finally {
    spy.mockRestore();
  }
}
