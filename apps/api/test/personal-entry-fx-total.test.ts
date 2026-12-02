import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import {
  deriveFxRate,
  deriveRateFromVndTotal,
  type CategoriesResponse,
  type EntriesResponse,
  type WalletDetailResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('POST /api/me/personal/transactions — KHR bank-total mode', () => {
  it('accepts KHR total-mode entry with both sig8 and 6-decimal-rounded rates (201)', async () => {
    const userId = 'u-fx-total-khr';
    const sid = await memberSid(userId, userId);
    await switchOn(userId);
    await seedLegacyStarters(userId);

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví VND', startAmount: 5_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;

    const sig8Rate = deriveFxRate(950_123, 150_000, 'KHR', 'VND')!;
    const res1 = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 950_123,
      categoryId: food.id,
      date: '2026-11-16',
      fx: {
        currency: 'KHR',
        amount: 150_000,
        rate: sig8Rate,
        rateMode: 'total',
        rateSource: 'manual',
      },
    });
    expect(res1.status).toBe(201);
    const created1 = (await json<EntriesResponse>(res1)).entries[0]!;
    expect(created1.fx?.rate).toBe(sig8Rate);

    const rounded6Rate = deriveRateFromVndTotal(950_123, 150_000, 'KHR')!;
    const res2 = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 950_123,
      categoryId: food.id,
      date: '2026-11-16',
      fx: {
        currency: 'KHR',
        amount: 150_000,
        rate: rounded6Rate,
        rateMode: 'total',
        rateSource: 'manual',
      },
    });
    expect(res2.status).toBe(201);
  });
});
