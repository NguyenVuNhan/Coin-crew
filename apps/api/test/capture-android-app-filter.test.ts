import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, CAPTURE_TEST_SOURCE, type CaptureKeyCreated } from '@cc/core-capture';
import { type PlannedItemsResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { postJson, seedLegacyStarters, switchOn } from './personal-helpers';

// The macro covers every supported app; the server keeps only the apps picked in setup step 1 (#121).

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function postLine(secret: string, pkg: string, text: string): Promise<Response> {
  const body = [CAPTURE_LINE_MAGIC, pkg, String(Date.UTC(2026, 11, 9, 5, 0, 0)), 'App', text].join('\n');
  return call('/api/capture/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
    body,
  });
}

async function setup(userId: string, apps: string[] | null) {
  const sid = await memberSid(userId, 'Filter');
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  const created = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid · 09/12 12:00' }),
  );
  if (apps) {
    const res = await call('/api/me/personal/capture/apps', {
      method: 'PUT',
      headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ apps }),
    });
    expect(res.status).toBe(200);
  }
  return { sid, secret: created.secret };
}

async function plannedCount(sid: string): Promise<number> {
  const planned = await json<PlannedItemsResponse>(await call('/api/me/personal/planned', as(sid)));
  return planned.items.length;
}

afterEach(async () => {
  for (const table of [
    'personal_capture_flags',
    'personal_capture_raw',
    'personal_capture_seen',
    'personal_capture_counters',
    'personal_capture_templates',
    'personal_capture_accounts',
    'personal_capture_consent',
    'personal_merchant_memory',
    'personal_capture_keys',
    'personal_planned_items',
    'personal_categories',
    'user_personal_settings',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

describe('POST /api/capture/items app filter', () => {
  it('drops a notification from a supported app the owner did not pick, before counting or storing it', async () => {
    const { sid, secret } = await setup('u-filter-drop', ['com.VCB']);

    const res = await postLine(secret, 'com.mservice.momotransfer', 'Bạn đã thanh toán 50.000đ');
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ id: null, duplicate: false, ignored: true });
    expect(await plannedCount(sid)).toBe(0);

    const counters = await env.DB.prepare('SELECT COUNT(*) AS n FROM personal_capture_counters').first<{ n: number }>();
    expect(counters?.n).toBe(0);
    const raw = await env.DB.prepare('SELECT COUNT(*) AS n FROM personal_capture_raw').first<{ n: number }>();
    expect(raw?.n).toBe(0);
  });

  it('keeps a picked app, matching the package case-insensitively', async () => {
    const { sid, secret } = await setup('u-filter-keep', ['com.VCB']);

    const res = await postLine(secret, 'com.vcb', 'TK 0011****1234 -85,000VND luc 19:40 09/12/2026. ND: GRAB');
    expect(res.status).toBe(200);
    expect((await json<{ id: string | null }>(res)).id).toBeTruthy();
    expect(await plannedCount(sid)).toBe(1);
  });

  it('keeps everything when no apps were saved, and never filters the test line', async () => {
    const none = await setup('u-filter-none', null);
    const kept = await postLine(none.secret, 'com.mservice.momotransfer', 'Bạn đã nhận 20.000đ từ An');
    expect((await json<{ id: string | null }>(kept)).id).toBeTruthy();

    const picked = await setup('u-filter-test', ['com.VCB']);
    const test = await postLine(picked.secret, CAPTURE_TEST_SOURCE, 'Thử CoinCrew');
    expect(test.status).toBe(200);
    expect((await json<{ ignored?: boolean }>(test)).ignored).not.toBe(true);
  });
});
