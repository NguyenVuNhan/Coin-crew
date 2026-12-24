import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, type CaptureKeyCreated, type CaptureSetupView } from '@cc/core-capture';
import { call, json, memberSid } from './helpers';
import { postJson, switchOn } from './personal-helpers';

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_capture_raw').run();
  await env.DB.prepare('DELETE FROM personal_capture_seen').run();
  await env.DB.prepare('DELETE FROM personal_capture_counters').run();
  await env.DB.prepare('DELETE FROM personal_capture_keys').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_capture_consent').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('MacroDroid unfilled-token guard', () => {
  it('rejects a line body whose package line is still {not_app_package} and stores nothing', async () => {
    const userId = 'u-guard-token';
    const sid = await memberSid(userId, 'GuardUser');
    await switchOn(userId, 1);
    const { secret } = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid · 09/12' }),
    );

    const body = [
      CAPTURE_LINE_MAGIC,
      '{not_app_package}',
      '{not_timestamp}',
      '{not_title}',
      '{notification}',
    ].join('\n');
    const res = await call('/api/capture/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
      body,
    });
    expect(res.status).toBe(400);
    const error = (await json<{ error: { code: string; message: string } }>(res)).error;
    expect(error.code).toBe('BAD_INPUT');
    expect(error.message).toBe('Thiếu thông tin thông báo (macro chạy thử không có thông báo).');

    const items = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM personal_planned_items WHERE user_id = ?',
    )
      .bind(userId)
      .first<{ n: number }>();
    expect(items!.n).toBe(0);
    const raw = await env.DB.prepare('SELECT COUNT(*) AS n FROM personal_capture_raw').first<{
      n: number;
    }>();
    expect(raw!.n).toBe(0);
  });
});

describe('capture apps route validates against ANDROID_CAPTURE_APPS', () => {
  it('rejects an unknown package and accepts com.VCB', async () => {
    const userId = 'u-guard-apps';
    const sid = await memberSid(userId, 'GuardApps');
    await switchOn(userId, 1);

    const bad = await postJson(
      '/api/me/personal/capture/apps',
      sid,
      { apps: ['com.example.notabank'] },
      'PUT',
    );
    expect(bad.status).toBe(400);
    expect((await json<{ error: { code: string } }>(bad)).error.code).toBe('BAD_INPUT');

    const ok = await postJson('/api/me/personal/capture/apps', sid, { apps: ['com.VCB'] }, 'PUT');
    expect(ok.status).toBe(200);
    expect((await json<CaptureSetupView>(ok)).apps).toEqual(['com.VCB']);
  });
});
