import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { CaptureItemResult } from '@cc/api-domain';
import type { CaptureKeyCreated } from '@cc/core-capture';
import type { CategoriesResponse, InboxResponse, WalletDetailResponse } from '@cc/core';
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

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

  const wallet = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'VCB chính',
        currency: 'VND',
        startAmount: 10_000_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;

  const cats = (
    await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
  ).categories;
  const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid' }),
  );

  return { sid, wallet, food, secret: keyCreated.secret };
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
  await env.DB.prepare('DELETE FROM personal_recurring_rule_tags').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rules').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_group_link_tags').run();
  await env.DB.prepare('DELETE FROM personal_group_links').run();
  await env.DB.prepare('DELETE FROM personal_trip_cache').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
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

describe('GET /me/personal/inbox flag summaries', () => {
  it('returns matched transaction amount and wallet name and matched group expense group name', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T12:00:00.000Z'));

    const userId = 'u-inb-sum';
    const { sid, wallet, food, secret } = await setupUser(userId, 'SummaryUser');

    // 1. Existing personal transaction
    const txRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      categoryId: food.id,
      amount: 85_000,
      date: '2026-11-29',
      time: '19:15',
      note: 'Phở Thìn',
      tags: [],
    });
    expect(txRes.status).toBe(201);

    // 2. Existing group expense paid by the owner
    const tripId = 't-sum-grp';
    const myPid = 'p-sum-me';
    const otherPid = 'p-sum-other';
    const groupTxId = 'gx-sum-1';

    await env.DB.prepare(
      "INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at) VALUES (?, 'Nhóm ăn trưa', 'VND', 1, ?, 'gt-sum', 'vt-sum', 0, '2026-11-01T00:00:00.000Z')",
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
      "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, created_at, updated_at) VALUES (?, ?, NULL, 1, ?, 'expense', 'Bún chả nhóm', 300000, 'VND', '2026-11-29', ?, 'equal', 'approved', ?, '2026-11-29T05:00:00.000Z', '2026-11-29T05:00:00.000Z')",
    )
      .bind(groupTxId, groupTxId, tripId, myPid, myPid)
      .run();
    await env.DB.prepare(
      'INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES (?, ?, 1, 150000), (?, ?, 1, 150000)',
    )
      .bind(groupTxId, myPid, groupTxId, otherPid)
      .run();

    // 3. Capture items matching each
    const capTx = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        externalRef: 'sum-tx-1',
        amount: 85_000,
        currency: 'VND',
        merchant: 'PHO THIN',
        walletHint: 'VCB chính',
        occurredAt: '2026-11-29T19:20:00+07:00',
      }),
    );

    const capGrp = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'sum-grp-1',
        amount: 300_000,
        currency: 'VND',
        merchant: 'BUN CHA',
        walletHint: 'VCB chính',
        occurredAt: '2026-11-29T12:30:00+07:00',
      }),
    );

    const inboxRes = await call('/api/me/personal/inbox', as(sid));
    expect(inboxRes.status).toBe(200);
    const inbox = await json<InboxResponse>(inboxRes);
    const items = inbox.days.flatMap((d) => d.items);

    const txItem = items.find((it) => it.id === capTx.id);
    const txFlag = txItem?.capture?.flags.find((f) => f.kind === 'transaction');
    expect(txFlag?.summary).toMatchObject({
      amount: 85_000,
      currency: 'VND',
      title: 'Phở Thìn',
      walletName: 'VCB chính',
      groupName: null,
    });
    expect(txFlag?.summary?.at).toContain('2026-11-29');

    const grpItem = items.find((it) => it.id === capGrp.id);
    const grpFlag = grpItem?.capture?.flags.find((f) => f.kind === 'group_expense');
    expect(grpFlag?.summary).toMatchObject({
      amount: 300_000,
      currency: 'VND',
      title: 'Bún chả nhóm',
      at: '2026-11-29',
      groupName: 'Nhóm ăn trưa',
    });
  });
});
