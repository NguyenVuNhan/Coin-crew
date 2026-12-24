import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { BatchDismissResult, WalletDetailResponse } from '@cc/core';
import type { CaptureKeyCreated } from '@cc/core-capture';
import type { CaptureItemResult } from '@cc/api-domain';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

function postCapture(secret: string, body: unknown): Promise<Response> {
  return call('/api/capture/items', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function setupInboxUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

  const wallet = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'VCB',
        currency: 'VND',
        startAmount: 10_000_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;

  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'Android' }),
  );

  return { sid, wallet, secret: keyCreated.secret };
}

async function captureItem(secret: string, amount: number, merchant: string, occurredAt: string) {
  const res = await postCapture(secret, {
    source: 'vcb',
    raw_text: `GD -${amount} VND tai ${merchant}`,
    amount,
    direction: 'out',
    merchant,
    occurred_at: occurredAt,
  });
  expect(res.status).toBe(200);
  return (await json<CaptureItemResult>(res)).id;
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_wallet_credit').run();
  await env.DB.prepare('DELETE FROM personal_capture_flags').run();
  await env.DB.prepare('DELETE FROM personal_capture_raw').run();
  await env.DB.prepare('DELETE FROM personal_capture_seen').run();
  await env.DB.prepare('DELETE FROM personal_capture_counters').run();
  await env.DB.prepare('DELETE FROM personal_capture_templates').run();
  await env.DB.prepare('DELETE FROM personal_capture_accounts').run();
  await env.DB.prepare('DELETE FROM personal_merchant_memory').run();
  await env.DB.prepare('DELETE FROM personal_capture_keys').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('POST /api/me/personal/inbox/dismiss-batch', () => {
  it('requires owner auth and puts another user id, missing id, or already resolved id in failed', async () => {
    const owner = await setupInboxUser('u-db-owner', 'Owner');
    const other = await setupInboxUser('u-db-other', 'Other');

    const unauth = await call('/api/me/personal/inbox/dismiss-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: ['x'] }),
    });
    expect(unauth.status).toBe(401);

    const ownId1 = await captureItem(owner.secret, 50_000, 'Cafe A', '2026-11-27T08:00:00.000Z');
    const ownId2 = await captureItem(owner.secret, 75_000, 'Cafe B', '2026-11-27T09:00:00.000Z');
    const otherId = await captureItem(other.secret, 90_000, 'Other Cafe', '2026-11-27T10:00:00.000Z');

    // Pre-dismiss ownId2 so it is already resolved
    const preDismiss = await postJson(`/api/me/personal/inbox/${ownId2}/dismiss`, owner.sid, {
      reason: 'duplicate',
    });
    expect(preDismiss.status).toBe(200);

    const res = await postJson('/api/me/personal/inbox/dismiss-batch', owner.sid, {
      ids: [ownId1, otherId, 'non-existent', ownId2],
      reason: 'duplicate',
    });
    expect(res.status).toBe(200);
    const body = await json<BatchDismissResult>(res);
    expect(body).toEqual({
      dismissed: [ownId1],
      failed: [otherId, 'non-existent', ownId2],
    });

    // Other user's item must remain untouched (waiting)
    const otherRow = await env.DB.prepare(
      'SELECT status, resolved_at FROM personal_planned_items WHERE id = ?',
    )
      .bind(otherId)
      .first<{ status: string; resolved_at: string | null }>();
    expect(otherRow?.status).toBe('waiting');
    expect(otherRow?.resolved_at).toBeNull();
  });

  it('produces identical DB rows to calling the single dismiss endpoint for each id', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T10:00:00.000Z'));

    const singleUser = await setupInboxUser('u-db-single', 'Single');
    const batchUser = await setupInboxUser('u-db-batch', 'Batch');

    const s1 = await captureItem(singleUser.secret, 120_000, 'Pho 1', '2026-11-28T01:00:00.000Z');
    const s2 = await captureItem(singleUser.secret, 120_000, 'Pho 2', '2026-11-28T01:05:00.000Z');

    const b1 = await captureItem(batchUser.secret, 120_000, 'Pho 1', '2026-11-28T01:00:00.000Z');
    const b2 = await captureItem(batchUser.secret, 120_000, 'Pho 2', '2026-11-28T01:05:00.000Z');

    // Add flags to both pairs so we verify flags deletion parity too
    await env.DB.prepare(
      'INSERT INTO personal_capture_flags (item_id, match_kind, match_id, created_at) VALUES (?, ?, ?, ?)',
    )
      .bind(s1, 'transaction', 'tx-fake-1', '2026-11-28T01:00:00.000Z')
      .run();
    await env.DB.prepare(
      'INSERT INTO personal_capture_flags (item_id, match_kind, match_id, created_at) VALUES (?, ?, ?, ?)',
    )
      .bind(b1, 'transaction', 'tx-fake-1', '2026-11-28T01:00:00.000Z')
      .run();

    // Dismiss via single endpoint
    expect(
      (await postJson(`/api/me/personal/inbox/${s1}/dismiss`, singleUser.sid, { reason: 'duplicate' }))
        .status,
    ).toBe(200);
    expect(
      (await postJson(`/api/me/personal/inbox/${s2}/dismiss`, singleUser.sid, { reason: 'duplicate' }))
        .status,
    ).toBe(200);

    // Dismiss via batch endpoint at the same frozen timestamp
    const batchRes = await postJson('/api/me/personal/inbox/dismiss-batch', batchUser.sid, {
      ids: [b1, b2],
      reason: 'duplicate',
    });
    expect(batchRes.status).toBe(200);
    expect(await json<BatchDismissResult>(batchRes)).toEqual({
      dismissed: [b1, b2],
      failed: [],
    });

    const singleRows = (
      await env.DB.prepare(
        'SELECT status, resolved_at, meta FROM personal_planned_items WHERE user_id = ? ORDER BY due_on, meta',
      )
        .bind('u-db-single')
        .all<{ status: string; resolved_at: string | null; meta: string | null }>()
    ).results;
    const batchRows = (
      await env.DB.prepare(
        'SELECT status, resolved_at, meta FROM personal_planned_items WHERE user_id = ? ORDER BY due_on, meta',
      )
        .bind('u-db-batch')
        .all<{ status: string; resolved_at: string | null; meta: string | null }>()
    ).results;

    expect(batchRows).toEqual(singleRows);
    for (const row of batchRows) {
      expect(row.status).toBe('dismissed');
      expect(row.resolved_at).toBe('2026-11-28T10:00:00.000Z');
      expect(JSON.parse(row.meta!).dismissReason).toBe('duplicate');
    }

    // Raw texts and flags deleted for both
    const rawCount = await env.DB.prepare(
      'SELECT COUNT(*) as c FROM personal_capture_raw WHERE user_id = ?',
    )
      .bind('u-db-batch')
      .first<{ c: number }>();
    const flagCount = await env.DB.prepare(
      'SELECT COUNT(*) as c FROM personal_capture_flags WHERE item_id IN (?, ?)',
    )
      .bind(b1, b2)
      .first<{ c: number }>();
    expect(rawCount?.c).toBe(0);
    expect(flagCount?.c).toBe(0);
  });

  it('enforces the 200-id cap and rejects invalid payloads', async () => {
    const owner = await setupInboxUser('u-db-cap', 'Cap');

    const overCap = Array.from({ length: 201 }, (_, i) => `id-${i}`);
    const res = await postJson('/api/me/personal/inbox/dismiss-batch', owner.sid, {
      ids: overCap,
    });
    expect(res.status).toBe(422);

    const badReason = await postJson('/api/me/personal/inbox/dismiss-batch', owner.sid, {
      ids: ['id-1'],
      reason: 'invalid_reason',
    });
    expect(badReason.status).toBe(422);

    const empty = await postJson('/api/me/personal/inbox/dismiss-batch', owner.sid, {
      ids: [],
    });
    expect(empty.status).toBe(200);
    expect(await json<BatchDismissResult>(empty)).toEqual({ dismissed: [], failed: [] });
  });
});
