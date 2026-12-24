import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { BatchConfirmResult, CaptureDraft, CategoriesResponse, WalletDetailResponse } from '@cc/core';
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

async function setupInboxUser(userId: string, name: string, startAmount = 10_000_000) {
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
    secret: keyCreated.secret,
  };
}

async function patchCaptureDraft(itemId: string, patch: Partial<CaptureDraft>): Promise<void> {
  const row = await env.DB.prepare('SELECT draft FROM personal_planned_items WHERE id = ?')
    .bind(itemId)
    .first<{ draft: string }>();
  const current = JSON.parse(row!.draft) as CaptureDraft;
  const next: CaptureDraft = { ...current, ...patch };
  await env.DB.prepare('UPDATE personal_planned_items SET draft = ? WHERE id = ?')
    .bind(JSON.stringify(next), itemId)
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

describe('personal inbox currency & flag safety', () => {
  it('refuses USD capture on VND wallet without entry (422 NEEDS_AMOUNT, no tx written) and allows confirm with VND entry', async () => {
    const userId = 'u-inb-fx';
    const { sid, wallet, food, secret } = await setupInboxUser(userId, 'InbFx');

    const created = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'usd-1',
        amount: 1250,
        currency: 'USD',
        merchant: 'Netflix',
        occurredAt: '2026-11-29T10:00',
      }),
    );

    await patchCaptureDraft(created.id, {
      walletId: wallet.id,
      categoryId: food.id,
      currency: 'USD',
      amount: 1250,
    });

    // Confirm without body.entry -> 422 NEEDS_AMOUNT
    const refused = await postJson(
      `/api/me/personal/planned/${created.id}/confirm`,
      sid,
      {},
    );
    expect(refused.status).toBe(422);
    const errBody = await json<{ error: { code: string; message: string } }>(refused);
    expect(errBody.error.code).toBe('NEEDS_AMOUNT');

    // No transaction written and item remains waiting
    const txCount = await env.DB.prepare(
      'SELECT COUNT(*) AS cnt FROM personal_transactions WHERE user_id = ?',
    )
      .bind(userId)
      .first<{ cnt: number }>();
    expect(txCount?.cnt).toBe(0);

    const itemBefore = await env.DB.prepare(
      'SELECT status FROM personal_planned_items WHERE id = ?',
    )
      .bind(created.id)
      .first<{ status: string }>();
    expect(itemBefore?.status).toBe('waiting');

    // Confirm same item with explicit VND entry -> 200
    const confirmed = await postJson(
      `/api/me/personal/planned/${created.id}/confirm`,
      sid,
      {
        entry: {
          type: 'expense',
          walletId: wallet.id,
          categoryId: food.id,
          amount: 310_000,
          date: '2026-11-29',
          time: '10:00',
        },
      },
    );
    expect(confirmed.status).toBe(200);

    const txAfter = await env.DB.prepare(
      'SELECT amount, wallet_id FROM personal_transactions WHERE user_id = ?',
    )
      .bind(userId)
      .first<{ amount: number; wallet_id: string }>();
    expect(txAfter).toEqual({ amount: 310_000, wallet_id: wallet.id });
  });

  it('refuses flagged items with NEEDS_REVIEW in confirm-batch while confirming clean items', async () => {
    const userId = 'u-inb-batch-flag';
    const { sid, wallet, food, secret } = await setupInboxUser(userId, 'InbBatchFlag');

    const clean = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'clean-1',
        amount: 55_000,
        currency: 'VND',
        merchant: 'Highlands Coffee',
        occurredAt: '2026-11-29T09:00',
      }),
    );
    const flagged = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'flagged-1',
        amount: 85_000,
        currency: 'VND',
        merchant: 'GrabFood',
        occurredAt: '2026-11-29T12:00',
      }),
    );

    await patchCaptureDraft(clean.id, { walletId: wallet.id, categoryId: food.id });
    await patchCaptureDraft(flagged.id, { walletId: wallet.id, categoryId: food.id });

    await env.DB.prepare(
      'INSERT INTO personal_capture_flags (item_id, match_kind, match_id, created_at) VALUES (?, ?, ?, ?)',
    )
      .bind(flagged.id, 'transaction', 'tx-existing', '2026-11-29T12:01:00.000Z')
      .run();

    const batchRes = await postJson('/api/me/personal/inbox/confirm-batch', sid, {
      ids: [clean.id, flagged.id],
    });
    expect(batchRes.status).toBe(200);
    const batch = await json<BatchConfirmResult>(batchRes);

    expect(batch.results).toEqual([
      { id: clean.id, ok: true },
      { id: flagged.id, ok: false, code: 'NEEDS_REVIEW' },
    ]);

    const flaggedRow = await env.DB.prepare(
      'SELECT status FROM personal_planned_items WHERE id = ?',
    )
      .bind(flagged.id)
      .first<{ status: string }>();
    expect(flaggedRow?.status).toBe('waiting');
  });
});
