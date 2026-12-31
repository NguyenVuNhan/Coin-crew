import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, type CaptureKeyCreated, type CaptureSetupView } from '@cc/core-capture';
import { call, json, memberSid } from './helpers';
import { addWallet, setSharing, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

// AI reading and sample sharing are two answers (#121, critique F1; migration 0048).

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function unreadable(epochMs: number): string {
  return [
    CAPTURE_LINE_MAGIC,
    'com.VCB',
    String(epochMs),
    'VCB Digibank',
    'Tai khoan 0011001234567 vua co bien dong. Mo ung dung de xem chi tiet',
  ].join('\n');
}

async function setup(userId: string, body: Record<string, string>) {
  const sid = await memberSid(userId, 'Split');
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  await addWallet(sid, { name: 'VCB chính', currency: 'VND', startAmount: 1_000_000, startDate: '2026-01-01' });
  const res = await postJson('/api/me/personal/capture/consent', sid, body, 'PUT');
  const view = await json<CaptureSetupView>(res);
  const key = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid · 09/12' }),
  );
  return { sid, secret: key.secret, status: res.status, view };
}

async function post(secret: string, body: string): Promise<Response> {
  return call('/api/capture/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
    body,
  });
}

async function count(table: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
  return row?.n ?? 0;
}

afterEach(async () => {
  for (const table of [
    'personal_capture_ai_queue',
    'capture_samples',
    'personal_capture_consent',
    'personal_capture_flags',
    'personal_capture_raw',
    'personal_capture_seen',
    'personal_capture_counters',
    'personal_capture_templates',
    'personal_capture_accounts',
    'personal_merchant_memory',
    'personal_capture_keys',
    'personal_planned_items',
    'personal_categories',
    'personal_wallet_balances',
    'personal_wallet_options',
    'personal_wallet_settings',
    'personal_wallets',
    'user_personal_settings',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

describe('capture consent: AI reading and samples are separate', () => {
  it('stores both answers and returns them in the setup view', async () => {
    const { sid, status, view } = await setup('u-split-view', { ai: 'yes', samples: 'no' });
    expect(status).toBe(200);
    expect(view).toMatchObject({ consent: null, samples: 'no' });
    const again = await json<CaptureSetupView>(await call('/api/me/personal/capture/setup', as(sid)));
    expect(again).toMatchObject({ consent: null, samples: 'no' });
  });

  it('AI yes + samples no: an unreadable item is queued for AI but no sample is kept', async () => {
    const { secret } = await setup('u-split-ai', { ai: 'yes', samples: 'no' });
    await setSharing('u-split-ai', { messages: 'yes', samples: 'no' });
    expect((await post(secret, unreadable(Date.UTC(2026, 11, 9, 3)))).status).toBe(200);
    expect(await count('personal_capture_ai_queue')).toBe(1);
    expect(await count('capture_samples')).toBe(0);
  });

  it('AI no + samples yes: a masked sample is kept but nothing goes to AI', async () => {
    const { secret } = await setup('u-split-samples', { ai: 'no', samples: 'yes' });
    await setSharing('u-split-samples', { messages: 'no', samples: 'yes' });
    expect((await post(secret, unreadable(Date.UTC(2026, 11, 9, 4)))).status).toBe(200);
    expect(await count('personal_capture_ai_queue')).toBe(0);
    expect(await count('capture_samples')).toBe(1);
  });

  it('the older one-answer body still answers both', async () => {
    const { view } = await setup('u-split-legacy', { choice: 'yes' });
    expect(view).toMatchObject({ consent: null, samples: null });
  });

  it('rejects a missing or bad answer', async () => {
    const sid = await memberSid('u-split-bad', 'Bad');
    await switchOn('u-split-bad', 1);
    const res = await postJson('/api/me/personal/capture/consent', sid, { ai: 'yes' }, 'PUT');
    expect(res.status).toBe(400);
  });
});
