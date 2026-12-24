import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, type CaptureKeyCreated } from '@cc/core-capture';
import {
  type CaptureDraft,
  type CaptureMeta,
  type EntriesResponse,
  type InboxResponse,
  type WalletDetailResponse,
} from '@cc/core';
import { merchantKey, type CaptureItemResult } from '@cc/api-domain';
import type { Env } from '@cc/api-db/env';
import { runCaptureAi } from '../src/capture/ai/runner';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });
const aiEnv = { ...env, GEMINI_API_KEY: 'test-gemini', GROQ_API_KEY: 'test-groq' } as Env;

// 2026-12-09 09:00:00+07:00 = 2026-12-09 02:00:00Z (morning bucket)
const BASE_EPOCH = Date.UTC(2026, 11, 9, 2, 0, 0);

function body(epochMs: number, text: string, pkg = 'com.VCB'): string {
  return [CAPTURE_LINE_MAGIC, pkg, String(epochMs), 'VCB Digibank', text].join('\n');
}

const unreadable = (n: number, pkg = 'com.VCB') =>
  body(BASE_EPOCH + n * 1000, `Tai khoan 0011001234567 vua co bien dong so ${n}. Mo ung dung de xem chi tiet`, pkg);

async function setupUser(userId: string) {
  const sid = await memberSid(userId, userId);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  const w1Res = await addWallet(sid, {
    name: 'VCB chính',
    currency: 'VND',
    startAmount: 10_000_000,
    startDate: '2026-01-01',
  });
  const w1 = (await json<WalletDetailResponse>(w1Res)).wallet.id;
  const w2Res = await addWallet(sid, {
    name: 'Thẻ tín dụng',
    currency: 'VND',
    startAmount: 0,
    startDate: '2026-01-01',
  });
  const w2 = (await json<WalletDetailResponse>(w2Res)).wallet.id;

  expect((await postJson('/api/me/personal/capture/consent', sid, { choice: 'yes' }, 'PUT')).status).toBe(200);
  const key = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid · 09/12' }),
  );
  return { sid, secret: key.secret, w1, w2 };
}

async function capture(secret: string, text: string): Promise<string> {
  const res = await call('/api/capture/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
    body: text,
  });
  expect(res.status).toBe(200);
  return (await json<CaptureItemResult>(res)).id!;
}

type Entry = Record<string, unknown>;
const entry = (i: number, extra: Entry = {}): Entry => ({
  i,
  amount: '50000',
  currency: 'VND',
  direction: 'out',
  merchant: 'GRAB FOOD',
  occurred_at: null,
  account_last4: '4567',
  not_payment: false,
  ...extra,
});
const geminiOk = (items: Entry[]) =>
  Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] });
const groqOk = (items: Entry[]) =>
  Response.json({ choices: [{ message: { content: JSON.stringify({ items }) } }] });

function mockGemini(items: Entry[]) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return url.includes('generativelanguage') ? geminiOk(items) : groqOk([]);
  });
}

async function itemRow(id: string) {
  const row = await env.DB.prepare('SELECT draft, meta FROM personal_planned_items WHERE id = ?')
    .bind(id)
    .first<{ draft: string; meta: string }>();
  return {
    draft: JSON.parse(row!.draft) as CaptureDraft,
    meta: JSON.parse(row!.meta) as CaptureMeta & { ai?: boolean },
  };
}

async function flagRows(itemId: string) {
  const res = await env.DB.prepare(
    'SELECT match_kind, match_id FROM personal_capture_flags WHERE item_id = ? ORDER BY match_kind, match_id',
  )
    .bind(itemId)
    .all<{ match_kind: string; match_id: string }>();
  return res.results;
}

const later = (ms = 60_000) => new Date(Date.now() + ms);

afterEach(async () => {
  vi.restoreAllMocks();
  for (const table of [
    'personal_capture_ai_calls',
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
    'personal_transaction_fx',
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

describe('runCaptureAi re-guessing and duplicate flagging (CP-6)', () => {
  it('re-guesses wallet from account_last4 and category + clue from merchant memory after AI fills them', async () => {
    const userId = 'u-ai-reguess-1';
    const { secret, w1 } = await setupUser(userId);
    const foodCat = `${userId}:food`;

    await env.DB.prepare(
      'INSERT INTO personal_capture_accounts (user_id, source, last4, wallet_id, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(userId, 'android:com.VCB', '4567', w1, '2026-12-01T00:00:00.000Z')
      .run();

    const mKey = merchantKey('GRAB FOOD');
    await env.DB.prepare(
      'INSERT INTO personal_merchant_memory (user_id, merchant_key, bucket, category_id, wallet_id, count, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(userId, mKey, 'morning', foodCat, w1, 3, '2026-12-01T00:00:00.000Z')
      .run();

    const id = await capture(secret, unreadable(1));
    const before = await itemRow(id);
    expect(before.draft.walletId).toBeNull();
    expect(before.draft.categoryId).toBeNull();
    expect(before.meta.clue).toBeNull();

    mockGemini([entry(0, { amount: '50000', merchant: 'GRAB FOOD', account_last4: '4567' })]);
    await runCaptureAi(aiEnv, later());

    const after = await itemRow(id);
    expect(after.draft.walletId).toBe(w1);
    expect(after.draft.categoryId).toBe(foodCat);
    expect(after.meta.clue).toEqual({ total: 3, categoryId: foodCat, byBucket: true });
  });

  it('flags a matching confirmed transaction as a duplicate after AI fills the amount', async () => {
    const userId = 'u-ai-reguess-dup';
    const { sid, secret, w1 } = await setupUser(userId);
    const foodCat = `${userId}:food`;

    // Record a matching confirmed transaction at 2026-12-09 09:00 (+07:00) for 50,000 VND
    const txRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: w1,
      categoryId: foodCat,
      amount: 50_000,
      date: '2026-12-09',
      time: '09:00',
      note: 'Grab Food',
    });
    expect(txRes.status).toBe(201);
    const txId = (await json<EntriesResponse>(txRes)).entries[0]!.id;

    await env.DB.prepare(
      'INSERT INTO personal_capture_accounts (user_id, source, last4, wallet_id, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(userId, 'android:com.VCB', '4567', w1, '2026-12-01T00:00:00.000Z')
      .run();

    const id = await capture(secret, unreadable(2));
    // At ingest, amount was null so no duplicate flag could be computed
    expect(await flagRows(id)).toEqual([]);

    mockGemini([entry(0, { amount: '50000', direction: 'out', account_last4: '4567' })]);
    await runCaptureAi(aiEnv, later());

    expect(await flagRows(id)).toEqual([{ match_kind: 'transaction', match_id: txId }]);

    // Verify it surfaces in the inbox response as a duplicate flag
    const inbox = await json<InboxResponse>(await call('/api/me/personal/inbox', as(sid)));
    const view = inbox.days.flatMap((d) => d.items).find((i) => i.id === id);
    expect(view?.capture?.flags).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'transaction', id: txId })]),
    );
  });

  it('does not flag itself as a duplicate, but does flag another matching waiting capture item', async () => {
    const userId = 'u-ai-reguess-waiting';
    const { secret, w1 } = await setupUser(userId);

    // First, ingest an explicit waiting item with amount 50,000 at the same time
    const explicitRes = await call('/api/capture/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'shortcut',
        amount: 50_000,
        currency: 'VND',
        direction: 'out',
        merchant: 'GRAB FOOD',
        occurredAt: new Date(BASE_EPOCH + 3000).toISOString(),
        walletHint: 'VCB chính',
      }),
    });
    expect(explicitRes.status).toBe(200);
    const otherId = (await json<CaptureItemResult>(explicitRes)).id!;

    await env.DB.prepare(
      'INSERT INTO personal_capture_accounts (user_id, source, last4, wallet_id, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(userId, 'android:com.VCB', '4567', w1, '2026-12-01T00:00:00.000Z')
      .run();

    const id = await capture(secret, unreadable(3));
    mockGemini([entry(0, { amount: '50000', direction: 'out', account_last4: '4567' })]);
    await runCaptureAi(aiEnv, later());

    const flags = await flagRows(id);
    expect(flags).toEqual([{ match_kind: 'item', match_id: otherId }]);
    expect(flags.some((f) => f.match_id === id)).toBe(false);
  });

  it('respects walletId and categoryId already set on the draft before AI runs', async () => {
    const userId = 'u-ai-reguess-respect';
    const { secret, w1, w2 } = await setupUser(userId);
    const foodCat = `${userId}:food`;
    const otherCat = `${userId}:shopping`;

    // Account hint points to w1, merchant memory points to foodCat + w1
    await env.DB.prepare(
      'INSERT INTO personal_capture_accounts (user_id, source, last4, wallet_id, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(userId, 'android:com.VCB', '4567', w1, '2026-12-01T00:00:00.000Z')
      .run();
    await env.DB.prepare(
      'INSERT INTO personal_merchant_memory (user_id, merchant_key, bucket, category_id, wallet_id, count, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(userId, merchantKey('GRAB FOOD'), 'morning', foodCat, w1, 5, '2026-12-01T00:00:00.000Z')
      .run();

    const id = await capture(secret, unreadable(4));
    // Pre-set walletId = w2 and categoryId = otherCat on the draft
    const existing = await itemRow(id);
    existing.draft.walletId = w2;
    existing.draft.categoryId = otherCat;
    await env.DB.prepare('UPDATE personal_planned_items SET draft = ? WHERE id = ?')
      .bind(JSON.stringify(existing.draft), id)
      .run();

    mockGemini([entry(0, { amount: '50000', merchant: 'GRAB FOOD', account_last4: '4567' })]);
    await runCaptureAi(aiEnv, later());

    const after = await itemRow(id);
    expect(after.draft.amount).toBe(50_000);
    expect(after.draft.walletId).toBe(w2);
    expect(after.draft.categoryId).toBe(otherCat);
    expect(after.meta.clue).toBeNull();
  });
});
