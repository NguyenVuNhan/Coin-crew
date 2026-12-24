import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import {
  reviewCount,
  type CategoriesResponse,
  type InboxResponse,
  type PlannedItemsResponse,
  type WalletDetailResponse,
} from '@cc/core';
import { type CaptureKeyCreated } from '@cc/core-capture';
import { type CaptureItemResult } from '@cc/api-domain';
import { runRecurring } from '../src/personal/recurringJob';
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

async function seedAllocTransfer(
  userId: string,
  id: string,
  fromWalletId: string,
  toWalletId: string,
  amount: number,
  batchId: string,
  dueOn = '2026-11-28',
) {
  const draft = {
    type: 'transfer',
    walletId: fromWalletId,
    toWalletId,
    amount,
    tags: [],
    note: `Payday transfer ${id}`,
    excludeFromReports: true,
  };
  const meta = {
    batchId,
    planId: 'plan-payday-1',
    planName: 'Lương tháng',
  };
  await env.DB.prepare(
    `INSERT INTO personal_planned_items
      (id, user_id, kind, ref_key, rule_id, due_on, draft, meta, status, transaction_id, created_on, resolved_at)
     VALUES (?, ?, 'alloc_transfer', ?, NULL, ?, ?, ?, 'waiting', NULL, ?, NULL)`,
  )
    .bind(id, userId, `ref:${id}`, dueOn, JSON.stringify(draft), JSON.stringify(meta), dueOn)
    .run();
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
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('reviewCount parity between /inbox and /planned', () => {
  it('matches /inbox main-list length for captures (normal + notPayment), waiting recurring items, and a payday batch', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-27T08:00:00.000Z'));

    const userId = 'u-rev-parity';
    const sid = await memberSid(userId, 'ParityUser');
    await switchOn(userId, 1);
    await seedLegacyStarters(userId);

    const salaryWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'VCB chính',
          currency: 'VND',
          startAmount: 20_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;
    const savWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Tiết kiệm',
          currency: 'VND',
          startAmount: 5_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;
    const invWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Đầu tư',
          currency: 'VND',
          startAmount: 2_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    const keyCreated = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'Phone' }),
    );
    const secret = keyCreated.secret;

    // 1. Waiting recurring item
    const ruleRes = await postJson('/api/me/personal/recurring/rules', sid, {
      draft: {
        type: 'expense',
        walletId: salaryWallet.id,
        categoryId: food.id,
        amount: 250_000,
        tags: [],
        note: 'Tiền điện',
      },
      schedule: {
        unit: 'month',
        every: 1,
        monthDay: 28,
        startDate: '2026-11-28',
        end: { kind: 'never' },
      },
      askMe: true,
    });
    expect(ruleRes.status).toBe(201);

    vi.setSystemTime(new Date('2026-11-28T01:15:00.000Z'));
    await runRecurring(env, new Date('2026-11-28T01:15:00.000Z'));

    // 2. Normal captures (2)
    vi.setSystemTime(new Date('2026-11-29T10:00:00.000Z'));
    const cap1 = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'parity-cap-1',
      amount: 45_000,
      currency: 'VND',
      merchant: 'Highlands Coffee',
      occurredAt: '2026-11-29T09:15',
    });
    expect(cap1.status).toBe(200);

    const cap2 = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'parity-cap-2',
      amount: 120_000,
      currency: 'VND',
      merchant: 'Grab Food',
      occurredAt: '2026-11-29T12:30',
    });
    expect(cap2.status).toBe(200);

    // 3. Not-a-payment capture (teach template by dismissing first, then send matching second)
    const firstNotPay = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        externalRef: 'parity-np-1',
        rawText: 'Thong bao phi dich vu 55,000VND tai TK 0011****1234 luc 10:00 29/11/2026',
      }),
    );
    const dismissRes = await postJson(
      `/api/me/personal/inbox/${firstNotPay.id}/dismiss`,
      sid,
      { reason: 'not_payment' },
    );
    expect(dismissRes.status).toBe(200);

    const secondNotPayRes = await postCapture(secret, {
      source: 'android:com.VCB',
      externalRef: 'parity-np-2',
      rawText: 'Thong bao phi dich vu 66,000VND tai TK 0011****5678 luc 11:30 29/11/2026',
    });
    expect(secondNotPayRes.status).toBe(200);

    // 4. Payday allocation batch (3 transfers sharing one batchId)
    await seedAllocTransfer(userId, 'alloc-1', salaryWallet.id, savWallet.id, 3_000_000, 'batch-1');
    await seedAllocTransfer(userId, 'alloc-2', salaryWallet.id, invWallet.id, 2_000_000, 'batch-1');
    await seedAllocTransfer(userId, 'alloc-3', salaryWallet.id, savWallet.id, 1_000_000, 'batch-1');

    // Fetch /inbox and /planned and assert exact parity
    const inboxRes = await call('/api/me/personal/inbox', as(sid));
    expect(inboxRes.status).toBe(200);
    const inbox = await json<InboxResponse>(inboxRes);

    const plannedRes = await call('/api/me/personal/planned', as(sid));
    expect(plannedRes.status).toBe(200);
    const planned = await json<PlannedItemsResponse>(plannedRes);

    const inboxMainCount = inbox.days.reduce((sum, day) => sum + day.items.length, 0);
    const counts = reviewCount(planned.items);

    expect(inbox.notPayment).toHaveLength(1);
    expect(inbox.dismissed).toHaveLength(1);
    expect(counts).toEqual({ total: 6, captures: 2, planned: 4 });
    expect(counts.total).toBe(inboxMainCount);
  });
});
