import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { CaptureItemResult } from '@cc/api-domain';
import type { CaptureKeyCreated } from '@cc/core-capture';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

async function setupKeyOwner(userId: string) {
  const sid = await memberSid(userId, 'KeyOwner');
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  await addWallet(sid, {
    name: 'Ví chính',
    currency: 'VND',
    startAmount: 1_000_000,
    startDate: '2026-01-01',
  });
  const created = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'ReadOnlyForbidden' }),
  );
  return { sid, secret: created.secret, keyId: created.key.id };
}

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_capture_flags').run();
  await env.DB.prepare('DELETE FROM personal_capture_raw').run();
  await env.DB.prepare('DELETE FROM personal_capture_seen').run();
  await env.DB.prepare('DELETE FROM personal_capture_counters').run();
  await env.DB.prepare('DELETE FROM personal_capture_keys').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('capture key cannot access any other route', () => {
  it('GET /api/me does not authenticate or reveal account data', async () => {
    const { secret } = await setupKeyOwner('u-forbid-me');
    const res = await call('/api/me', {
      headers: { Authorization: `Bearer ${secret}` },
    });
    if (res.status === 200) {
      const body = await json<{ user: unknown }>(res);
      expect(body.user).toBeNull();
    } else {
      expect([401, 403, 404]).toContain(res.status);
    }
  });

  it('GET /api/me/personal/planned is rejected', async () => {
    const { secret } = await setupKeyOwner('u-forbid-planned');
    const res = await call('/api/me/personal/planned', {
      headers: { Authorization: `Bearer ${secret}` },
    });
    expect([401, 403, 404]).toContain(res.status);
  });

  it('POST /api/me/personal/planned/:id/confirm is rejected and changes nothing', async () => {
    const { secret } = await setupKeyOwner('u-forbid-confirm');

    const added = await json<CaptureItemResult>(
      await call('/api/capture/items', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ source: 'shortcut', amount: 50_000 }),
      }),
    );

    const res = await call(`/api/me/personal/planned/${added.id}/confirm`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    expect([401, 403, 404]).toContain(res.status);

    const item = await env.DB.prepare(
      'SELECT status FROM personal_planned_items WHERE id = ?',
    )
      .bind(added.id)
      .first<{ status: string }>();
    expect(item?.status).toBe('waiting');
  });

  it('GET /api/me/personal/capture/keys is rejected', async () => {
    const { secret } = await setupKeyOwner('u-forbid-list-keys');
    const res = await call('/api/me/personal/capture/keys', {
      headers: { Authorization: `Bearer ${secret}` },
    });
    expect([401, 403, 404]).toContain(res.status);
  });

  it('POST /api/me/personal/capture/keys is rejected and creates no key', async () => {
    const { secret } = await setupKeyOwner('u-forbid-create-key');
    const before = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM personal_capture_keys',
    ).first<{ n: number }>();

    const res = await call('/api/me/personal/capture/keys', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: 'Escalated Key' }),
    });
    expect([401, 403, 404]).toContain(res.status);

    const after = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM personal_capture_keys',
    ).first<{ n: number }>();
    expect(after?.n).toBe(before?.n);
  });

  it('GET /api/trips is rejected', async () => {
    const { secret } = await setupKeyOwner('u-forbid-trips');
    const res = await call('/api/trips', {
      headers: { Authorization: `Bearer ${secret}` },
    });
    expect([401, 403, 404]).toContain(res.status);
  });

  it('POST /api/me/personal/transactions is rejected and creates no transaction', async () => {
    const { secret } = await setupKeyOwner('u-forbid-tx');
    const before = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM personal_transactions',
    ).first<{ n: number }>();

    const res = await call('/api/me/personal/transactions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'expense',
        walletId: 'w-fake',
        amount: 50_000,
        date: '2026-11-29',
        tags: [],
      }),
    });
    expect([401, 403, 404]).toContain(res.status);

    const after = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM personal_transactions',
    ).first<{ n: number }>();
    expect(after?.n).toBe(before?.n);
  });

  it('GET /api/me/personal/inbox is rejected', async () => {
    const { secret } = await setupKeyOwner('u-forbid-inbox');
    const res = await call('/api/me/personal/inbox', {
      headers: { Authorization: `Bearer ${secret}` },
    });
    expect([401, 403, 404]).toContain(res.status);
  });
});
