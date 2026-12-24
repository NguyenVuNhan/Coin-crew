import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, CAPTURE_TEST_SOURCE, type CaptureKeyCreated } from '@cc/core-capture';
import {
  type CaptureDraft,
  type CaptureMeta,
  type CategoriesResponse,
  type PlannedItemsResponse,
  type WalletDetailResponse,
} from '@cc/core';
import { type CaptureIgnoredResult, type CaptureItemResult } from '@cc/api-domain';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function postLineCapture(secret: string, body: string): Promise<Response> {
  return call('/api/capture/items', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'text/plain',
    },
    body,
  });
}

function postJsonCapture(secret: string, body: unknown): Promise<Response> {
  return call('/api/capture/items', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

async function setupCaptureUser(userId: string, name: string, startAmount = 10_000_000) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

  const wallet = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'VCB chính',
        currency: 'VND',
        startAmount,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;

  const cats = (
    await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
  ).categories;
  const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid · 09/12' }),
  );

  return {
    sid,
    wallet,
    food,
    keyId: keyCreated.key.id,
    secret: keyCreated.secret,
  };
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_capture_flags').run();
  await env.DB.prepare('DELETE FROM personal_capture_raw').run();
  await env.DB.prepare('DELETE FROM personal_capture_seen').run();
  await env.DB.prepare('DELETE FROM personal_capture_counters').run();
  await env.DB.prepare('DELETE FROM personal_capture_templates').run();
  await env.DB.prepare('DELETE FROM personal_capture_accounts').run();
  await env.DB.prepare('DELETE FROM personal_merchant_memory').run();
  await env.DB.prepare('DELETE FROM personal_capture_keys').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_budget_excluded_wallets').run();
  await env.DB.prepare('DELETE FROM personal_budget_limits').run();
  await env.DB.prepare('DELETE FROM personal_budgets').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
  await env.DB.prepare('DELETE FROM transaction_shares').run();
  await env.DB.prepare('DELETE FROM transactions').run();
  await env.DB.prepare('DELETE FROM participants').run();
  await env.DB.prepare('DELETE FROM trips').run();
});

describe('POST /api/capture/items (Android line body, OTP drop, test source)', () => {
  it('stores a text/plain line body as a waiting capture item with source = package', async () => {
    const { sid, secret } = await setupCaptureUser('u-and-line', 'AndLine');
    const epochMs = Date.UTC(2026, 10, 29, 12, 40, 0);
    const body = [
      CAPTURE_LINE_MAGIC,
      'com.VCB',
      String(epochMs),
      'VCB Digibank',
      'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM',
    ].join('\n');

    const res = await postLineCapture(secret, body);
    expect(res.status).toBe(200);
    const result = await json<CaptureItemResult>(res);
    expect(result.id).toBeTruthy();
    expect(result.duplicate).toBe(false);

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(planned.items).toHaveLength(1);
    const item = planned.items[0]!;
    expect(item.id).toBe(result.id);
    expect(item.kind).toBe('capture');
    expect(item.status).toBe('waiting');

    const draft = item.draft as unknown as CaptureDraft;
    expect(draft.amount).toBe(85_000);
    expect(draft.type).toBe('expense');
    expect(draft.currency).toBe('VND');
    expect(draft.occurredAt).toBe('2026-11-29T12:40:00.000Z');

    const meta = item.meta as unknown as CaptureMeta;
    expect(meta.source).toBe('com.VCB');
    expect(meta.test).toBeUndefined();
  });

  it('never stores an OTP notification', async () => {
    const userId = 'u-and-otp';
    const { secret } = await setupCaptureUser(userId, 'AndOtp');
    const epochMs = Date.UTC(2026, 10, 29, 13, 0, 0);
    const body = [
      CAPTURE_LINE_MAGIC,
      'com.VCB',
      String(epochMs),
      'VCB Digibank',
      'Ma OTP cua ban la 482913. Khong cung cap cho bat ky ai.',
    ].join('\n');

    const res = await postLineCapture(secret, body);
    expect(res.status).toBe(200);
    const result = await json<CaptureIgnoredResult>(res);
    expect(result).toEqual({ id: null, duplicate: false, ignored: true });

    const plannedCount = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM personal_planned_items WHERE user_id = ?',
    )
      .bind(userId)
      .first<{ n: number }>();
    const rawCount = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM personal_capture_raw WHERE user_id = ?',
    )
      .bind(userId)
      .first<{ n: number }>();
    const templateCount = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM personal_capture_templates WHERE user_id = ?',
    )
      .bind(userId)
      .first<{ n: number }>();

    expect(plannedCount?.n).toBe(0);
    expect(rawCount?.n).toBe(0);
    expect(templateCount?.n).toBe(0);
  });

  it('retry stores once even when re-sent 10 minutes later', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const firstArrival = new Date('2026-11-29T12:40:00.000Z');
    vi.setSystemTime(firstArrival);

    const userId = 'u-and-retry';
    const { secret } = await setupCaptureUser(userId, 'AndRetry');
    const body = [
      CAPTURE_LINE_MAGIC,
      'com.VCB',
      String(firstArrival.getTime()),
      'VCB Digibank',
      'TK 0011****1234 -120,000VND luc 19:40 29/11/2026. SD 23,280,000VND. ND: HIGHLANDS COFFEE',
    ].join('\n');

    const res1 = await postLineCapture(secret, body);
    expect(res1.status).toBe(200);
    const first = await json<CaptureItemResult>(res1);
    expect(first.duplicate).toBe(false);

    // Retry arrives 10 minutes later with the identical line body (same notification time)
    vi.setSystemTime(new Date(firstArrival.getTime() + 10 * 60 * 1000));

    const res2 = await postLineCapture(secret, body);
    expect(res2.status).toBe(200);
    const second = await json<CaptureItemResult>(res2);
    expect(second.duplicate).toBe(true);
    expect(second.id).toBe(first.id);

    const countRow = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM personal_planned_items WHERE user_id = ? AND kind = 'capture'",
    )
      .bind(userId)
      .first<{ n: number }>();
    expect(countRow?.n).toBe(1);
  });

  it('stores an unreadable notification as needs details with raw text', async () => {
    const { sid, secret } = await setupCaptureUser('u-and-unread', 'AndUnread');
    const epochMs = Date.UTC(2026, 10, 29, 14, 0, 0);
    const body = [
      CAPTURE_LINE_MAGIC,
      'com.unknown.bank',
      String(epochMs),
      'Ngân hàng XYZ',
      'Giao dịch thẻ tại cửa hàng ABC đã được xử lý thành công.',
    ].join('\n');

    const res = await postLineCapture(secret, body);
    expect(res.status).toBe(200);
    const result = await json<CaptureItemResult>(res);
    expect(result.duplicate).toBe(false);

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(planned.items).toHaveLength(1);
    const meta = planned.items[0]!.meta as unknown as CaptureMeta;
    expect(meta.needsAmount).toBe(true);

    const rawRow = await env.DB.prepare(
      'SELECT raw_text FROM personal_capture_raw WHERE item_id = ?',
    )
      .bind(result.id)
      .first<{ raw_text: string }>();
    expect(rawRow).not.toBeNull();
    expect(rawRow!.raw_text).toBe(
      'Ngân hàng XYZ\nGiao dịch thẻ tại cửa hàng ABC đã được xử lý thành công.',
    );
  });

  it('stores the test source cc.test with meta.test === true', async () => {
    const { sid, secret } = await setupCaptureUser('u-and-test', 'AndTest');
    const epochMs = Date.UTC(2026, 10, 29, 14, 5, 12);
    const body = [
      CAPTURE_LINE_MAGIC,
      CAPTURE_TEST_SOURCE,
      String(epochMs),
      'CoinCrew',
      'Thử kết nối MacroDroid -10,000VND',
    ].join('\n');

    const res = await postLineCapture(secret, body);
    expect(res.status).toBe(200);
    const result = await json<CaptureItemResult>(res);
    expect(result.duplicate).toBe(false);

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(planned.items).toHaveLength(1);
    const meta = planned.items[0]!.meta as unknown as CaptureMeta;
    expect(meta.source).toBe(CAPTURE_TEST_SOURCE);
    expect(meta.test).toBe(true);
  });

  it('still accepts JSON bodies unchanged', async () => {
    const { sid, secret } = await setupCaptureUser('u-and-json', 'AndJson');

    const res = await postJsonCapture(secret, {
      source: 'shortcut',
      externalRef: 'json-compat-1',
      amount: 65_000,
      currency: 'VND',
      merchant: 'Phở Thìn',
      occurredAt: '2026-11-29T19:40',
    });
    expect(res.status).toBe(200);
    const result = await json<CaptureItemResult>(res);
    expect(result.id).toBeTruthy();
    expect(result.duplicate).toBe(false);

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(planned.items).toHaveLength(1);
    const draft = planned.items[0]!.draft as unknown as CaptureDraft;
    expect(draft.amount).toBe(65_000);
    expect(draft.merchant).toBe('Phở Thìn');
  });
});
