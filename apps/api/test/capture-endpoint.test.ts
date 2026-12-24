import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  BudgetsProgressResponse,
  CaptureDraft,
  CategoriesResponse,
  EntryView,
  PlannedItemsResponse,
  WalletDetailResponse,
  WalletsResponse,
} from '@cc/core';
import type { CaptureKeyCreated } from '@cc/core-capture';
import type { CaptureItemResult } from '@cc/api-domain';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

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
    await postJson('/api/me/personal/capture/keys', sid, { name: 'iPhone Shortcut' }),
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

describe('POST /api/capture/items', () => {
  it('adds an item', async () => {
    const { sid, secret } = await setupCaptureUser('u-cap-add', 'CapAdd');
    const prepareSpy = vi.spyOn(env.DB, 'prepare');

    const res = await postCapture(secret, {
      source: 'android:com.VCB',
      rawText:
        'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM',
    });

    expect(res.status).toBe(200);
    const body = await json<CaptureItemResult>(res);
    expect(body.id).toBeTruthy();
    expect(body.duplicate).toBe(false);
    expect(prepareSpy.mock.calls.length).toBeLessThanOrEqual(15);

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(planned.items).toHaveLength(1);
    const item = planned.items[0]!;
    expect(item.id).toBe(body.id);
    expect(item.kind).toBe('capture');
    expect(item.status).toBe('waiting');
    const draft = item.draft as unknown as CaptureDraft;
    expect(draft.amount).toBe(85_000);
    expect(draft.type).toBe('expense');
    expect(draft.currency).toBe('VND');
  });

  it('same item twice is stored once', async () => {
    const { secret } = await setupCaptureUser('u-cap-dup', 'CapDup');

    const payload = {
      source: 'shortcut',
      externalRef: 'ext-001',
      amount: 85_000,
      currency: 'VND',
      merchant: 'Highlands Coffee',
      occurredAt: '2026-11-29T19:40',
    };

    const res1 = await postCapture(secret, payload);
    expect(res1.status).toBe(200);
    const first = await json<CaptureItemResult>(res1);
    expect(first.duplicate).toBe(false);

    const res2 = await postCapture(secret, payload);
    expect(res2.status).toBe(200);
    const second = await json<CaptureItemResult>(res2);
    expect(second.duplicate).toBe(true);
    expect(second.id).toBe(first.id);

    // Racing retries in the same second (Review Focus 1)
    const racePayload = {
      source: 'shortcut',
      externalRef: 'ext-race-002',
      amount: 45_000,
      currency: 'VND',
      occurredAt: '2026-11-29T19:45',
    };
    const [rA, rB] = await Promise.all([
      postCapture(secret, racePayload),
      postCapture(secret, racePayload),
    ]);
    expect(rA.status).toBe(200);
    expect(rB.status).toBe(200);
    const [bA, bB] = await Promise.all([
      json<CaptureItemResult>(rA),
      json<CaptureItemResult>(rB),
    ]);
    expect(bA.id).toBe(bB.id);
    expect([bA.duplicate, bB.duplicate].sort()).toEqual([false, true]);

    const countRow = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM personal_planned_items WHERE kind = 'capture' AND ref_key = 'shortcut:ext-race-002'",
    ).first<{ n: number }>();
    expect(countRow?.n).toBe(1);
  });

  it('no devices row', async () => {
    const { secret } = await setupCaptureUser('u-cap-dev', 'CapDev');

    const before = await env.DB.prepare('SELECT COUNT(*) AS n FROM devices').first<{
      n: number;
    }>();

    const res = await postCapture(secret, {
      source: 'apple_pay',
      amount: 50_000,
      merchant: 'Phở Hoà',
    });
    expect(res.status).toBe(200);

    const after = await env.DB.prepare('SELECT COUNT(*) AS n FROM devices').first<{
      n: number;
    }>();
    expect(after?.n).toBe(before?.n);
  });

  it('bad input', async () => {
    const { secret } = await setupCaptureUser('u-cap-bad', 'CapBad');

    // Missing both rawText and amount
    const missingBoth = await postCapture(secret, { source: 'shortcut' });
    expect(missingBoth.status).toBe(400);
    const missingErr = await json<{ error: { code: string; message: string } }>(
      missingBoth,
    );
    expect(missingErr.error.code).toBe('BAD_INPUT');

    // amount: 0
    const zeroAmount = await postCapture(secret, {
      source: 'shortcut',
      amount: 0,
    });
    expect(zeroAmount.status).toBe(400);
    const zeroErr = await json<{ error: { code: string; message: string } }>(
      zeroAmount,
    );
    expect(zeroErr.error.code).toBe('BAD_INPUT');
    expect(zeroErr.error.message).toContain('amount');

    // 9 KB body -> 413 TOO_LARGE
    const bigBody = JSON.stringify({
      source: 'shortcut',
      amount: 10_000,
      extraPadding: 'x'.repeat(9 * 1024),
    });
    const tooLarge = await postCapture(secret, bigBody);
    expect(tooLarge.status).toBe(413);
    const largeErr = await json<{ error: { code: string; message: string } }>(
      tooLarge,
    );
    expect(largeErr.error.code).toBe('TOO_LARGE');

    // Unknown field ignored -> 200
    const withUnknown = await postCapture(secret, {
      source: 'shortcut',
      amount: 25_000,
      unknownExtraField: { nested: true },
    });
    expect(withUnknown.status).toBe(200);
  });

  it('limits', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T12:00:15.000Z'));

    const { secret } = await setupCaptureUser('u-cap-limit', 'CapLimit');

    for (let i = 1; i <= 30; i++) {
      const res = await postCapture(secret, {
        source: 'shortcut',
        externalRef: `lim-${i}`,
        amount: 10_000 + i,
      });
      expect(res.status).toBe(200);
    }

    const thirtyFirst = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'lim-31',
      amount: 99_000,
    });
    expect(thirtyFirst.status).toBe(429);
    const err = await json<{
      error: { code: string; message: string; retry_after: number };
    }>(thirtyFirst);
    expect(err.error.code).toBe('RATE_LIMITED');
    expect(typeof err.error.retry_after).toBe('number');
    expect(err.error.retry_after).toBeGreaterThan(0);
    expect(err.error.retry_after).toBeLessThanOrEqual(60);
  }, 30_000);

  it('revoked or personal off', async () => {
    const userId = 'u-cap-off';
    const { sid, keyId, secret } = await setupCaptureUser(userId, 'CapOff');

    // Revoke key -> next call 401 BAD_KEY
    const revokeRes = await postJson(
      `/api/me/personal/capture/keys/${keyId}/revoke`,
      sid,
      {},
    );
    expect(revokeRes.status).toBe(204);

    const afterRevoke = await postCapture(secret, {
      source: 'shortcut',
      amount: 50_000,
    });
    expect(afterRevoke.status).toBe(401);
    const revokeErr = await json<{ error: { code: string } }>(afterRevoke);
    expect(revokeErr.error.code).toBe('BAD_KEY');

    // Create a fresh key, switch personal area off -> next call 403 PERSONAL_OFF
    const key2 = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'Key 2' }),
    );
    await switchOn(userId, 0);

    const afterOff = await postCapture(key2.secret, {
      source: 'shortcut',
      amount: 50_000,
    });
    expect(afterOff.status).toBe(403);
    const offErr = await json<{ error: { code: string } }>(afterOff);
    expect(offErr.error.code).toBe('PERSONAL_OFF');
  });

  it('Vietnam date', async () => {
    const { secret } = await setupCaptureUser('u-cap-vn', 'CapVn');

    const resUtc = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'vn-utc',
      amount: 40_000,
      occurredAt: '2026-11-28T23:30:00Z',
    });
    expect(resUtc.status).toBe(200);
    const utcBody = await json<CaptureItemResult>(resUtc);

    const rowUtc = await env.DB.prepare(
      'SELECT due_on FROM personal_planned_items WHERE id = ?',
    )
      .bind(utcBody.id)
      .first<{ due_on: string }>();
    expect(rowUtc?.due_on).toBe('2026-11-29');

    const resLocal = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'vn-local',
      amount: 55_000,
      occurredAt: '2026-11-29T19:40',
    });
    expect(resLocal.status).toBe(200);
    const localBody = await json<CaptureItemResult>(resLocal);

    const rowLocal = await env.DB.prepare(
      'SELECT due_on, draft FROM personal_planned_items WHERE id = ?',
    )
      .bind(localBody.id)
      .first<{ due_on: string; draft: string }>();
    expect(rowLocal?.due_on).toBe('2026-11-29');
    const draftLocal = JSON.parse(rowLocal!.draft) as CaptureDraft;
    // 19:40 Vietnam time (UTC+7) === 12:40 UTC
    expect(draftLocal.occurredAt).toBe('2026-11-29T12:40:00.000Z');
  });

  it('waiting item moves nothing', async () => {
    const userId = 'u-cap-noop';
    const { sid, food, secret } = await setupCaptureUser(userId, 'CapNoop', 5_000_000);

    const budgetRes = await postJson('/api/me/personal/budgets', sid, {
      target: { kind: 'category', categoryId: food.id },
      currency: 'VND',
      amount: 2_000_000,
      periodKind: 'month',
      monthStartDay: 1,
      excludedWalletIds: [],
      today: '2026-11-29',
    });
    expect(budgetRes.status).toBe(201);

    const walletsBefore = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    const reportBefore = await json<unknown>(
      await call(
        '/api/me/personal/report?mode=month&month=2026-11&today=2026-11-29',
        as(sid),
      ),
    );
    const progressBefore = await json<BudgetsProgressResponse>(
      await call('/api/me/personal/budgets/progress', as(sid)),
    );

    const capRes = await postCapture(secret, {
      source: 'apple_pay',
      amount: 120_000,
      currency: 'VND',
      walletHint: 'VCB chính',
      occurredAt: '2026-11-29T12:00',
    });
    expect(capRes.status).toBe(200);

    const walletsAfter = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    const reportAfter = await json<unknown>(
      await call(
        '/api/me/personal/report?mode=month&month=2026-11&today=2026-11-29',
        as(sid),
      ),
    );
    const progressAfter = await json<BudgetsProgressResponse>(
      await call('/api/me/personal/budgets/progress', as(sid)),
    );

    expect(walletsAfter).toEqual(walletsBefore);
    expect(reportAfter).toEqual(reportBefore);
    expect(progressAfter).toEqual(progressBefore);
  });

  it('flags a duplicate', async () => {
    const userId = 'u-cap-flag';
    const { sid, wallet, food, secret } = await setupCaptureUser(userId, 'CapFlag');

    // 1. Confirmed 85,000 expense at 19:30 on the same wallet
    const txRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      categoryId: food.id,
      amount: 85_000,
      date: '2026-11-29',
      time: '19:30',
      note: 'GrabFood',
      tags: [],
    });
    expect(txRes.status).toBe(201);
    const txBody = await json<{ entries: EntryView[] }>(txRes);
    const txId = txBody.entries[0]!.id;

    const capTxRes = await postCapture(secret, {
      source: 'apple_pay',
      externalRef: 'dup-tx-1',
      amount: 85_000,
      currency: 'VND',
      walletHint: 'VCB chính',
      occurredAt: '2026-11-29T19:40',
    });
    expect(capTxRes.status).toBe(200);
    const capTx = await json<CaptureItemResult>(capTxRes);

    const txFlags = await env.DB.prepare(
      'SELECT match_kind, match_id FROM personal_capture_flags WHERE item_id = ?',
    )
      .bind(capTx.id)
      .all<{ match_kind: string; match_id: string }>();
    expect(txFlags.results).toContainEqual({
      match_kind: 'transaction',
      match_id: txId,
    });

    // 2. Group expense the owner paid 300,000 yesterday (2026-11-28)
    const tripId = 't-cap-flag';
    const myPid = 'p-cap-me';
    const otherPid = 'p-cap-other';
    const groupTxId = 'gx-cap-1';

    await env.DB.prepare(
      "INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at) VALUES (?, 'Nhóm ăn trưa', 'VND', 1, ?, 'gt-cap', 'vt-cap', 0, '2026-11-01T00:00:00.000Z')",
    )
      .bind(tripId, userId)
      .run();
    await env.DB.prepare(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES (?, ?, 'Owner', 'owner', ?, 'active', 0, '2026-11-01T00:00:00.000Z')",
    )
      .bind(myPid, tripId, userId)
      .run();
    await env.DB.prepare(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES (?, ?, 'Bạn', 'ban', NULL, 'active', 1, '2026-11-01T00:00:00.000Z')",
    )
      .bind(otherPid, tripId)
      .run();
    await env.DB.prepare(
      "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, created_at, updated_at) VALUES (?, ?, NULL, 1, ?, 'expense', 'Ăn trưa nhóm', 300000, 'VND', '2026-11-28', ?, 'equal', 'approved', ?, '2026-11-28T05:00:00.000Z', '2026-11-28T05:00:00.000Z')",
    )
      .bind(groupTxId, groupTxId, tripId, myPid, myPid)
      .run();
    await env.DB.prepare(
      'INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES (?, ?, 1, 150000), (?, ?, 1, 150000)',
    )
      .bind(groupTxId, myPid, groupTxId, otherPid)
      .run();

    const capGroupRes = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'dup-grp-1',
      amount: 300_000,
      currency: 'VND',
      occurredAt: '2026-11-29T10:00',
    });
    expect(capGroupRes.status).toBe(200);
    const capGroup = await json<CaptureItemResult>(capGroupRes);

    const groupFlags = await env.DB.prepare(
      'SELECT match_kind, match_id FROM personal_capture_flags WHERE item_id = ?',
    )
      .bind(capGroup.id)
      .all<{ match_kind: string; match_id: string }>();
    expect(groupFlags.results).toContainEqual({
      match_kind: 'group_expense',
      match_id: groupTxId,
    });
  });

  it('raw text stored', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const fixedNow = new Date('2026-11-29T12:00:00.000Z');
    vi.setSystemTime(fixedNow);

    const { secret } = await setupCaptureUser('u-cap-raw', 'CapRaw');
    const sampleText =
      'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM';

    const res = await postCapture(secret, {
      source: 'android:com.VCB',
      rawText: sampleText,
    });
    expect(res.status).toBe(200);
    const body = await json<CaptureItemResult>(res);

    const rawRow = await env.DB.prepare(
      'SELECT item_id, raw_text, expires_at FROM personal_capture_raw WHERE item_id = ?',
    )
      .bind(body.id)
      .first<{ item_id: string; raw_text: string; expires_at: string }>();

    expect(rawRow).not.toBeNull();
    expect(rawRow!.raw_text).toBe(sampleText);

    const expectedExpiry = new Date(
      fixedNow.getTime() + 60 * 86_400_000,
    ).toISOString();
    expect(rawRow!.expires_at).toBe(expectedExpiry);
  });
});
