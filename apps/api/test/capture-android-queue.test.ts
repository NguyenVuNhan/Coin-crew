import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, CAPTURE_TEST_SOURCE, type CaptureKeyCreated } from '@cc/core-capture';
import { type CaptureDraft, type CaptureMeta, type PlannedItemsResponse } from '@cc/core';
import { type CaptureItemResult } from '@cc/api-domain';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

const ACCOUNT = '0011001234567';
const OTHER_ACCOUNT = '0099007654321';

function unreadableBody(epochMs: number, account: string): string {
  return [
    CAPTURE_LINE_MAGIC,
    'com.VCB',
    String(epochMs),
    'VCB Digibank',
    `Tai khoan ${account} vua co bien dong. Mo ung dung de xem chi tiet`,
  ].join('\n');
}

function postLineCapture(secret: string, body: string): Promise<Response> {
  return call('/api/capture/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
    body,
  });
}

async function setupCaptureUser(userId: string, name: string, consent: 'yes' | 'no' | null) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  await addWallet(sid, {
    name: 'VCB chính',
    currency: 'VND',
    startAmount: 10_000_000,
    startDate: '2026-01-01',
  });
  if (consent !== null) {
    const res = await postJson('/api/me/personal/capture/consent', sid, { choice: consent }, 'PUT');
    expect(res.status).toBe(200);
  }
  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid · 09/12' }),
  );
  return { sid, secret: keyCreated.secret };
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
    'personal_budget_excluded_wallets',
    'personal_budget_limits',
    'personal_budgets',
    'personal_transaction_tags',
    'personal_transactions',
    'personal_categories',
    'personal_wallet_balances',
    'personal_wallet_options',
    'personal_wallet_settings',
    'personal_wallets',
    'personal_sync_deletions',
    'personal_sync_state',
    'user_personal_settings',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

describe('capture ingest: AI queue, unknown-layout samples, test arrival', () => {
  it('consent yes + an unreadable body queues the item and stores one masked sample', async () => {
    const { secret } = await setupCaptureUser('u-q-yes', 'QYes', 'yes');
    const before = Date.now();
    const res = await postLineCapture(secret, unreadableBody(Date.UTC(2026, 11, 9, 2, 0, 0), ACCOUNT));
    expect(res.status).toBe(200);
    const result = await json<CaptureItemResult>(res);
    const after = Date.now();

    const queue = await env.DB.prepare(
      'SELECT item_id, user_id, attempts, last_error, next_run_at, created_at FROM personal_capture_ai_queue',
    ).all<{
      item_id: string;
      user_id: string;
      attempts: number;
      last_error: string | null;
      next_run_at: string;
      created_at: string;
    }>();
    expect(queue.results).toHaveLength(1);
    const q = queue.results[0]!;
    expect(q.item_id).toBe(result.id);
    expect(q.user_id).toBe('u-q-yes');
    expect(q.attempts).toBe(0);
    expect(q.last_error).toBeNull();
    expect(q.next_run_at).toBe(q.created_at);
    const runAt = Date.parse(q.next_run_at);
    expect(runAt).toBeGreaterThanOrEqual(before - 1000);
    expect(runAt).toBeLessThanOrEqual(after + 1000);

    const samples = await env.DB.prepare(
      'SELECT reason, masked_text, corrected_fields, delivered_at FROM capture_samples',
    ).all<{
      reason: string;
      masked_text: string;
      corrected_fields: string | null;
      delivered_at: string | null;
    }>();
    expect(samples.results).toHaveLength(1);
    const s = samples.results[0]!;
    expect(s.reason).toBe('unknown');
    expect(s.corrected_fields).toBeNull();
    expect(s.delivered_at).toBeNull();
    expect(s.masked_text).not.toContain(ACCOUNT);
    for (let i = 0; i + 5 <= ACCOUNT.length; i++) {
      expect(s.masked_text).not.toContain(ACCOUNT.slice(i, i + 5));
    }
  });

  it('the same layout from another consenting user still leaves one sample row', async () => {
    const a = await setupCaptureUser('u-q-a', 'QA', 'yes');
    const b = await setupCaptureUser('u-q-b', 'QB', 'yes');
    expect(
      (await postLineCapture(a.secret, unreadableBody(Date.UTC(2026, 11, 9, 2, 0, 0), ACCOUNT))).status,
    ).toBe(200);
    expect(
      (await postLineCapture(b.secret, unreadableBody(Date.UTC(2026, 11, 9, 3, 0, 0), OTHER_ACCOUNT)))
        .status,
    ).toBe(200);

    expect(await count('personal_capture_ai_queue')).toBe(2);
    expect(await count('capture_samples')).toBe(1);
  });

  it.each([
    ['no', 'u-q-no'],
    [null, 'u-q-none'],
  ] as const)('consent %s → no queue rows and no samples', async (consent, userId) => {
    const { secret } = await setupCaptureUser(userId, 'QNone', consent);
    const res = await postLineCapture(secret, unreadableBody(Date.UTC(2026, 11, 9, 2, 0, 0), ACCOUNT));
    expect(res.status).toBe(200);
    expect(await count('personal_planned_items')).toBe(1);
    expect(await count('personal_capture_ai_queue')).toBe(0);
    expect(await count('capture_samples')).toBe(0);
  });

  it('a test arrival with no consent row creates one with choice null and last_test_at set', async () => {
    const { secret } = await setupCaptureUser('u-q-test', 'QTest', null);
    const body = [
      CAPTURE_LINE_MAGIC,
      CAPTURE_TEST_SOURCE,
      String(Date.UTC(2026, 11, 9, 2, 0, 0)),
      'CoinCrew',
      'Thử kết nối MacroDroid',
    ].join('\n');
    expect((await postLineCapture(secret, body)).status).toBe(200);

    const row = await env.DB.prepare(
      'SELECT choice, decided_at, apps_json, last_test_at FROM personal_capture_consent WHERE user_id = ?',
    )
      .bind('u-q-test')
      .first<{ choice: string | null; decided_at: string | null; apps_json: string | null; last_test_at: string | null }>();
    expect(row).not.toBeNull();
    expect(row!.choice).toBeNull();
    expect(row!.decided_at).toBeNull();
    expect(row!.apps_json).toBeNull();
    expect(row!.last_test_at).toBeTruthy();
    expect(await count('personal_capture_ai_queue')).toBe(0);
    expect(await count('capture_samples')).toBe(0);
  });

  it('a test arrival with consent yes is never queued or sampled and keeps the choice', async () => {
    const { secret } = await setupCaptureUser('u-q-test-yes', 'QTestYes', 'yes');
    const body = [
      CAPTURE_LINE_MAGIC,
      CAPTURE_TEST_SOURCE,
      String(Date.UTC(2026, 11, 9, 2, 0, 0)),
      'CoinCrew',
      'Thử kết nối MacroDroid',
    ].join('\n');
    expect((await postLineCapture(secret, body)).status).toBe(200);

    const row = await env.DB.prepare(
      'SELECT choice, last_test_at FROM personal_capture_consent WHERE user_id = ?',
    )
      .bind('u-q-test-yes')
      .first<{ choice: string | null; last_test_at: string | null }>();
    expect(row!.choice).toBe('yes');
    expect(row!.last_test_at).toBeTruthy();
    expect(await count('personal_capture_ai_queue')).toBe(0);
    expect(await count('capture_samples')).toBe(0);
  });

  it("every new item's meta.read equals the parsed fields", async () => {
    const { sid, secret } = await setupCaptureUser('u-q-read', 'QRead', null);
    const body = [
      CAPTURE_LINE_MAGIC,
      'com.VCB',
      String(Date.UTC(2026, 10, 29, 12, 40, 0)),
      'VCB Digibank',
      'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM',
    ].join('\n');
    expect((await postLineCapture(secret, body)).status).toBe(200);
    expect(
      (await postLineCapture(secret, unreadableBody(Date.UTC(2026, 11, 9, 2, 0, 0), ACCOUNT))).status,
    ).toBe(200);

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(planned.items).toHaveLength(2);
    for (const item of planned.items) {
      const draft = item.draft as unknown as CaptureDraft;
      const meta = item.meta as unknown as CaptureMeta;
      expect(meta.read).toEqual({
        amount: draft.amount,
        direction: draft.type === 'expense' ? 'out' : draft.type === 'income' ? 'in' : null,
        merchant: draft.merchant,
        occurredAt: draft.occurredAt,
      });
    }
    const readable = planned.items.find(
      (i) => (i.draft as unknown as CaptureDraft).amount === 85_000,
    )!;
    expect((readable.meta as unknown as CaptureMeta).read).toMatchObject({
      amount: 85_000,
      direction: 'out',
      occurredAt: '2026-11-29T12:40:00.000Z',
    });
  });
});
