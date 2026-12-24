import { inArray } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import { personalTransactionFx } from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import {
  isCurrencyCode,
  roundSig8,
  type CurrencyCode,
  type EntryFx,
  type FxRateMode,
  type FxRateSource,
} from '@cc/core';
import { isFxConsistent } from '@cc/api-domain';

const FX_CHUNK = 90;

export function parseEntryFx(v: unknown): EntryFx | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'object' || Array.isArray(v)) {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }
  const o = v as Record<string, unknown>;
  if (!isCurrencyCode(o.currency)) {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }
  if (typeof o.amount !== 'number' || !Number.isSafeInteger(o.amount) || o.amount <= 0) {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }
  if (typeof o.rate !== 'number' || !Number.isFinite(o.rate) || o.rate <= 0) {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }
  if (o.rateMode !== 'rate' && o.rateMode !== 'total') {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }
  if (o.rateSource !== 'online' && o.rateSource !== 'last' && o.rateSource !== 'manual') {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }
  return {
    currency: o.currency,
    amount: o.amount,
    rate: roundSig8(o.rate),
    rateMode: o.rateMode,
    rateSource: o.rateSource,
  };
}

export function assertEntryFx(
  fx: EntryFx,
  amount: number,
  walletCurrency: CurrencyCode,
): void {
  if (fx.rateSource !== 'online' && fx.rateSource !== 'last' && fx.rateSource !== 'manual') {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }
  if (fx.currency === walletCurrency) {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }
  if (!isFxConsistent(amount, fx.amount, fx.currency, walletCurrency, fx.rate, fx.rateMode)) {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }
}

export function fxInsertStmt(
  db: Db,
  userId: string,
  txId: string,
  fx: EntryFx,
  createdAt: string,
): BatchItem<'sqlite'> {
  return db.insert(personalTransactionFx).values({
    transactionId: txId,
    userId,
    currency: fx.currency,
    amount: fx.amount,
    rate: roundSig8(fx.rate),
    rateMode: fx.rateMode,
    rateSource: fx.rateSource,
    createdAt,
  }) as unknown as BatchItem<'sqlite'>;
}

export async function loadEntryFxMap(
  db: Db,
  txIds: string[],
): Promise<Map<string, EntryFx>> {
  const uniqueIds = [...new Set(txIds)];
  const map = new Map<string, EntryFx>();
  if (uniqueIds.length === 0) return map;

  for (let i = 0; i < uniqueIds.length; i += FX_CHUNK) {
    const chunk = uniqueIds.slice(i, i + FX_CHUNK);
    const rows = await db
      .select({
        transactionId: personalTransactionFx.transactionId,
        currency: personalTransactionFx.currency,
        amount: personalTransactionFx.amount,
        rate: personalTransactionFx.rate,
        rateMode: personalTransactionFx.rateMode,
        rateSource: personalTransactionFx.rateSource,
      })
      .from(personalTransactionFx)
      .where(inArray(personalTransactionFx.transactionId, chunk))
      .all();

    for (const r of rows) {
      map.set(r.transactionId, {
        currency: r.currency as CurrencyCode,
        amount: r.amount,
        rate: r.rate,
        rateMode: r.rateMode as FxRateMode,
        rateSource: r.rateSource as FxRateSource,
      });
    }
  }

  return map;
}
