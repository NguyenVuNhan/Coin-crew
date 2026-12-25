import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AllocPlansResponse,
  WalletRateResponse,
} from '@cc/core-allocation';
import type { CategoriesResponse, WalletDetailResponse, WalletDetailView } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function setVnDate(ymd: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${ymd}T08:00:00.000Z`));
}

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  return { sid };
}

async function createAsset(
  sid: string,
  input: { name: string; unit: string; groupName: string; decimals?: number },
) {
  const res = await postJson('/api/me/personal/assets', sid, {
    name: input.name,
    unit: input.unit,
    groupName: input.groupName,
    decimals: input.decimals ?? 2,
  });
  expect(res.status).toBe(201);
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_wallet_rates').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_services').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_lines').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plans').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_asset_counts').run();
  await env.DB.prepare('DELETE FROM personal_assets').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('personal allocation settings & wallet rate routes', () => {
  it('has no kinds routes any more: kinds are Đầu tư sub-categories (spec §11b, A20)', async () => {
    const { sid } = await setupUser('u-alloc-nokinds', 'NoKinds');
    expect((await call('/api/me/personal/allocation/kinds', as(sid))).status).toBe(404);
    expect(
      (await postJson('/api/me/personal/allocation/kinds', sid, { name: 'Tiết kiệm' })).status,
    ).toBe(404);
  });

  it('sets a rate on an unrated USDT wallet so it appears in GET /me/personal/wallets with vndValue, and rejects 409 if already rated', async () => {
    setVnDate('2026-11-29');
    const { sid } = await setupUser('u-alloc-rate', 'RateUser');

    // Create a USDT wallet with startAmount 0 (no rate) and add 1250.00 USDT via income
    const usdtWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Binance USDT',
          currency: 'USDT',
          kind: 'investment',
          startAmount: 0,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const incomeCat = cats.find((c) => c.type === 'income')!;

    const incomeRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'income',
      walletId: usdtWallet.id,
      amount: 125_000, // 1250.00 USDT
      categoryId: incomeCat.id,
      date: '2026-11-20',
    });
    expect(incomeRes.status).toBe(201);

    // Before rate: vndValue is null
    const beforeWallets = (
      await json<{ wallets: WalletDetailView[] }>(await call('/api/me/personal/wallets', as(sid)))
    ).wallets;
    const beforeUsdt = beforeWallets.find((w) => w.id === usdtWallet.id)!;
    expect(beforeUsdt.balance).toBe(125_000);
    expect(beforeUsdt.vndValue).toBeNull();

    // Set rate: 1250 USDT = 32_500_000 VND
    const rateRes = await postJson(
      `/api/me/personal/wallets/${usdtWallet.id}/rate`,
      sid,
      { vndAmount: 32_500_000 },
      'PUT',
    );
    expect(rateRes.status).toBe(200);
    const rateBody = await json<WalletRateResponse>(rateRes);
    expect(rateBody.rate).toEqual({
      walletId: usdtWallet.id,
      forAmount: 125_000,
      vndAmount: 32_500_000,
      setOn: '2026-11-29',
    });

    // After rate: GET /me/personal/wallets returns vndValue = 32_500_000
    const afterWallets = (
      await json<{ wallets: WalletDetailView[] }>(await call('/api/me/personal/wallets', as(sid)))
    ).wallets;
    const afterUsdt = afterWallets.find((w) => w.id === usdtWallet.id)!;
    expect(afterUsdt.vndValue).toBe(32_500_000);

    // Setting rate again on already-rated wallet -> 409
    const secondRateRes = await postJson(
      `/api/me/personal/wallets/${usdtWallet.id}/rate`,
      sid,
      { vndAmount: 33_000_000 },
      'PUT',
    );
    expect(secondRateRes.status).toBe(409);

    // Wallet already rated via startCostVnd -> 409
    const alreadyRatedWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'USD có tỷ giá',
          currency: 'USD',
          startAmount: 10_000,
          startDate: '2026-01-01',
          startCostVnd: 2_500_000,
        }),
      )
    ).wallet;
    const ratedViaStartRes = await postJson(
      `/api/me/personal/wallets/${alreadyRatedWallet.id}/rate`,
      sid,
      { vndAmount: 2_600_000 },
      'PUT',
    );
    expect(ratedViaStartRes.status).toBe(409);
  });

  it('returns 403/404 on every new route when the personal switch is off (rule 5)', async () => {
    const sid = await memberSid('u-alloc-off', 'OffUser');
    await switchOn('u-alloc-off', 0);

    const responses = await Promise.all([
      postJson('/api/me/personal/wallets/any-wallet/rate', sid, { vndAmount: 1_000_000 }, 'PUT'),
    ]);

    for (const res of responses) {
      expect([403, 404]).toContain(res.status);
    }
  });

  it('returns 404 when a second account sets the rate of another account (rule 6)', async () => {
    const { sid: sidA } = await setupUser('u-alloc-owner-a', 'OwnerA');
    const { sid: sidB } = await setupUser('u-alloc-other-b', 'OtherB');

    const walletA = (
      await json<WalletDetailResponse>(
        await addWallet(sidA, {
          name: 'Ví USDT A',
          currency: 'USDT',
          startAmount: 0,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    // B cannot set a rate on A's wallet
    expect(
      (
        await postJson(
          `/api/me/personal/wallets/${walletA.id}/rate`,
          sidB,
          { vndAmount: 10_000_000 },
          'PUT',
        )
      ).status,
    ).toBe(404);
  });
});
