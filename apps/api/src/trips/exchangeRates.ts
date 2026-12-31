import { sendNeeded } from '@cc/api-util/outgoing';
import { Hono } from 'hono';
import type { ExchangeRateResponse, ForeignCurrencyCode } from '@cc/core';
import { isForeignCurrencyCode } from '@cc/core';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import { assertWritable, resolveActor } from '@cc/api-auth/actor';
import { ApiError } from '@cc/api-util/errors';
import {
  loadUsdRates,
  STABLECOIN_ALIASES,
  type FxFetchFn,
} from '../fx/onlineRates';

export type { FxFetchFn } from '../fx/onlineRates';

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
  const effectiveFetch: FxFetchFn = fetchFn ?? ((url, init) => sendNeeded('exchangeRates', url, init));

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
    const { rates, fetchedAt, stale } = await loadUsdRates(db, effectiveFetch);
    return c.json(buildResponse(currency, rates, fetchedAt, stale), 200);
  });

  return app;
}
