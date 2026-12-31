import { sendNeeded } from '@cc/api-util/outgoing';
import { Hono } from 'hono';
import { and, desc, eq, sql } from 'drizzle-orm';
import {
  isCurrencyCode,
  type CurrencyCode,
  type FxLastRatesResponse,
  type PairRateResponse,
} from '@cc/core';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  personalTransactionFx,
  personalTransactions,
  personalWallets,
} from '@cc/api-db/schema';
import { requirePersonal } from '@cc/api-auth/personal';
import { getSessionUser } from '@cc/api-auth/session';
import { ApiError } from '@cc/api-util/errors';
import { crossRate, loadUsdRates, type FxFetchFn } from '../fx/onlineRates';

/** Personal remembered FX rates and online pair-rate routes. */
export function personalFxRoutes(fetchFn?: FxFetchFn): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  const effectiveFetch: FxFetchFn = fetchFn ?? ((url, init) => sendNeeded('exchangeRates', url, init));

  // GET /me/personal/fx/last-rates?to=<code>
  app.get('/me/personal/fx/last-rates', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const to = c.req.query('to');
    if (!isCurrencyCode(to)) {
      throw new ApiError('VALIDATION', 422, 'Invalid currency');
    }

    const db = getDb(c.env);

    const ranked = db.$with('ranked').as(
      db
        .select({
          currency: personalTransactionFx.currency,
          rate: personalTransactionFx.rate,
          createdAt: personalTransactionFx.createdAt,
          rn: sql<number>`row_number() over (partition by ${personalTransactionFx.currency} order by ${personalTransactionFx.createdAt} desc, ${personalTransactionFx.transactionId} desc)`.as(
            'rn',
          ),
        })
        .from(personalTransactionFx)
        .innerJoin(
          personalTransactions,
          eq(personalTransactionFx.transactionId, personalTransactions.id),
        )
        .innerJoin(
          personalWallets,
          eq(personalTransactions.walletId, personalWallets.id),
        )
        .where(
          and(
            eq(personalTransactionFx.userId, user.id),
            eq(personalWallets.userId, user.id),
            eq(personalWallets.currency, to),
          ),
        ),
    );

    const rateRows = await db
      .with(ranked)
      .select({
        currency: ranked.currency,
        rate: ranked.rate,
        createdAt: ranked.createdAt,
      })
      .from(ranked)
      .where(eq(ranked.rn, 1))
      .all();

    const rates: Record<string, { rate: number; at: string }> = {};
    for (const row of rateRows) {
      rates[row.currency] = { rate: row.rate, at: row.createdAt };
    }

    const usedRows = await db
      .select({
        currency: personalTransactionFx.currency,
      })
      .from(personalTransactionFx)
      .where(eq(personalTransactionFx.userId, user.id))
      .groupBy(personalTransactionFx.currency)
      .orderBy(desc(sql`max(${personalTransactionFx.createdAt})`))
      .all();

    const used: CurrencyCode[] = [];
    for (const row of usedRows) {
      if (isCurrencyCode(row.currency)) {
        used.push(row.currency);
      }
    }

    const body: FxLastRatesResponse = { to, used, rates };
    return c.json(body, 200);
  });

  // GET /me/personal/exchange-rate?from=<code>&to=<code>
  app.get('/me/personal/exchange-rate', requirePersonal, async (c) => {
    const from = c.req.query('from');
    const to = c.req.query('to');
    if (!isCurrencyCode(from) || !isCurrencyCode(to) || from === to) {
      throw new ApiError('VALIDATION', 422, 'Invalid currency pair');
    }

    const db = getDb(c.env);
    const { rates, fetchedAt, stale } = await loadUsdRates(db, effectiveFetch);
    const rate = rates ? crossRate(rates, from, to) : null;

    const body: PairRateResponse = {
      from,
      to,
      rate,
      fetchedAt,
      source: rate !== null ? 'online' : 'unavailable',
      stale,
    };
    return c.json(body, 200);
  });

  return app;
}
