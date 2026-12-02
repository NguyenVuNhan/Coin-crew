import { eq } from 'drizzle-orm';
import {
  CURRENCY_CODES,
  roundSig8,
  type CurrencyCode,
  type ForeignCurrencyCode,
} from '@cc/core';
import type { Db } from '@cc/api-db/client';
import { exchangeRatesCache } from '@cc/api-db/schema';
import { nowIso } from '@cc/api-util/ids';

export type FxFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const BASE_CURRENCY = 'USD';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 5_000;
const PRIMARY_FEED_URL = 'https://open.er-api.com/v6/latest/USD';
const SECONDARY_FEED_URL =
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json';

const SUPPORTED_CODES = new Set<string>(CURRENCY_CODES);

export const STABLECOIN_ALIASES: Partial<Record<ForeignCurrencyCode, 'USD' | 'EUR'>> = {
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

function normalizeRatesMap(
  raw: Record<string, unknown>,
  uppercaseKeys: boolean,
): Record<string, number> | null {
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

export async function fetchLatestRates(fetchFn: FxFetchFn): Promise<Record<string, number> | null> {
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

export function parseCachedRates(ratesJson: string): Record<string, number> | null {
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

/** Loads USD-based exchange rates from the 12h D1 cache or upstream feeds. */
export async function loadUsdRates(
  db: Db,
  fetchFn: FxFetchFn,
): Promise<{ rates: Record<string, number> | null; fetchedAt: string | null; stale: boolean }> {
  const cached = await db
    .select()
    .from(exchangeRatesCache)
    .where(eq(exchangeRatesCache.baseCurrency, BASE_CURRENCY))
    .get();

  const cachedRates = cached ? parseCachedRates(cached.ratesJson) : null;
  const fetchedMs = cached ? Date.parse(cached.fetchedAt) : Number.NaN;
  if (cached && cachedRates && Number.isFinite(fetchedMs) && Date.now() - fetchedMs < CACHE_TTL_MS) {
    return { rates: cachedRates, fetchedAt: cached.fetchedAt, stale: false };
  }

  const freshRates = await fetchLatestRates(fetchFn);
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
    return { rates: freshRates, fetchedAt, stale: false };
  }

  if (cached && cachedRates) {
    return { rates: cachedRates, fetchedAt: cached.fetchedAt, stale: true };
  }

  return { rates: null, fetchedAt: null, stale: false };
}

function resolveUsdRate(rates: Record<string, number>, code: CurrencyCode): number | null {
  const direct = rates[code];
  if (typeof direct === 'number' && Number.isFinite(direct) && direct > 0) {
    return direct;
  }
  if (code === 'USD') {
    return 1;
  }
  const alias = STABLECOIN_ALIASES[code as ForeignCurrencyCode];
  if (!alias) return null;
  return resolveUsdRate(rates, alias);
}

/** Computes `to` per 1 `from` rounded to 8 significant digits using USD-based rates. */
export function crossRate(
  rates: Record<string, number>,
  from: CurrencyCode,
  to: CurrencyCode,
): number | null {
  const fromPerUsd = resolveUsdRate(rates, from);
  const toPerUsd = resolveUsdRate(rates, to);
  if (fromPerUsd === null || toPerUsd === null) return null;
  const rate = roundSig8(toPerUsd / fromPerUsd);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}
