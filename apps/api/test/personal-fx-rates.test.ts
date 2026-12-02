import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  CategoriesResponse,
  EntriesResponse,
  FxLastRatesResponse,
  PairRateResponse,
  WalletDetailResponse,
} from '@cc/core';
import { createApp } from '../src/app';
import type { FxFetchFn } from '../src/fx/onlineRates';
import { json, memberSid } from './helpers';
import { addWallet, seedLegacyStarters, switchOn } from './personal-helpers';

function makeApp(fxFetch?: FxFetchFn) {
  const app = createApp(fxFetch ? { fxFetch } : undefined);
  const call = (path: string, init: RequestInit = {}) =>
    Promise.resolve(app.request(path, init, env));
  const postJson = (
    path: string,
    sid: string,
    body: unknown,
    method: 'POST' | 'PATCH' = 'POST',
  ) =>
    call(path, {
      method,
      headers: {
        Cookie: `sid=${sid}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  return { call, postJson };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function setupUser(userId: string) {
  const sid = await memberSid(userId, userId);
  await switchOn(userId);
  await seedLegacyStarters(userId);
  const { call, postJson } = makeApp();
  const cats = (
    await json<CategoriesResponse>(
      await call('/api/me/personal/categories', { headers: { Cookie: `sid=${sid}` } }),
    )
  ).categories;
  const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;
  return { sid, food, postJson };
}

afterEach(async () => {
  await env.DB.prepare('DELETE FROM exchange_rates_cache').run();
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
});

describe('GET /api/me/personal/fx/last-rates', () => {
  it('returns latest rate by entry created_at, unaffected by PATCH on older entry (Review Focus 5)', async () => {
    const { sid, food, postJson } = await setupUser('u-fx-rates-1');
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví VND', startAmount: 5_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;

    // Older CNY entry: 10000 CNY @ 3500 = 350000 VND
    const olderRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 350_000,
      categoryId: food.id,
      date: '2026-11-10',
      fx: {
        currency: 'CNY',
        amount: 10_000,
        rate: 3500,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    expect(olderRes.status).toBe(201);
    const older = (await json<EntriesResponse>(olderRes)).entries[0]!;

    // Ensure deterministic ordering: older has earlier created_at
    const olderAt = '2026-11-10T08:00:00.000Z';
    await env.DB.prepare('UPDATE personal_transactions SET created_at = ? WHERE id = ?')
      .bind(olderAt, older.id)
      .run();
    await env.DB.prepare('UPDATE personal_transaction_fx SET created_at = ? WHERE transaction_id = ?')
      .bind(olderAt, older.id)
      .run();

    // Newer CNY entry: 10000 CNY @ 3600 = 360000 VND
    const newerRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 360_000,
      categoryId: food.id,
      date: '2026-11-12',
      fx: {
        currency: 'CNY',
        amount: 10_000,
        rate: 3600,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    expect(newerRes.status).toBe(201);
    const newer = (await json<EntriesResponse>(newerRes)).entries[0]!;

    const { call } = makeApp();
    const res1 = await call('/api/me/personal/fx/last-rates?to=VND', {
      headers: { Cookie: `sid=${sid}` },
    });
    expect(res1.status).toBe(200);
    expect(await json<FxLastRatesResponse>(res1)).toEqual({
      to: 'VND',
      used: ['CNY'],
      rates: {
        CNY: { rate: 3600, at: newer.createdAt },
      },
    });

    // PATCH older entry to rate 3400 — created_at stays olderAt, so newer (3600) still wins
    const patchRes = await postJson(
      `/api/me/personal/transactions/${encodeURIComponent(older.id)}`,
      sid,
      {
        type: 'expense',
        walletId: wallet.id,
        amount: 340_000,
        categoryId: food.id,
        date: '2026-11-10',
        fx: {
          currency: 'CNY',
          amount: 10_000,
          rate: 3400,
          rateMode: 'rate',
          rateSource: 'manual',
        },
      },
      'PATCH',
    );
    expect(patchRes.status).toBe(200);

    const res2 = await call('/api/me/personal/fx/last-rates?to=VND', {
      headers: { Cookie: `sid=${sid}` },
    });
    expect(res2.status).toBe(200);
    expect(await json<FxLastRatesResponse>(res2)).toEqual({
      to: 'VND',
      used: ['CNY'],
      rates: {
        CNY: { rate: 3600, at: newer.createdAt },
      },
    });
  });

  it('scopes rates to wallet currency (USD-wallet rates do not leak into to=VND) and orders used across all wallets most-recent-first', async () => {
    const { sid, food, postJson } = await setupUser('u-fx-rates-2');
    const vndWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví VND', currency: 'VND', startAmount: 5_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;
    const usdWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'USD Wallet', currency: 'USD', startAmount: 0, startDate: '2026-11-01' }),
      )
    ).wallet;

    // 1. Oldest: JPY on USD wallet
    const e1 = (
      await json<EntriesResponse>(
        await postJson('/api/me/personal/transactions', sid, {
          type: 'expense',
          walletId: usdWallet.id,
          amount: 1000, // $10.00
          categoryId: food.id,
          date: '2026-11-10',
          fx: { currency: 'JPY', amount: 1500, rate: 0.00666667, rateMode: 'rate', rateSource: 'manual' },
        }),
      )
    ).entries[0]!;

    // 2. Middle: CNY on VND wallet
    const e2 = (
      await json<EntriesResponse>(
        await postJson('/api/me/personal/transactions', sid, {
          type: 'expense',
          walletId: vndWallet.id,
          amount: 360_000,
          categoryId: food.id,
          date: '2026-11-11',
          fx: { currency: 'CNY', amount: 10_000, rate: 3600, rateMode: 'rate', rateSource: 'manual' },
        }),
      )
    ).entries[0]!;

    // 3. Newest: EUR on USD wallet
    const e3 = (
      await json<EntriesResponse>(
        await postJson('/api/me/personal/transactions', sid, {
          type: 'expense',
          walletId: usdWallet.id,
          amount: 1080, // $10.80
          categoryId: food.id,
          date: '2026-11-12',
          fx: { currency: 'EUR', amount: 1000, rate: 1.08, rateMode: 'rate', rateSource: 'manual' },
        }),
      )
    ).entries[0]!;

    const times: [string, string][] = [
      [e1.id, '2026-11-10T01:00:00.000Z'],
      [e2.id, '2026-11-11T01:00:00.000Z'],
      [e3.id, '2026-11-12T01:00:00.000Z'],
    ];
    for (const [id, ts] of times) {
      await env.DB.prepare('UPDATE personal_transaction_fx SET created_at = ? WHERE transaction_id = ?')
        .bind(ts, id)
        .run();
    }

    const { call } = makeApp();
    const vndRes = await call('/api/me/personal/fx/last-rates?to=VND', {
      headers: { Cookie: `sid=${sid}` },
    });
    expect(vndRes.status).toBe(200);
    expect(await json<FxLastRatesResponse>(vndRes)).toEqual({
      to: 'VND',
      used: ['EUR', 'CNY', 'JPY'],
      rates: {
        CNY: { rate: 3600, at: '2026-11-11T01:00:00.000Z' },
      },
    });

    const usdRes = await call('/api/me/personal/fx/last-rates?to=USD', {
      headers: { Cookie: `sid=${sid}` },
    });
    expect(usdRes.status).toBe(200);
    expect(await json<FxLastRatesResponse>(usdRes)).toEqual({
      to: 'USD',
      used: ['EUR', 'CNY', 'JPY'],
      rates: {
        EUR: { rate: 1.08, at: '2026-11-12T01:00:00.000Z' },
        JPY: { rate: 0.00666667, at: '2026-11-10T01:00:00.000Z' },
      },
    });
  });

  it('rejects signed-out (401) and invalid to currency (422)', async () => {
    const { call } = makeApp();
    expect((await call('/api/me/personal/fx/last-rates?to=VND')).status).toBe(401);

    const { sid } = await setupUser('u-fx-rates-3');
    for (const query of ['', '?to=', '?to=XXX', '?to=vnd']) {
      const res = await call(`/api/me/personal/fx/last-rates${query}`, {
        headers: { Cookie: `sid=${sid}` },
      });
      expect(res.status).toBe(422);
    }
  });
});

describe('GET /api/me/personal/exchange-rate', () => {
  it('computes cross-rate with roundSig8 from mocked feed and reuses cache', async () => {
    const { sid } = await setupUser('u-fx-pair-1');
    const mockFetch = vi.fn<FxFetchFn>().mockResolvedValue(
      jsonResponse({
        result: 'success',
        rates: { USD: 1, CNY: 7.2239, VND: 25400, EUR: 0.92 },
      }),
    );
    const { call } = makeApp(mockFetch);

    const res = await call('/api/me/personal/exchange-rate?from=CNY&to=USD', {
      headers: { Cookie: `sid=${sid}` },
    });
    expect(res.status).toBe(200);
    const body = await json<PairRateResponse>(res);
    expect(body).toEqual({
      from: 'CNY',
      to: 'USD',
      rate: 0.13842938,
      fetchedAt: expect.any(String),
      source: 'online',
      stale: false,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Cache hit for stablecoin alias pair EURC -> USD makes 0 additional fetches
    const aliasRes = await call('/api/me/personal/exchange-rate?from=EURC&to=USD', {
      headers: { Cookie: `sid=${sid}` },
    });
    expect(aliasRes.status).toBe(200);
    expect(await json<PairRateResponse>(aliasRes)).toEqual({
      from: 'EURC',
      to: 'USD',
      rate: 1.0869565,
      fetchedAt: body.fetchedAt,
      source: 'online',
      stale: false,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('returns unavailable when feed is down and cache is empty', async () => {
    const { sid } = await setupUser('u-fx-pair-2');
    const mockFetch = vi
      .fn<FxFetchFn>()
      .mockRejectedValueOnce(new Error('Primary down'))
      .mockRejectedValueOnce(new Error('Secondary down'));
    const { call } = makeApp(mockFetch);

    const res = await call('/api/me/personal/exchange-rate?from=CNY&to=USD', {
      headers: { Cookie: `sid=${sid}` },
    });
    expect(res.status).toBe(200);
    expect(await json<PairRateResponse>(res)).toEqual({
      from: 'CNY',
      to: 'USD',
      rate: null,
      fetchedAt: null,
      source: 'unavailable',
      stale: false,
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('rejects from === to (422), invalid currency (422), and signed-out (401)', async () => {
    const { call } = makeApp();
    expect((await call('/api/me/personal/exchange-rate?from=CNY&to=USD')).status).toBe(401);

    const { sid } = await setupUser('u-fx-pair-3');
    for (const query of [
      '',
      '?from=CNY&to=CNY',
      '?from=VND&to=VND',
      '?from=XXX&to=USD',
      '?from=USD&to=XXX',
      '?from=cny&to=USD',
      '?from=CNY',
      '?to=USD',
    ]) {
      const res = await call(`/api/me/personal/exchange-rate${query}`, {
        headers: { Cookie: `sid=${sid}` },
      });
      expect(res.status).toBe(422);
    }
  });
});
