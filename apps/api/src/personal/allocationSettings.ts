import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  personalAllocWallets,
  personalWalletRates,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';
import { isCurrencyCode, isValidAmount, vnDate, type CurrencyCode } from '@cc/core';
import {
  type AllocWalletFundView,
  type AllocWalletResponse,
  type AllocWalletsResponse,
  type AllocWalletView,
  type WalletRateResponse,
} from '@cc/core-allocation';
import { markAllNonVndOrInvestmentReplayStmt } from './balanceCache';
import { loadCachedWalletsSummary } from './wallets';
import { parseJson } from './validate';

function toAllocWalletView(row: {
  walletId: string;
  fundTarget: number | null;
  fundTargetCurrency: string | null;
  fundDueMmdd: string | null;
  fundPriority: number;
}): AllocWalletView {
  const fund: AllocWalletFundView | null =
    row.fundTarget !== null
      ? {
          target: row.fundTarget,
          targetCurrency: (row.fundTargetCurrency ?? 'VND') as CurrencyCode,
          dueMmdd: row.fundDueMmdd ?? null,
          priority: Boolean(row.fundPriority),
        }
      : null;

  return {
    walletId: row.walletId,
    fund,
  };
}

function parseOptionalDueMmdd(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string' || !/^\d{2}-\d{2}$/.test(v)) {
    throw new ApiError('VALIDATION', 422, 'Invalid dueMmdd');
  }
  const [m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(2024, m! - 1, d!));
  if (Number.isNaN(dt.getTime()) || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) {
    throw new ApiError('VALIDATION', 422, 'Invalid dueMmdd');
  }
  return v;
}

export function allocationSettingsRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/personal/allocation/wallets', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);

    const rows = await db
      .select({
        walletId: personalAllocWallets.walletId,
        fundTarget: personalAllocWallets.fundTarget,
        fundTargetCurrency: personalAllocWallets.fundTargetCurrency,
        fundDueMmdd: personalAllocWallets.fundDueMmdd,
        fundPriority: personalAllocWallets.fundPriority,
      })
      .from(personalAllocWallets)
      .where(eq(personalAllocWallets.userId, user.id))
      .all();

    const body: AllocWalletsResponse = {
      wallets: rows.map(toAllocWalletView),
    };
    return c.json(body, 200);
  });

  app.put('/me/personal/allocation/wallets/:walletId', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const walletId = c.req.param('walletId');
    const body = await parseJson<Record<string, unknown>>(c);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const wallet = await db
      .select({ id: personalWallets.id })
      .from(personalWallets)
      .where(and(eq(personalWallets.id, walletId), eq(personalWallets.userId, user.id)))
      .get();

    if (!wallet) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }

    // The wallet's kind is gone (spec §11b, A20): kinds come from per-wallet category
    // visibility. A legacy `kindId` in the body is ignored.
    let fundTarget: number | null = null;
    let fundTargetCurrency: CurrencyCode | null = null;
    let fundDueMmdd: string | null = null;
    let fundPriority = 0;

    if (body.fund !== undefined && body.fund !== null) {
      if (typeof body.fund !== 'object' || Array.isArray(body.fund)) {
        throw new ApiError('VALIDATION', 422, 'Invalid fund');
      }
      const f = body.fund as Record<string, unknown>;
      if (!isCurrencyCode(f.targetCurrency)) {
        throw new ApiError('VALIDATION', 422, 'Invalid targetCurrency');
      }
      if (!isValidAmount(f.target, f.targetCurrency, { allowZero: false, allowNegative: false })) {
        throw new ApiError('VALIDATION', 422, 'Invalid target');
      }
      const dueMmdd = parseOptionalDueMmdd(f.dueMmdd);
      if (f.priority !== undefined && typeof f.priority !== 'boolean') {
        throw new ApiError('VALIDATION', 422, 'Invalid priority');
      }

      fundTarget = f.target;
      fundTargetCurrency = f.targetCurrency;
      fundDueMmdd = dueMmdd;
      fundPriority = f.priority ? 1 : 0;
    }

    const now = nowIso();
    await db
      .insert(personalAllocWallets)
      .values({
        walletId,
        userId: user.id,
        fundTarget,
        fundTargetCurrency,
        fundDueMmdd,
        fundPriority,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: personalAllocWallets.walletId,
        set: {
          fundTarget,
          fundTargetCurrency,
          fundDueMmdd,
          fundPriority,
          updatedAt: now,
        },
      });

    const resBody: AllocWalletResponse = {
      wallet: toAllocWalletView({
        walletId,
        fundTarget,
        fundTargetCurrency,
        fundDueMmdd,
        fundPriority,
      }),
    };
    return c.json(resBody, 200);
  });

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
