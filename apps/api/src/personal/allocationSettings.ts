import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  personalWalletRates,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import { isCurrencyCode, isValidAmount, vnDate, type CurrencyCode } from '@cc/core';
import {
  type WalletRateResponse,
} from '@cc/core-allocation';
import { markAllNonVndOrInvestmentReplayStmt } from './balanceCache';
import { loadCachedWalletsSummary } from './wallets';
import { parseJson } from './validate';

export function allocationSettingsRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.put('/me/personal/wallets/:id/rate', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const walletId = c.req.param('id');
    const body = await parseJson<Record<string, unknown>>(c);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    if (!isValidAmount(body.vndAmount, 'VND', { allowZero: false, allowNegative: false })) {
      throw new ApiError('VALIDATION', 422, 'Invalid vndAmount');
    }
    const vndAmount = body.vndAmount;

    const db = getDb(c.env);
    const [summary, existingRate] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      db
        .select({ walletId: personalWalletRates.walletId })
        .from(personalWalletRates)
        .where(
          and(
            eq(personalWalletRates.walletId, walletId),
            eq(personalWalletRates.userId, user.id),
          ),
        )
        .get(),
    ]);

    const wallet = summary.wallets.find((w) => w.id === walletId);
    if (!wallet) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }

    if (
      wallet.currency === 'VND' ||
      existingRate !== undefined ||
      summary.vndValues.get(walletId) !== null
    ) {
      throw new ApiError('ALREADY_HANDLED', 409, 'Wallet already has a rate.');
    }

    const forAmount = summary.walletBalances.get(walletId) ?? wallet.startAmount;
    if (forAmount <= 0) {
      throw new ApiError('VALIDATION', 422, 'Wallet balance must be positive to set a rate.');
    }

    const setOn = vnDate(new Date());
    const now = nowIso();

    try {
      await db.batch([
        db.insert(personalWalletRates).values({
          walletId,
          userId: user.id,
          forAmount,
          vndAmount,
          setOn,
        }),
        markAllNonVndOrInvestmentReplayStmt(db, user.id, now),
      ]);
    } catch (err) {
      if (isDbError(err, 'UNIQUE constraint failed') || isDbError(err, 'UNIQUE')) {
        throw new ApiError('ALREADY_HANDLED', 409, 'Wallet already has a rate.');
      }
      throw err;
    }

    const resBody: WalletRateResponse = {
      rate: {
        walletId,
        forAmount,
        vndAmount,
        setOn,
      },
    };
    return c.json(resBody, 200);
  });

  return app;
}
