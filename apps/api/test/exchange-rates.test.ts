import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { ExchangeRateResponse } from '@cc/core';
import { createApp } from '../src/app';
import type { FxFetchFn } from '../src/trips/exchangeRates';
import { guestHeaders, json, memberSid, PID, seedTrip, T, U } from './helpers';
import { archive, makeSport } from './fund-helpers';

async function sql(query: string, ...binds: unknown[]): Promise<void> {
  await env.DB.prepare(query).bind(...binds).run();
}

function makeApp(fxFetch: FxFetchFn) {
  const app = createApp({ fxFetch });
  return {
    app,
    call: (path: string, init: RequestInit = {}) => Promise.resolve(app.request(path, init, env)),
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('GET /api/trips/:id/exchange-rate', () => {
  let minh: Record<string, string>;

  beforeEach(async () => {
    await seedTrip();
    await sql('UPDATE trips SET multi_currency = 1 WHERE id = ?', T.tripId);
    minh = { Cookie: `sid=${await memberSid(U.minh, 'Minh')}` };
  });

  it('enforces guards: rejects viewer (403), sport/direct (403), multiCurrency=0 (403), archived (409), invalid currency (422), and allows member & guest (200)', async () => {
    const mockFetch = vi.fn<FxFetchFn>().mockResolvedValue(
      jsonResponse({
        result: 'success',
        rates: { VND: 25450, USD: 1, CNY: 7.1 },
      }),
    );
    const { call } = makeApp(mockFetch);

    // 1. Viewer, unauthenticated, dead link, and missing trip rejected
    const viewerHeaders = await guestHeaders(undefined, T.viewToken);
    expect((await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: viewerHeaders })).status).toBe(403);
    expect((await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`)).status).toBe(403);
    expect((await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: { 'X-Link-Token': 'dead-tok' } })).status).toBe(410);
    expect((await call('/api/trips/no-such-trip/exchange-rate?currency=CNY', { headers: minh })).status).toBe(404);

    // 2. Travel group with multiCurrency = 0 rejected (403)
    await sql('UPDATE trips SET multi_currency = 0 WHERE id = ?', T.tripId);
    expect((await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh })).status).toBe(403);

    // 3. Sport group rejected (403) even if multi_currency column were 1
    await sql('UPDATE trips SET multi_currency = 1 WHERE id = ?', T.tripId);
    await makeSport();
    expect((await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh })).status).toBe(403);

    // 4. Personal direct ledger rejected (403)
    const ledgerRes = await call('/api/me/ledger', { headers: minh });
    const ledger = await json<{ tripId: string }>(ledgerRes);
    expect((await call(`/api/trips/${ledger.tripId}/exchange-rate?currency=CNY`, { headers: minh })).status).toBe(403);

    // Restore active multi-currency travel group
    await sql("UPDATE trips SET preset = 'trip', multi_currency = 1 WHERE id = ?", T.tripId);

    // 5. Invalid currencies rejected (422)
    for (const query of ['', '?currency=', '?currency=VND', '?currency=XXX', '?currency=cny']) {
      const badRes = await call(`/api/trips/${T.tripId}/exchange-rate${query}`, { headers: minh });
      expect(badRes.status).toBe(422);
    }

    // 6. Active member allowed (200)
    const memberRes = await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh });
    expect(memberRes.status).toBe(200);

    // 7. Active guest (picked and unpicked) on group link allowed (200)
    const pickedGuest = await guestHeaders(PID.C);
    expect((await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: pickedGuest })).status).toBe(200);
    const unpickedGuest = await guestHeaders();
    expect((await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: unpickedGuest })).status).toBe(200);

    // 8. Archived group rejected with 409 TRIP_ARCHIVED (Ruling 3)
    await archive();
    const archivedMemberRes = await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh });
    expect(archivedMemberRes.status).toBe(409);
    expect((await json<{ error: { code: string } }>(archivedMemberRes)).error.code).toBe('TRIP_ARCHIVED');

    const archivedGuestRes = await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: pickedGuest });
    expect(archivedGuestRes.status).toBe(409);
    expect((await json<{ error: { code: string } }>(archivedGuestRes)).error.code).toBe('TRIP_ARCHIVED');

    // Viewer on archived trip still gets 403
    expect((await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: viewerHeaders })).status).toBe(403);
  });

  it('on cache miss fetches primary feed, filters and persists 1 row in exchange_rates_cache, and returns 6-decimal rate', async () => {
    const mockFetch = vi.fn<FxFetchFn>().mockResolvedValue(
      jsonResponse({
        result: 'success',
        rates: { VND: 25450, USD: 1, CNY: 7.1, JPY: 152.5, BTC: 0.00001, INVALID: -5 },
      }),
    );
    const { call } = makeApp(mockFetch);

    const res = await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh });
    expect(res.status).toBe(200);
    const body = await json<ExchangeRateResponse>(res);
    expect(body).toEqual({
      currency: 'CNY',
      rate: 3584.507042,
      fetchedAt: expect.any(String),
      source: 'online',
      stale: false,
    });
    expect(Number.isFinite(Date.parse(body.fetchedAt!))).toBe(true);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = mockFetch.mock.calls[0]!;
    expect(calledUrl).toBe('https://open.er-api.com/v6/latest/USD');
    expect(calledInit?.signal).toBeInstanceOf(AbortSignal);

    const rows = await env.DB.prepare('SELECT base_currency, rates_json, fetched_at FROM exchange_rates_cache').all<{
      base_currency: string;
      rates_json: string;
      fetched_at: string;
    }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]!.base_currency).toBe('USD');
    expect(rows.results[0]!.fetched_at).toBe(body.fetchedAt);
    const storedRates = JSON.parse(rows.results[0]!.rates_json) as Record<string, number>;
    expect(storedRates).toEqual({ VND: 25450, USD: 1, CNY: 7.1, JPY: 152.5 });
    expect(storedRates).not.toHaveProperty('BTC');
    expect(storedRates).not.toHaveProperty('INVALID');
  });

  it('on cache hit within 12h makes 0 external fetches and returns cached rate with stale: false', async () => {
    const freshIso = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    await sql(
      'INSERT INTO exchange_rates_cache (base_currency, rates_json, fetched_at) VALUES (?, ?, ?)',
      'USD',
      JSON.stringify({ VND: 25450, USD: 1, CNY: 7.1, JPY: 150 }),
      freshIso,
    );

    const mockFetch = vi.fn<FxFetchFn>();
    const { call } = makeApp(mockFetch);

    const cnyRes = await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh });
    expect(cnyRes.status).toBe(200);
    expect(await json<ExchangeRateResponse>(cnyRes)).toEqual({
      currency: 'CNY',
      rate: 3584.507042,
      fetchedAt: freshIso,
      source: 'online',
      stale: false,
    });

    const jpyRes = await call(`/api/trips/${T.tripId}/exchange-rate?currency=JPY`, { headers: minh });
    expect(jpyRes.status).toBe(200);
    expect(await json<ExchangeRateResponse>(jpyRes)).toEqual({
      currency: 'JPY',
      rate: 169.666667,
      fetchedAt: freshIso,
      source: 'online',
      stale: false,
    });

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('Review Focus #3: falls back to secondary jsdelivr feed when primary throws or returns 500, and updates cache via onConflictDoUpdate', async () => {
    const expiredIso = new Date(Date.now() - 13 * 60 * 60 * 1000).toISOString();
    await sql(
      'INSERT INTO exchange_rates_cache (base_currency, rates_json, fetched_at) VALUES (?, ?, ?)',
      'USD',
      JSON.stringify({ VND: 24000, USD: 1, CNY: 7.0 }),
      expiredIso,
    );

    // 1. Primary returns 500 -> secondary succeeds
    const mockFetch500 = vi
      .fn<FxFetchFn>()
      .mockResolvedValueOnce(new Response('Upstream error', { status: 500 }))
      .mockResolvedValueOnce(
        jsonResponse({
          date: '2026-12-01',
          usd: { vnd: 25450, cny: 7.1, extra_coin: 99 },
        }),
      );
    const app1 = makeApp(mockFetch500);
    const res1 = await app1.call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh });
    expect(res1.status).toBe(200);
    const body1 = await json<ExchangeRateResponse>(res1);
    expect(body1).toEqual({
      currency: 'CNY',
      rate: 3584.507042,
      fetchedAt: expect.any(String),
      source: 'online',
      stale: false,
    });
    expect(body1.fetchedAt).not.toBe(expiredIso);
    expect(mockFetch500).toHaveBeenCalledTimes(2);
    expect(mockFetch500.mock.calls[0]![0]).toBe('https://open.er-api.com/v6/latest/USD');
    expect(mockFetch500.mock.calls[1]![0]).toBe(
      'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
    );

    // Only 1 row exists in exchange_rates_cache (updated in place)
    const rows = await env.DB.prepare('SELECT base_currency, rates_json, fetched_at FROM exchange_rates_cache').all<{
      base_currency: string;
      rates_json: string;
      fetched_at: string;
    }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]!.fetched_at).toBe(body1.fetchedAt);
    expect(JSON.parse(rows.results[0]!.rates_json)).toEqual({ VND: 25450, USD: 1, CNY: 7.1 });

    // 2. Primary throws (network/timeout error) -> secondary succeeds
    await sql('UPDATE exchange_rates_cache SET fetched_at = ? WHERE base_currency = ?', expiredIso, 'USD');
    const mockFetchThrow = vi
      .fn<FxFetchFn>()
      .mockRejectedValueOnce(new Error('Network timeout'))
      .mockResolvedValueOnce(
        jsonResponse({
          date: '2026-12-01',
          usd: { vnd: 25500, krw: 1380 },
        }),
      );
    const app2 = makeApp(mockFetchThrow);
    const res2 = await app2.call(`/api/trips/${T.tripId}/exchange-rate?currency=KRW`, { headers: minh });
    expect(res2.status).toBe(200);
    const body2 = await json<ExchangeRateResponse>(res2);
    expect(body2).toEqual({
      currency: 'KRW',
      rate: 18.478261,
      fetchedAt: expect.any(String),
      source: 'online',
      stale: false,
    });
    expect(mockFetchThrow).toHaveBeenCalledTimes(2);

    // 3. Primary returns invalid payload (missing VND) -> falls back to secondary
    await sql('UPDATE exchange_rates_cache SET fetched_at = ? WHERE base_currency = ?', expiredIso, 'USD');
    const mockFetchInvalidPrimary = vi
      .fn<FxFetchFn>()
      .mockResolvedValueOnce(jsonResponse({ result: 'success', rates: { CNY: 7.1 } }))
      .mockResolvedValueOnce(
        jsonResponse({
          date: '2026-12-01',
          usd: { vnd: 25600, usdt: 1.001, usd: 1 },
        }),
      );
    const app3 = makeApp(mockFetchInvalidPrimary);
    const res3 = await app3.call(`/api/trips/${T.tripId}/exchange-rate?currency=USDT`, { headers: minh });
    expect(res3.status).toBe(200);
    expect(await json<ExchangeRateResponse>(res3)).toEqual({
      currency: 'USDT',
      rate: 25574.425574,
      fetchedAt: expect.any(String),
      source: 'online',
      stale: false,
    });
    expect(mockFetchInvalidPrimary).toHaveBeenCalledTimes(2);
  });

  it('Review Focus #3: returns expired cache row with stale: true when both feeds fail', async () => {
    const expiredIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    await sql(
      'INSERT INTO exchange_rates_cache (base_currency, rates_json, fetched_at) VALUES (?, ?, ?)',
      'USD',
      JSON.stringify({ VND: 25450, USD: 1, CNY: 7.1 }),
      expiredIso,
    );

    const mockFetch = vi
      .fn<FxFetchFn>()
      .mockRejectedValueOnce(new Error('Primary down'))
      .mockResolvedValueOnce(new Response('Secondary down', { status: 503 }));
    const { call } = makeApp(mockFetch);

    const res = await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh });
    expect(res.status).toBe(200);
    expect(await json<ExchangeRateResponse>(res)).toEqual({
      currency: 'CNY',
      rate: 3584.507042,
      fetchedAt: expiredIso,
      source: 'online',
      stale: true,
    });

    // If requested currency & alias are missing from the expired cache row -> unavailable with stale: true
    const missingRes = await call(`/api/trips/${T.tripId}/exchange-rate?currency=JPY`, { headers: minh });
    expect(missingRes.status).toBe(200);
    expect(await json<ExchangeRateResponse>(missingRes)).toEqual({
      currency: 'JPY',
      rate: null,
      fetchedAt: expiredIso,
      source: 'unavailable',
      stale: true,
    });
  });

  it('Review Focus #3: returns unavailable (200) when both feeds fail on empty cache', async () => {
    const mockFetch = vi
      .fn<FxFetchFn>()
      .mockRejectedValueOnce(new Error('Primary down'))
      .mockRejectedValueOnce(new Error('Secondary down'));
    const { call } = makeApp(mockFetch);

    const res = await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh });
    expect(res.status).toBe(200);
    expect(await json<ExchangeRateResponse>(res)).toEqual({
      currency: 'CNY',
      rate: null,
      fetchedAt: null,
      source: 'unavailable',
      stale: false,
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('Review Focus #3: returns unavailable (200) when feed or fresh cache succeeds without requested currency or alias', async () => {
    const mockFetch = vi.fn<FxFetchFn>().mockResolvedValue(
      jsonResponse({
        result: 'success',
        rates: { VND: 25450, USD: 1 },
      }),
    );
    const { call } = makeApp(mockFetch);

    // Feed succeeds (VND & USD present) but lacks CNY
    const res1 = await call(`/api/trips/${T.tripId}/exchange-rate?currency=CNY`, { headers: minh });
    expect(res1.status).toBe(200);
    const body1 = await json<ExchangeRateResponse>(res1);
    expect(body1).toEqual({
      currency: 'CNY',
      rate: null,
      fetchedAt: expect.any(String),
      source: 'unavailable',
      stale: false,
    });

    // Subsequent fresh cache hit for EURC (with neither EURC nor EUR in cache) makes 0 fetches and returns unavailable
    const res2 = await call(`/api/trips/${T.tripId}/exchange-rate?currency=EURC`, { headers: minh });
    expect(res2.status).toBe(200);
    expect(await json<ExchangeRateResponse>(res2)).toEqual({
      currency: 'EURC',
      rate: null,
      fetchedAt: body1.fetchedAt,
      source: 'unavailable',
      stale: false,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('Review Focus #3: maps stablecoins USDT/USDC/DAI to USD and EURC to EUR when absent from fiat feed (and normalizes omitted USD=1)', async () => {
    const mockFetch = vi.fn<FxFetchFn>().mockResolvedValue(
      jsonResponse({
        result: 'success',
        // Omit USD explicitly too to verify USD = 1 normalization
        rates: { VND: 25450, EUR: 0.92 },
      }),
    );
    const { call } = makeApp(mockFetch);

    for (const code of ['USD', 'USDT', 'USDC', 'DAI'] as const) {
      const res = await call(`/api/trips/${T.tripId}/exchange-rate?currency=${code}`, { headers: minh });
      expect(res.status).toBe(200);
      expect(await json<ExchangeRateResponse>(res)).toEqual({
        currency: code,
        rate: 25450,
        fetchedAt: expect.any(String),
        source: 'online',
        stale: false,
      });
    }

    const eurcRes = await call(`/api/trips/${T.tripId}/exchange-rate?currency=EURC`, { headers: minh });
    expect(eurcRes.status).toBe(200);
    expect(await json<ExchangeRateResponse>(eurcRes)).toEqual({
      currency: 'EURC',
      rate: 27663.043478,
      fetchedAt: expect.any(String),
      source: 'online',
      stale: false,
    });

    // Only 1 upstream fetch happened across all 5 requests
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
