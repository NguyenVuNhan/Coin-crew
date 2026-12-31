import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { getDb } from '@cc/api-db/client';
import { linkZaloSlots } from '@cc/api-auth/zaloSlots';
import { sha256Hex } from '@cc/api-util/ids';
import { ConsoleEmailService } from '../src/notifications/emailService';
import { isAllowedAvatarUrl } from '../src/auth/routes';
import { call, memberSid, seedTrip, T, U } from './helpers';

afterEach(() => vi.restoreAllMocks());

describe('ConsoleEmailService privacy', () => {
  it('logs a fixed notice without address, subject, html, or text and returns success: true', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const service = new ConsoleEmailService();

    const result = await service.send({
      to: 'secret-person@example.com',
      subject: 'Private Reminder Subject',
      html: '<p>Sensitive HTML Body 500000</p>',
      text: 'Sensitive Text Body 500000',
    });

    expect(result).toEqual({ success: true });
    expect(spy).toHaveBeenCalledTimes(1);
    const logged = spy.mock.calls.flat().map(String).join(' ');
    expect(logged).toContain('No email service is configured');
    expect(logged).not.toContain('secret-person@example.com');
    expect(logged).not.toContain('Private Reminder Subject');
    expect(logged).not.toContain('Sensitive HTML Body');
    expect(logged).not.toContain('Sensitive Text Body');
    expect(logged).not.toContain('500000');
  });
});

describe('Zalo log privacy', () => {
  it('zalo chat lookup does not log chat id or zalo user id', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const deviceId = 'dev-zalo-privacy-1';
    const zaloSub = 'z-secret-987654321';
    const chatId = 'chat-secret-123456';
    const now = new Date().toISOString();

    await env.DB.prepare(
      'INSERT OR REPLACE INTO devices (id_hash, zalo_sub, created_at, last_seen_at) VALUES (?, ?, ?, ?)',
    )
      .bind(await sha256Hex(deviceId), zaloSub, now, now)
      .run();

    const res = await call(`/api/zalo/chats/${chatId}`, {
      headers: { 'X-Device-Restore': deviceId },
    });
    expect(res.status).toBe(200);

    const logged = spy.mock.calls.flat().map(String).join(' ');
    expect(logged).not.toContain(chatId);
    expect(logged).not.toContain(zaloSub);
  });

  it('linkZaloSlots warning does not log slot id, trip id, or user id', async () => {
    await seedTrip();
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const now = new Date().toISOString();
    const slotId = 'p-zalo-dup-slot-999';
    const zaloSub = 'z-dup-999';

    // Ensure U.minh already has a participant row in T.tripId via seedTrip
    await env.DB.prepare(
      "INSERT OR REPLACE INTO participants (id, trip_id, name, normalized_name, user_id, zalo_sub, status, sort_order, created_at) VALUES (?, ?, 'Dup Zalo', 'dup zalo', NULL, ?, 'active', 99, ?)",
    )
      .bind(slotId, T.tripId, zaloSub, now)
      .run();

    const linked = await linkZaloSlots(getDb(env), U.minh, zaloSub);
    expect(linked).toBe(0);
    expect(spy).toHaveBeenCalledTimes(1);

    const logged = spy.mock.calls.flat().map(String).join(' ');
    expect(logged).not.toContain(slotId);
    expect(logged).not.toContain(T.tripId);
    expect(logged).not.toContain(U.minh);
  });
});

describe('avatarUrl allowlist', () => {
  it('accepts raster data URLs and exact/subdomain https Google and Zalo hosts', () => {
    expect(isAllowedAvatarUrl('data:image/webp;base64,AAAA', null)).toBe(true);
    expect(isAllowedAvatarUrl('data:image/png;base64,iVBORw0KGgo=', null)).toBe(true);
    expect(isAllowedAvatarUrl('data:image/jpeg;base64,/9j/4AAQ', null)).toBe(true);

    expect(isAllowedAvatarUrl('https://googleusercontent.com/a.jpg', null)).toBe(true);
    expect(isAllowedAvatarUrl('https://lh3.googleusercontent.com/a/abc123', null)).toBe(true);
    expect(isAllowedAvatarUrl('https://zadn.vn/a.jpg', null)).toBe(true);
    expect(isAllowedAvatarUrl('https://s120-ava-talk.zadn.vn/a.jpg', null)).toBe(true);
    expect(isAllowedAvatarUrl('https://zdn.vn/a.jpg', null)).toBe(true);
    expect(isAllowedAvatarUrl('https://s120-ava-talk.zdn.vn/a.jpg', null)).toBe(true);
    expect(isAllowedAvatarUrl('https://LH3.GOOGLEUSERCONTENT.COM/a/upper', null)).toBe(true);
  });

  it('rejects SVG, non-raster data URLs, lookalike hosts, http, user info, ports, and backslashes', () => {
    // SVG and non-raster / malformed data URLs
    expect(isAllowedAvatarUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', null)).toBe(false);
    expect(isAllowedAvatarUrl('data:image/svg+xml;utf8,<svg></svg>', null)).toBe(false);
    expect(isAllowedAvatarUrl('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', null)).toBe(false);
    expect(isAllowedAvatarUrl('data:image/png;base64,', null)).toBe(false);
    expect(isAllowedAvatarUrl('data:image/png;base64,not valid!', null)).toBe(false);
    expect(isAllowedAvatarUrl('data:text/html;base64,PGgxPmgxPC9oMT4=', null)).toBe(false);

    // Lookalike and unapproved hosts
    expect(isAllowedAvatarUrl('https://googleusercontent.com.evil.example/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('https://evilgoogleusercontent.com/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('https://zadn.vn.evil.example/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('https://notzadn.vn/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('https://zdn.vn.evil.example/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('https://images.example.com/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('https://lh3.googleusercontent.com./a.jpg', null)).toBe(false);

    // Non-https schemes
    expect(isAllowedAvatarUrl('http://lh3.googleusercontent.com/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('http://s120-ava-talk.zadn.vn/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('javascript:alert(1)', null)).toBe(false);

    // User info in address
    expect(isAllowedAvatarUrl('https://user:pass@lh3.googleusercontent.com/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('https://lh3.googleusercontent.com@evil.example/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('https://@lh3.googleusercontent.com/a.jpg', null)).toBe(false);

    // Non-default port and backslash confusion
    expect(isAllowedAvatarUrl('https://lh3.googleusercontent.com:8443/a.jpg', null)).toBe(false);
    expect(isAllowedAvatarUrl('https://evil.example\\@lh3.googleusercontent.com/a.jpg', null)).toBe(false);
  });

  it('PATCH /api/me allows sending back the unchanged current avatarUrl and rejects changing to an unapproved host', async () => {
    const sid = await memberSid(U.minh, 'Minh');
    const legacyUrl = 'https://legacy.example.com/existing-avatar.png';
    await env.DB.prepare('UPDATE users SET avatar_url = ? WHERE id = ?')
      .bind(legacyUrl, U.minh)
      .run();

    const patch = (body: unknown) =>
      call('/api/me', {
        method: 'PATCH',
        headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    // Unchanged current picture stays allowed
    expect((await patch({ name: 'Minh Updated', avatarUrl: legacyUrl })).status).toBe(200);

    // Switching to another unapproved URL, lookalike, http, SVG, or userinfo is rejected
    expect((await patch({ avatarUrl: 'https://other.example.com/pic.png' })).status).toBe(422);
    expect((await patch({ avatarUrl: 'https://googleusercontent.com.evil.example/pic.png' })).status).toBe(422);
    expect((await patch({ avatarUrl: 'http://lh3.googleusercontent.com/pic.png' })).status).toBe(422);
    expect((await patch({ avatarUrl: 'https://user:pass@lh3.googleusercontent.com/pic.png' })).status).toBe(422);
    expect((await patch({ avatarUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' })).status).toBe(422);

    // Switching to an allowed Google/Zalo URL or raster data URL succeeds
    expect((await patch({ avatarUrl: 'https://s120-ava-talk.zadn.vn/new.jpg' })).status).toBe(200);
    expect((await patch({ avatarUrl: 'https://lh3.googleusercontent.com/a/new' })).status).toBe(200);
    expect((await patch({ avatarUrl: 'data:image/png;base64,AAAA' })).status).toBe(200);
    expect((await patch({ avatarUrl: null })).status).toBe(200);
  });
});
