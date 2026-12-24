import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { CaptureKeyCreated, CaptureKeysResponse } from '@cc/core-capture';
import { getDb } from '@cc/api-db/client';
import { ApiError } from '@cc/api-util/errors';
import { sha256Hex } from '@cc/api-util/ids';
import { authenticateCaptureKey } from '../src/personal/captureKeys';
import { call, json, memberSid } from './helpers';
import { postJson, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_capture_keys').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('personal capture keys routes and auth', () => {
  it('create returns a secret starting cck_ and stores only its SHA-256 hash', async () => {
    const userId = 'u-ck-create';
    const sid = await memberSid(userId, 'CreateUser');
    await switchOn(userId, 1);

    const res = await postJson('/api/me/personal/capture/keys', sid, { name: 'iPhone Shortcut' });
    expect(res.status).toBe(201);

    const body = await json<CaptureKeyCreated>(res);
    expect(body.secret.startsWith('cck_')).toBe(true);
    expect(body.secret.length).toBeGreaterThan(10);
    expect(body.key.name).toBe('iPhone Shortcut');
    expect(body.key.last4).toBe(body.secret.slice(-4));
    expect(body.key.createdAt).toBeTruthy();
    expect(body.key.lastUsedAt).toBeNull();

    const row = await env.DB.prepare(
      'SELECT id, user_id, name, key_hash, last4, created_at, last_used_at, revoked_at FROM personal_capture_keys WHERE id = ?',
    )
      .bind(body.key.id)
      .first<Record<string, unknown>>();

    expect(row).not.toBeNull();
    expect(row!.key_hash).toBe(await sha256Hex(body.secret));
    expect(row!.key_hash).not.toBe(body.secret);
    for (const val of Object.values(row!)) {
      if (typeof val === 'string') {
        expect(val).not.toContain(body.secret);
      }
    }

    const auth = await authenticateCaptureKey(getDb(env), `Bearer ${body.secret}`);
    expect(auth).toEqual({ keyId: body.key.id, userId });
  });

  it('list shows name, last4, createdAt, and no secret', async () => {
    const userId = 'u-ck-list';
    const sid = await memberSid(userId, 'ListUser');
    await switchOn(userId, 1);

    const created = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'Android Reader' }),
    );

    const res = await call('/api/me/personal/capture/keys', as(sid));
    expect(res.status).toBe(200);
    const list = await json<CaptureKeysResponse>(res);

    expect(list.keys).toHaveLength(1);
    const item = list.keys[0]!;
    expect(item.id).toBe(created.key.id);
    expect(item.name).toBe('Android Reader');
    expect(item.last4).toBe(created.key.last4);
    expect(item.createdAt).toBe(created.key.createdAt);
    expect(item.lastUsedAt).toBeNull();
    expect('secret' in item).toBe(false);
    expect('keyHash' in item).toBe(false);
    expect(JSON.stringify(list)).not.toContain(created.secret);
  });

  it('revoke hides the key and authenticateCaptureKey then throws 401', async () => {
    const userId = 'u-ck-revoke';
    const sid = await memberSid(userId, 'RevokeUser');
    await switchOn(userId, 1);

    const created = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'Temp Key' }),
    );

    const revokeRes = await postJson(
      `/api/me/personal/capture/keys/${created.key.id}/revoke`,
      sid,
      {},
    );
    expect(revokeRes.status).toBe(204);

    const list = await json<CaptureKeysResponse>(
      await call('/api/me/personal/capture/keys', as(sid)),
    );
    expect(list.keys).toHaveLength(0);

    const db = getDb(env);
    await expect(authenticateCaptureKey(db, `Bearer ${created.secret}`)).rejects.toMatchObject({
      name: 'ApiError',
      code: 'BAD_KEY',
      status: 401,
    } satisfies Partial<ApiError>);

    await expect(authenticateCaptureKey(db, undefined)).rejects.toMatchObject({
      code: 'BAD_KEY',
      status: 401,
    });
    await expect(authenticateCaptureKey(db, `Bearer cck_unknown_key`)).rejects.toMatchObject({
      code: 'BAD_KEY',
      status: 401,
    });
    await expect(authenticateCaptureKey(db, created.secret)).rejects.toMatchObject({
      code: 'BAD_KEY',
      status: 401,
    });
  });

  it('enforces max 10 active keys (11th returns 422) and validates name', async () => {
    const userId = 'u-ck-limit';
    const sid = await memberSid(userId, 'LimitUser');
    await switchOn(userId, 1);

    const badEmpty = await postJson('/api/me/personal/capture/keys', sid, { name: '   ' });
    expect(badEmpty.status).toBe(422);

    const badLong = await postJson('/api/me/personal/capture/keys', sid, {
      name: 'a'.repeat(41),
    });
    expect(badLong.status).toBe(422);

    const createdIds: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const res = await postJson('/api/me/personal/capture/keys', sid, { name: `Key ${i}` });
      expect(res.status).toBe(201);
      createdIds.push((await json<CaptureKeyCreated>(res)).key.id);
    }

    const eleventh = await postJson('/api/me/personal/capture/keys', sid, { name: 'Key 11' });
    expect(eleventh.status).toBe(422);
    const errBody = await json<{ error: { code: string } }>(eleventh);
    expect(errBody.error.code).toBe('TOO_MANY_KEYS');

    const revokeRes = await postJson(
      `/api/me/personal/capture/keys/${createdIds[0]}/revoke`,
      sid,
      {},
    );
    expect(revokeRes.status).toBe(204);

    const replacement = await postJson('/api/me/personal/capture/keys', sid, {
      name: 'Replacement Key',
    });
    expect(replacement.status).toBe(201);
  });

  it('a second account cannot list or revoke the first account keys (404)', async () => {
    const userA = 'u-ck-owner';
    const userB = 'u-ck-other';
    const sidA = await memberSid(userA, 'OwnerA');
    const sidB = await memberSid(userB, 'OtherB');
    await switchOn(userA, 1);
    await switchOn(userB, 1);

    const createdA = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sidA, { name: 'Owner Key' }),
    );

    const listB = await json<CaptureKeysResponse>(
      await call('/api/me/personal/capture/keys', as(sidB)),
    );
    expect(listB.keys).toHaveLength(0);

    const revokeB = await postJson(
      `/api/me/personal/capture/keys/${createdA.key.id}/revoke`,
      sidB,
      {},
    );
    expect(revokeB.status).toBe(404);

    const auth = await authenticateCaptureKey(getDb(env), `Bearer ${createdA.secret}`);
    expect(auth).toEqual({ keyId: createdA.key.id, userId: userA });
  });

  it('returns 403 on all three routes when personal area is switched off', async () => {
    const userId = 'u-ck-off';
    const sid = await memberSid(userId, 'OffUser');
    await switchOn(userId, 1);

    const created = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'Before Off' }),
    );

    await switchOn(userId, 0);

    const getRes = await call('/api/me/personal/capture/keys', as(sid));
    expect(getRes.status).toBe(403);

    const postRes = await postJson('/api/me/personal/capture/keys', sid, { name: 'While Off' });
    expect(postRes.status).toBe(403);

    const revokeRes = await postJson(
      `/api/me/personal/capture/keys/${created.key.id}/revoke`,
      sid,
      {},
    );
    expect(revokeRes.status).toBe(403);
  });
});
