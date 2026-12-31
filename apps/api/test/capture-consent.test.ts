import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { CaptureSetupView } from '@cc/core-capture';
import { getDb } from '@cc/api-db/client';
import { readSharing } from '@cc/api-db/sharing';
import { call, json, memberSid } from './helpers';
import { postJson, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

async function seedQueueRow(userId: string, itemId: string): Promise<void> {
  const now = '2026-12-09T01:00:00.000Z';
  await env.DB.prepare(
    `INSERT INTO personal_planned_items
     (id, user_id, kind, ref_key, due_on, status, created_on)
     VALUES (?, ?, 'capture', ?, '2026-12-09', 'waiting', '2026-12-09')`,
  )
    .bind(itemId, userId, `ref-${itemId}`)
    .run();

  await env.DB.prepare(
    `INSERT INTO personal_capture_ai_queue
     (item_id, user_id, attempts, next_run_at, created_at)
     VALUES (?, ?, 0, ?, ?)`,
  )
    .bind(itemId, userId, now, now)
    .run();
}

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_capture_ai_queue').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_capture_consent').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('capture consent and apps routes', () => {
  it('GET with no row returns empty defaults and readSharing returns null', async () => {
    const userId = 'u-cc-empty';
    const sid = await memberSid(userId, 'EmptyUser');
    await switchOn(userId, 1);

    const res = await call('/api/me/personal/capture/setup', as(sid));
    expect(res.status).toBe(200);
    expect(await json<CaptureSetupView>(res)).toEqual({
      consent: null,
      samples: null,
      apps: [],
      lastTestAt: null,
    });
    expect((await readSharing(getDb(env), userId)).answers.messages).toBeNull();
  });

  it('PUT consent yes then GET returns null without a version, and PUT no deletes only that user AI queue rows', async () => {
    const userA = 'u-cc-yesno-a';
    const userB = 'u-cc-yesno-b';
    const sidA = await memberSid(userA, 'YesNoA');
    await memberSid(userB, 'YesNoB');
    await switchOn(userA, 1);
    await switchOn(userB, 1);

    const yesRes = await postJson('/api/me/personal/capture/consent', sidA, { choice: 'yes' }, 'PUT');
    expect(yesRes.status).toBe(200);
    expect(await json<CaptureSetupView>(yesRes)).toEqual({
      consent: null,
      samples: null,
      apps: [],
      lastTestAt: null,
    });

    const getRes = await call('/api/me/personal/capture/setup', as(sidA));
    expect(getRes.status).toBe(200);
    expect(await json<CaptureSetupView>(getRes)).toEqual({
      consent: null,
      samples: null,
      apps: [],
      lastTestAt: null,
    });
    expect((await readSharing(getDb(env), userA)).answers.messages).toBeNull();

    await seedQueueRow(userA, 'item-a-1');
    await seedQueueRow(userA, 'item-a-2');
    await seedQueueRow(userB, 'item-b-1');

    const noRes = await postJson('/api/me/personal/capture/consent', sidA, { choice: 'no' }, 'PUT');
    expect(noRes.status).toBe(200);
    expect(await json<CaptureSetupView>(noRes)).toEqual({
      consent: 'no',
      samples: 'no',
      apps: [],
      lastTestAt: null,
    });
    expect((await readSharing(getDb(env), userA)).answers.messages).toBe('no');

    const remainingA = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM personal_capture_ai_queue WHERE user_id = ?',
    )
      .bind(userA)
      .first<{ cnt: number }>();
    expect(remainingA?.cnt).toBe(0);

    const remainingB = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM personal_capture_ai_queue WHERE user_id = ?',
    )
      .bind(userB)
      .first<{ cnt: number }>();
    expect(remainingB?.cnt).toBe(1);
  });

  it('PUT consent rejects invalid choices with 400 BAD_INPUT', async () => {
    const userId = 'u-cc-bad-choice';
    const sid = await memberSid(userId, 'BadChoice');
    await switchOn(userId, 1);

    for (const body of [{ choice: 'maybe' }, { choice: null }, {}]) {
      const res = await postJson('/api/me/personal/capture/consent', sid, body, 'PUT');
      expect(res.status).toBe(400);
      const err = await json<{ error: { code: string } }>(res);
      expect(err.error.code).toBe('BAD_INPUT');
    }
  });

  it('PUT apps validates, deduplicates, stores JSON, and preserves existing consent choice', async () => {
    const userId = 'u-cc-apps';
    const sid = await memberSid(userId, 'AppsUser');
    await switchOn(userId, 1);

    await postJson('/api/me/personal/capture/consent', sid, { choice: 'yes' }, 'PUT');

    const putRes = await postJson(
      '/api/me/personal/capture/apps',
      sid,
      { apps: ['com.VCB'.toLowerCase(), 'com.mservice.momotransfer', 'com.vcb'] },
      'PUT',
    );
    expect(putRes.status).toBe(200);
    expect(await json<CaptureSetupView>(putRes)).toEqual({
      consent: null,
      samples: null,
      apps: ['com.vcb', 'com.mservice.momotransfer'],
      lastTestAt: null,
    });

    const badPkg = await postJson(
      '/api/me/personal/capture/apps',
      sid,
      { apps: ['Com.Upper.Case'] },
      'PUT',
    );
    expect(badPkg.status).toBe(400);
    expect((await json<{ error: { code: string } }>(badPkg)).error.code).toBe('BAD_INPUT');

    const badShort = await postJson('/api/me/personal/capture/apps', sid, { apps: ['ab'] }, 'PUT');
    expect(badShort.status).toBe(400);

    const tooMany = await postJson(
      '/api/me/personal/capture/apps',
      sid,
      { apps: Array.from({ length: 41 }, (_, i) => `com.bank.app${i}`) },
      'PUT',
    );
    expect(tooMany.status).toBe(400);
    expect((await json<{ error: { code: string } }>(tooMany)).error.code).toBe('BAD_INPUT');

    const nonArray = await postJson(
      '/api/me/personal/capture/apps',
      sid,
      { apps: 'com.vcb' },
      'PUT',
    );
    expect(nonArray.status).toBe(400);
  });

  it('returns 403 on all three routes when personal area is switched off', async () => {
    const userId = 'u-cc-off';
    const sid = await memberSid(userId, 'OffUser');
    await switchOn(userId, 0);

    expect((await call('/api/me/personal/capture/setup', as(sid))).status).toBe(403);
    expect(
      (await postJson('/api/me/personal/capture/consent', sid, { choice: 'yes' }, 'PUT')).status,
    ).toBe(403);
    expect(
      (await postJson('/api/me/personal/capture/apps', sid, { apps: ['com.vcb'] }, 'PUT')).status,
    ).toBe(403);
  });

  it('isolates a second account: user B sees null state and its PUTs leave user A untouched', async () => {
    const userA = 'u-cc-iso-a';
    const userB = 'u-cc-iso-b';
    const sidA = await memberSid(userA, 'IsoA');
    const sidB = await memberSid(userB, 'IsoB');
    await switchOn(userA, 1);
    await switchOn(userB, 1);

    await postJson('/api/me/personal/capture/consent', sidA, { choice: 'yes' }, 'PUT');
    await postJson(
      '/api/me/personal/capture/apps',
      sidA,
      { apps: ['com.vcb', 'com.mservice.momotransfer'] },
      'PUT',
    );

    const getB = await call('/api/me/personal/capture/setup', as(sidB));
    expect(getB.status).toBe(200);
    expect(await json<CaptureSetupView>(getB)).toEqual({
      consent: null,
      samples: null,
      apps: [],
      lastTestAt: null,
    });

    await postJson('/api/me/personal/capture/consent', sidB, { choice: 'no' }, 'PUT');
    await postJson('/api/me/personal/capture/apps', sidB, { apps: ['com.shopee.vn'] }, 'PUT');

    const getA = await call('/api/me/personal/capture/setup', as(sidA));
    expect(getA.status).toBe(200);
    expect(await json<CaptureSetupView>(getA)).toEqual({
      consent: null,
      samples: null,
      apps: ['com.vcb', 'com.mservice.momotransfer'],
      lastTestAt: null,
    });
  });
});
