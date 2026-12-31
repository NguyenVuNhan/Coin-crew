import { env } from 'cloudflare:test';
import { afterEach, expect, it, vi } from 'vitest';
import { isAllowedAvatarUrl } from '../src/auth/routes';
import { emailFailureForLog } from '../src/notifications/emailService';
import { call, memberSid, U } from './helpers';

afterEach(() => vi.restoreAllMocks());

it('keeps only the email failure category and HTTP code', () => {
  expect(emailFailureForLog('HTTP 422 Invalid: Chi <chi@example.org>')).toBe('provider error HTTP 422');
  expect(emailFailureForLog('Failed sending to Chi')).toBe('transport error');
});

it('checks the literal picture authority and permits encoded paths', () => {
  expect(isAllowedAvatarUrl('HTTPS://A.ZADN.VN:443/a%20b', null)).toBe(true);
  for (const authority of [
    '/@zadn.vn', 'a..zadn.vn', '%7Aadn.vn', 'zadn.vn%2eevil.example',
    'a%40zadn.vn', 'za\tdn.vn', 'zadn.vn\n', 'zadn.vn.', 'zadn.vn:', 'zadn.vn:444',
  ]) {
    expect(isAllowedAvatarUrl('https://' + authority + '/img', null), authority).toBe(false);
  }
  const legacy = 'https://legacy.example/' + 'a'.repeat(150000);
  expect(isAllowedAvatarUrl(legacy, legacy)).toBe(true);
});

it.each([
  ['https://s.zadn.vn/avatar.jpg', 'https://s.zadn.vn/avatar.jpg'],
  ['https://s.zalo/chi.jpg', null],
  ['http://s.zadn.vn/avatar.jpg', null],
])('signs in with a withheld Graph profile and SDK picture %s', async (avatar, expected) => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    return Response.json(url.searchParams.get('fields') === 'id' ? { id: 'z-avatar' } : { error: -216 });
  });
  const res = await call('/api/auth/zalo-mini', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accessToken: 'tok', consent: true, profile: { name: 'Chi', avatar } }),
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ status: 'signed_in' });
  expect(await env.DB.prepare("SELECT avatar_url FROM users WHERE zalo_sub = 'z-avatar'").first())
    .toEqual({ avatar_url: expected });
});

it.each([
  ['data:image/gif;base64,AAAA', 'avatarFormat'],
  ['data:image/jpeg;base64,' + 'a'.repeat(150000), 'imageTooLarge'],
])('returns a specific photo validation reason for fallback files %#', async (avatarUrl, reason) => {
  const sid = await memberSid(U.minh, 'Minh');
  const res = await call('/api/me', {
    method: 'PATCH',
    headers: { Cookie: 'sid=' + sid, 'Content-Type': 'application/json' },
    body: JSON.stringify({ avatarUrl }),
  });
  expect(res.status).toBe(422);
  expect(await res.json()).toMatchObject({ error: { reason } });
});
