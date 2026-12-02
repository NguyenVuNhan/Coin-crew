import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import type { ExchangeRateResponse, ForeignCurrencyCode } from '@cc/core';
import { CURRENCY_CODES, isForeignCurrencyCode } from '@cc/core';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import { exchangeRatesCache } from '@cc/api-db/schema';
import { assertWritable, resolveActor } from '@cc/api-auth/actor';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';

export type FxFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const BASE_CURRENCY = 'USD';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 5_000;
const PRIMARY_FEED_URL = 'https://open.er-api.com/v6/latest/USD';
const SECONDARY_FEED_URL =
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json';

const SUPPORTED_CODES = new Set<string>(CURRENCY_CODES);

const STABLECOIN_ALIASES: Partial<Record<ForeignCurrencyCode, 'USD' | 'EUR'>> = {
  USDT: 'USD',
  USDC: 'USD',
  DAI: 'USD',
  EURC: 'EUR',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function timeoutSignal(): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    : undefined;
}

function normalizeRatesMap(raw: Record<string, unknown>, uppercaseKeys: boolean): Record<string, number> | null {
  const filtered: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw)) {
    const code = uppercaseKeys ? key.toUpperCase() : key;
    if (SUPPORTED_CODES.has(code) && typeof value === 'number' && Number.isFinite(value) && value > 0) {
      filtered[code] = value;
    }
  }
  if (typeof filtered.VND !== 'number' || !Number.isFinite(filtered.VND) || filtered.VND <= 0) {
    return null;
  }
  if (filtered.USD === undefined) {
    filtered.USD = 1;
  }
  return filtered;
}

async function fetchFeed(
  fetchFn: FxFetchFn,
  url: string,
  extractMap: (json: unknown) => Record<string, unknown> | null,
  uppercaseKeys: boolean,
): Promise<Record<string, number> | null> {
  try {
    const signal = timeoutSignal();
    const res = await fetchFn(url, signal ? { signal } : undefined);
    if (!res.ok) return null;
    const json: unknown = await res.json();
    const raw = extractMap(json);
    if (!raw) return null;
    return normalizeRatesMap(raw, uppercaseKeys);
  } catch {
    return null;
  }
}

async function fetchLatestRates(fetchFn: FxFetchFn): Promise<Record<string, number> | null> {
  const primary = await fetchFeed(
    fetchFn,
    PRIMARY_FEED_URL,
    (json) => (isRecord(json) && isRecord(json.rates) ? json.rates : null),
    false,
  );
  if (primary) return primary;

  return fetchFeed(
    fetchFn,
    SECONDARY_FEED_URL,
    (json) => (isRecord(json) && isRecord(json.usd) ? json.usd : null),
    true,
  );
}

function parseCachedRates(ratesJson: string): Record<string, number> | null {
  try {
    const parsed: unknown = JSON.parse(ratesJson);
    if (!isRecord(parsed)) return null;
    const rates: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        rates[key] = value;
      }
    }
    return rates;
  } catch {
    return null;
  }
}

function computeRate(rates: Record<string, number>, currency: ForeignCurrencyCode): number | null {
  const vndPerUsd = rates.VND;
  if (typeof vndPerUsd !== 'number' || !Number.isFinite(vndPerUsd) || vndPerUsd <= 0) {
    return null;
  }
  const direct = rates[currency];
  const alias = STABLECOIN_ALIASES[currency];
  const curPerUsd =
    typeof direct === 'number' && Number.isFinite(direct) && direct > 0
      ? direct
      : alias
        ? rates[alias]
        : undefined;
  if (typeof curPerUsd !== 'number' || !Number.isFinite(curPerUsd) || curPerUsd <= 0) {
    return null;
  }
  const rate = Math.round((vndPerUsd / curPerUsd) * 1_000_000) / 1_000_000;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

function buildResponse(
  currency: ForeignCurrencyCode,
  rates: Record<string, number> | null,
  fetchedAt: string | null,
  stale: boolean,
): ExchangeRateResponse {
  const rate = rates ? computeRate(rates, currency) : null;
  return {
    currency,
    rate,
    fetchedAt,
    source: rate !== null ? 'online' : 'unavailable',
    stale,
  };
}

/** Cached online VND exchange-rate routes for multi-currency travel groups. */
export function exchangeRateRoutes(fetchFn?: FxFetchFn): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const effectiveFetch: FxFetchFn = fetchFn ?? ((url, init) => fetch(url, init));

  // GET /trips/:id/exchange-rate?currency=<code>
  app.get('/trips/:id/exchange-rate', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    if (actor.kind === 'viewer') {
      throw new ApiError('FORBIDDEN', 403);
    }
    assertWritable(actor.trip);
    if (actor.trip.preset !== 'trip' || actor.trip.multiCurrency !== 1) {
      throw new ApiError('FORBIDDEN', 403);
    }

    const currency = c.req.query('currency');
    if (!isForeignCurrencyCode(currency)) {
      throw new ApiError('VALIDATION', 422, 'Invalid currency');
    }

    const db = getDb(c.env);
    const cached = await db
      .select()
      .from(exchangeRatesCache)
      .where(eq(exchangeRatesCache.baseCurrency, BASE_CURRENCY))
      .get();

    const cachedRates = cached ? parseCachedRates(cached.ratesJson) : null;
    const fetchedMs = cached ? Date.parse(cached.fetchedAt) : Number.NaN;
    if (cached && cachedRates && Number.isFinite(fetchedMs) && Date.now() - fetchedMs < CACHE_TTL_MS) {
      return c.json(buildResponse(currency, cachedRates, cached.fetchedAt, false), 200);
    }

    const freshRates = await fetchLatestRates(effectiveFetch);
    if (freshRates) {
      const fetchedAt = nowIso();
      const ratesJson = JSON.stringify(freshRates);
      await db
        .insert(exchangeRatesCache)
        .values({
          baseCurrency: BASE_CURRENCY,
          ratesJson,
          fetchedAt,
        })
        .onConflictDoUpdate({
          target: exchangeRatesCache.baseCurrency,
          set: {
            ratesJson,
            fetchedAt,
          },
        });
      return c.json(buildResponse(currency, freshRates, fetchedAt, false), 200);
    }

    if (cached && cachedRates) {
      return c.json(buildResponse(currency, cachedRates, cached.fetchedAt, true), 200);
    }

    return c.json(buildResponse(currency, null, null, false), 200);
  });

  return app;
}
