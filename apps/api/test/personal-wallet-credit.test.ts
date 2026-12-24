import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { CaptureItemResult } from '@cc/api-domain';
import type { CaptureKeyCreated } from '@cc/core-capture';
import type { CategoriesResponse, EntryView, WalletDetailResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

interface CreditCheckView {
  show: boolean;
  reported: number | null;
  computed: number | null;
  reportedAt: string | null;
}

type WalletWithBank = WalletDetailResponse['wallet'] & { linkedBankCode?: string | null };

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

async function setupUser(userId: string, name: string, startAmount = 0) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

  const walletRes = await addWallet(sid, {
    name: 'VCB Credit',
    currency: 'VND',
    startAmount,
    startDate: '2026-01-01',
    linkedBankCode: 'VCB',
  });
  const wallet = (await json<{ wallet: WalletWithBank }>(walletRes)).wallet;

  const cats = (
    await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
  ).categories;
  const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'Shortcut' }),
  );

  return { sid, wallet, food, secret: keyCreated.secret };
}

afterEach(async () => {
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
});

describe('wallet credit check and linkedBankCode', () => {
  it('stores and returns linkedBankCode on wallet create and edit', async () => {
    const { sid, wallet } = await setupUser('u-wc-bank', 'BankUser');
    expect(wallet.linkedBankCode).toBe('VCB');

    const stored = await env.DB.prepare(
      'SELECT linked_bank_code FROM personal_wallet_options WHERE wallet_id = ?',
    )
      .bind(wallet.id)
      .first<{ linked_bank_code: string | null }>();
    expect(stored?.linked_bank_code).toBe('VCB');

    const patchRes = await call(`/api/me/personal/wallets/${wallet.id}`, {
      method: 'PATCH',
      headers: {
        Cookie: `sid=${sid}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ linkedBankCode: 'ACB' }),
    });
    expect(patchRes.status).toBe(200);
    const patched = await json<{ wallet: WalletWithBank }>(patchRes);
    expect(patched.wallet.linkedBankCode).toBe('ACB');

    const clearRes = await call(`/api/me/personal/wallets/${wallet.id}`, {
      method: 'PATCH',
      headers: {
        Cookie: `sid=${sid}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ linkedBankCode: null }),
    });
    expect(clearRes.status).toBe(200);
    const cleared = await json<{ wallet: WalletWithBank }>(clearRes);
    expect(cleared.wallet.linkedBankCode).toBeNull();
  });

  it('hides credit check while an item waits, shows after confirm with 250000 gap, and hides at 800 gap', async () => {
    const { sid, wallet, food, secret } = await setupUser('u-wc-check', 'CreditUser', 0);

    // Set credit limit = 10_000_000
    const putRes = await call(`/api/me/personal/wallets/${wallet.id}/credit`, {
      method: 'PUT',
      headers: {
        Cookie: `sid=${sid}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ creditLimit: 10_000_000 }),
    });
    expect(putRes.status).toBe(200);

    // Capture a VCB debit of 100_000 with reported available credit 9_650_000
    // After confirming -100_000, computed = 10_000_000 + (-100_000) = 9_900_000 -> gap = 250_000
    const capRes = await postCapture(secret, {
      source: 'sms:VCB',
      rawText: 'TK 0011****1234 -100,000VND luc 19:40 29/11/2026. SD kha dung 9,650,000VND. GRAB',
      externalRef: 'vcb-credit-1',
    });
    expect(capRes.status).toBe(200);
    const { id: itemId } = await json<CaptureItemResult>(capRes);

    // While item waits, credit check must be hidden
    const whileWaiting = await json<CreditCheckView>(
      await call(`/api/me/personal/wallets/${wallet.id}/credit-check`, as(sid)),
    );
    expect(whileWaiting.show).toBe(false);

    // Confirm the item
    const confirmRes = await postJson(`/api/me/personal/planned/${itemId}/confirm`, sid, {
      entry: {
        type: 'expense',
        amount: 100_000,
        walletId: wallet.id,
        categoryId: food.id,
        date: '2026-11-29',
        time: '19:40',
        note: 'GRAB',
        tags: [],
        excludeFromReports: false,
      },
    });
    expect(confirmRes.status).toBe(200);

    // Now no items wait and gap is 250_000 (> 1000) -> shown
    const afterConfirm = await json<CreditCheckView>(
      await call(`/api/me/personal/wallets/${wallet.id}/credit-check`, as(sid)),
    );
    expect(afterConfirm.show).toBe(true);
    expect(afterConfirm.reported).toBe(9_650_000);
    expect(afterConfirm.computed).toBe(9_900_000);
    expect(afterConfirm.reportedAt).toBeTruthy();

    // Update reported value to within 800 VND of computed (9_900_000 - 800 = 9_899_200) -> hidden
    await env.DB.prepare(
      'UPDATE personal_wallet_credit SET reported_value = ? WHERE wallet_id = ?',
    )
      .bind(9_899_200, wallet.id)
      .run();

    const smallGap = await json<CreditCheckView>(
      await call(`/api/me/personal/wallets/${wallet.id}/credit-check`, as(sid)),
    );
    expect(smallGap.show).toBe(false);
  });

  it('fix writes one source adjustment entry with exclude_from_reports 1, and dismiss clears reported_value', async () => {
    const { sid, wallet } = await setupUser('u-wc-fix', 'FixUser', 0);

    await call(`/api/me/personal/wallets/${wallet.id}/credit`, {
      method: 'PUT',
      headers: {
        Cookie: `sid=${sid}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ creditLimit: 10_000_000 }),
    });

    await env.DB.prepare(
      'UPDATE personal_wallet_credit SET reported_value = ?, reported_at = ? WHERE wallet_id = ?',
    )
      .bind(9_750_000, '2026-11-29T12:00:00.000Z', wallet.id)
      .run();

    const fixRes = await postJson(`/api/me/personal/wallets/${wallet.id}/credit-check/fix`, sid, {});
    expect(fixRes.status).toBe(200);
    const { entryId } = await json<{ entryId: string }>(fixRes);
    expect(entryId).toBeTruthy();

    const tx = await env.DB.prepare(
      'SELECT type, amount, source, exclude_from_reports FROM personal_transactions WHERE id = ?',
    )
      .bind(entryId)
      .first<{ type: string; amount: number; source: string; exclude_from_reports: number }>();
    expect(tx).toEqual({
      type: 'expense',
      amount: 250_000,
      source: 'adjustment',
      exclude_from_reports: 1,
    });

    const afterFix = await json<CreditCheckView>(
      await call(`/api/me/personal/wallets/${wallet.id}/credit-check`, as(sid)),
    );
    expect(afterFix.show).toBe(false);

    // Dismiss clears reported_value
    await env.DB.prepare(
      'UPDATE personal_wallet_credit SET reported_value = ?, reported_at = ? WHERE wallet_id = ?',
    )
      .bind(9_500_000, '2026-11-29T13:00:00.000Z', wallet.id)
      .run();

    const dismissRes = await postJson(
      `/api/me/personal/wallets/${wallet.id}/credit-check/dismiss`,
      sid,
      {},
    );
    expect(dismissRes.status).toBe(200);

    const row = await env.DB.prepare(
      'SELECT reported_value, reported_at FROM personal_wallet_credit WHERE wallet_id = ?',
    )
      .bind(wallet.id)
      .first<{ reported_value: number | null; reported_at: string | null }>();
    expect(row?.reported_value).toBeNull();
    expect(row?.reported_at).toBeNull();
  });

  it('returns 404 for a second account', async () => {
    const { wallet } = await setupUser('u-wc-owner', 'OwnerUser');
    const sid2 = await memberSid('u-wc-other', 'OtherUser');
    await switchOn('u-wc-other', 1);

    const putRes = await call(`/api/me/personal/wallets/${wallet.id}/credit`, {
      method: 'PUT',
      headers: {
        Cookie: `sid=${sid2}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ creditLimit: 5_000_000 }),
    });
    expect(putRes.status).toBe(404);

    const getRes = await call(`/api/me/personal/wallets/${wallet.id}/credit-check`, as(sid2));
    expect(getRes.status).toBe(404);

    const fixRes = await postJson(
      `/api/me/personal/wallets/${wallet.id}/credit-check/fix`,
      sid2,
      {},
    );
    expect(fixRes.status).toBe(404);

    const dismissRes = await postJson(
      `/api/me/personal/wallets/${wallet.id}/credit-check/dismiss`,
      sid2,
      {},
    );
    expect(dismissRes.status).toBe(404);
  });
});
