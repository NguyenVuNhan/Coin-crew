import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { getDb } from '@cc/api-db/client';
import { trips, exchangeRatesCache } from '@cc/api-db/schema';

interface PragmaCol {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

describe('group multi-currency schema and migration 0042', () => {
  it('adds multi_currency column to trips with default 0 and NOT NULL', async () => {
    expect(trips.multiCurrency).toBeDefined();

    const res = await env.DB.prepare('PRAGMA table_info(trips)').all<PragmaCol>();
    const col = res.results.find((r) => r.name === 'multi_currency');
    expect(col).toBeDefined();
    expect(col?.notnull).toBe(1);
    expect(col?.dflt_value).toBe('0');
  });

  it('creates exchange_rates_cache table with expected columns and primary key', async () => {
    expect(exchangeRatesCache.baseCurrency).toBeDefined();
    expect(exchangeRatesCache.ratesJson).toBeDefined();
    expect(exchangeRatesCache.fetchedAt).toBeDefined();

    const res = await env.DB.prepare('PRAGMA table_info(exchange_rates_cache)').all<PragmaCol>();
    const byName = Object.fromEntries(res.results.map((r) => [r.name, r]));
    expect(Object.keys(byName)).toEqual(['base_currency', 'rates_json', 'fetched_at']);
    expect(byName.base_currency?.pk).toBe(1);
    expect(byName.rates_json?.notnull).toBe(1);
    expect(byName.fetched_at?.notnull).toBe(1);
  });

  it('inserts and reads exchange_rates_cache rows via Drizzle', async () => {
    const db = getDb(env);
    const ratesJson = JSON.stringify({ USD: 25400, JPY: 165 });
    const fetchedAt = '2026-12-01T00:00:00.000Z';

    await db.insert(exchangeRatesCache).values({
      baseCurrency: 'VND',
      ratesJson,
      fetchedAt,
    });

    const row = await db
      .select()
      .from(exchangeRatesCache)
      .where(eq(exchangeRatesCache.baseCurrency, 'VND'))
      .get();

    expect(row).toEqual({
      baseCurrency: 'VND',
      ratesJson,
      fetchedAt,
    });
  });
});
