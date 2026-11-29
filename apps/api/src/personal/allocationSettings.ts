import { Hono } from 'hono';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalAllocKinds,
  personalAllocPlanLines,
  personalAllocPlanServices,
  personalAllocWallets,
  personalAssets,
  personalWalletRates,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  isCurrencyCode,
  isValidAmount,
  vnDate,
  type AllocKindResponse,
  type AllocKindsResponse,
  type AllocKindView,
  type AllocWalletFundView,
  type AllocWalletResponse,
  type AllocWalletsResponse,
  type AllocWalletView,
  type CurrencyCode,
  type WalletRateResponse,
} from '@cc/core';
import { markAllNonVndOrInvestmentReplayStmt } from './balanceCache';
import { loadCachedWalletsSummary } from './wallets';
import { name1to40, parseJson } from './validate';

function toKindView(row: {
  id: string;
  name: string;
  assetGroupName: string | null;
}): AllocKindView {
  return {
    id: row.id,
    name: row.name,
    assetGroupName: row.assetGroupName ?? null,
  };
}

function toAllocWalletView(row: {
  walletId: string;
  kindId: string | null;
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
    kindId: row.kindId ?? null,
    fund,
  };
}

function parseOptionalAssetGroupName(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid assetGroupName');
  }
  const trimmed = v.trim();
  if (trimmed.length < 1 || trimmed.length > 40) {
    throw new ApiError('VALIDATION', 422, 'Invalid assetGroupName');
  }
  return trimmed;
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

export async function ensureAssetGroupKinds(db: Db, userId: string): Promise<AllocKindView[]> {
  const [existingRows, assetRows] = await Promise.all([
    db
      .select({
        id: personalAllocKinds.id,
        name: personalAllocKinds.name,
        assetGroupName: personalAllocKinds.assetGroupName,
        sortOrder: personalAllocKinds.sortOrder,
      })
      .from(personalAllocKinds)
      .where(eq(personalAllocKinds.userId, userId))
      .orderBy(asc(personalAllocKinds.sortOrder), asc(personalAllocKinds.name))
      .all(),
    db
      .select({
        groupName: personalAssets.groupName,
      })
      .from(personalAssets)
      .where(eq(personalAssets.userId, userId))
      .orderBy(asc(personalAssets.sortOrder), asc(personalAssets.createdAt))
      .all(),
  ]);

  const seenGroups = new Set<string>();
  const seenNames = new Set<string>();
  let maxSortOrder = -1;

  for (const r of existingRows) {
    if (r.assetGroupName !== null) {
      seenGroups.add(r.assetGroupName.trim().toLowerCase());
    }
    seenNames.add(r.name.trim().toLowerCase());
    if (r.sortOrder > maxSortOrder) {
      maxSortOrder = r.sortOrder;
    }
  }

  const toInsert: {
    id: string;
    userId: string;
    name: string;
    assetGroupName: string;
    sortOrder: number;
  }[] = [];

  for (const r of assetRows) {
    const trimmed = r.groupName.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenGroups.has(key) || seenNames.has(key)) continue;
    seenGroups.add(key);
    seenNames.add(key);
    maxSortOrder += 1;
    toInsert.push({
      id: newId(),
      userId,
      name: trimmed,
      assetGroupName: trimmed,
      sortOrder: maxSortOrder,
    });
  }

  if (toInsert.length === 0) {
    return existingRows.map(toKindView);
  }

  await db.insert(personalAllocKinds).values(toInsert).onConflictDoNothing();

  const updatedRows = await db
    .select({
      id: personalAllocKinds.id,
      name: personalAllocKinds.name,
      assetGroupName: personalAllocKinds.assetGroupName,
    })
    .from(personalAllocKinds)
    .where(eq(personalAllocKinds.userId, userId))
    .orderBy(asc(personalAllocKinds.sortOrder), asc(personalAllocKinds.name))
    .all();

  return updatedRows.map(toKindView);
}

export function allocationSettingsRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/personal/allocation/kinds', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const kinds = await ensureAssetGroupKinds(db, user.id);
    const body: AllocKindsResponse = { kinds };
    return c.json(body, 200);
  });

  app.post('/me/personal/allocation/kinds', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<Record<string, unknown>>(c);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const name = name1to40(body.name);
    const assetGroupName =
      body.assetGroupName !== undefined ? parseOptionalAssetGroupName(body.assetGroupName) : null;

    const db = getDb(c.env);
    const maxRow = await db
      .select({
        maxOrder: sql<number | null>`max(${personalAllocKinds.sortOrder})`,
      })
      .from(personalAllocKinds)
      .where(eq(personalAllocKinds.userId, user.id))
      .get();

    const id = newId();
    const sortOrder = (maxRow?.maxOrder ?? -1) + 1;

    try {
      await db.insert(personalAllocKinds).values({
        id,
        userId: user.id,
        name,
        assetGroupName,
        sortOrder,
      });
    } catch (err) {
      if (isDbError(err, 'UNIQUE constraint failed') || isDbError(err, 'UNIQUE')) {
        throw new ApiError('DUPLICATE', 409, 'Kind name already exists.');
      }
      throw err;
    }

    const resBody: AllocKindResponse = {
      kind: { id, name, assetGroupName },
    };
    return c.json(resBody, 201);
  });

  app.patch('/me/personal/allocation/kinds/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const kindId = c.req.param('id');
    const body = await parseJson<Record<string, unknown>>(c);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const existing = await db
      .select({
        id: personalAllocKinds.id,
        name: personalAllocKinds.name,
        assetGroupName: personalAllocKinds.assetGroupName,
      })
      .from(personalAllocKinds)
      .where(and(eq(personalAllocKinds.id, kindId), eq(personalAllocKinds.userId, user.id)))
      .get();

    if (!existing) {
      throw new ApiError('NOT_FOUND', 404, 'Kind not found');
    }

    const nextName = body.name !== undefined ? name1to40(body.name) : existing.name;
    const nextAssetGroupName =
      body.assetGroupName !== undefined
        ? parseOptionalAssetGroupName(body.assetGroupName)
        : existing.assetGroupName;

    try {
      await db
        .update(personalAllocKinds)
        .set({
          name: nextName,
          assetGroupName: nextAssetGroupName,
        })
        .where(and(eq(personalAllocKinds.id, kindId), eq(personalAllocKinds.userId, user.id)));
    } catch (err) {
      if (isDbError(err, 'UNIQUE constraint failed') || isDbError(err, 'UNIQUE')) {
        throw new ApiError('DUPLICATE', 409, 'Kind name already exists.');
      }
      throw err;
    }

    const resBody: AllocKindResponse = {
      kind: {
        id: existing.id,
        name: nextName,
        assetGroupName: nextAssetGroupName,
      },
    };
    return c.json(resBody, 200);
  });

  app.delete('/me/personal/allocation/kinds/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const kindId = c.req.param('id');
    const db = getDb(c.env);

    const existing = await db
      .select({ id: personalAllocKinds.id })
      .from(personalAllocKinds)
      .where(and(eq(personalAllocKinds.id, kindId), eq(personalAllocKinds.userId, user.id)))
      .get();

    if (!existing) {
      throw new ApiError('NOT_FOUND', 404, 'Kind not found');
    }

    const [inLine, inService] = await Promise.all([
      db
        .select({ id: personalAllocPlanLines.id })
        .from(personalAllocPlanLines)
        .where(
          and(
            eq(personalAllocPlanLines.userId, user.id),
            eq(personalAllocPlanLines.kindId, kindId),
          ),
        )
        .get(),
      db
        .select({ planId: personalAllocPlanServices.planId })
        .from(personalAllocPlanServices)
        .where(
          and(
            eq(personalAllocPlanServices.userId, user.id),
            eq(personalAllocPlanServices.kindId, kindId),
          ),
        )
        .get(),
    ]);

    if (inLine || inService) {
      throw new ApiError('IN_USE', 409, 'Kind is used by a plan.');
    }

    await db
      .delete(personalAllocKinds)
      .where(and(eq(personalAllocKinds.id, kindId), eq(personalAllocKinds.userId, user.id)));

    return c.json({ ok: true }, 200);
  });

  app.get('/me/personal/allocation/wallets', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);

    const rows = await db
      .select({
        walletId: personalAllocWallets.walletId,
        kindId: personalAllocWallets.kindId,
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

    let kindId: string | null = null;
    if (body.kindId !== undefined && body.kindId !== null) {
      if (typeof body.kindId !== 'string' || body.kindId.trim().length === 0) {
        throw new ApiError('VALIDATION', 422, 'Invalid kindId');
      }
      const kind = await db
        .select({ id: personalAllocKinds.id })
        .from(personalAllocKinds)
        .where(and(eq(personalAllocKinds.id, body.kindId), eq(personalAllocKinds.userId, user.id)))
        .get();
      if (!kind) {
        throw new ApiError('NOT_FOUND', 404, 'Kind not found');
      }
      kindId = kind.id;
    }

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
        kindId,
        fundTarget,
        fundTargetCurrency,
        fundDueMmdd,
        fundPriority,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: personalAllocWallets.walletId,
        set: {
          kindId,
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
        kindId,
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
