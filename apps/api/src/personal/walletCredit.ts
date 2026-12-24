import type { CreditCheckView } from '@cc/core-capture';
import { Hono } from 'hono';
import { and, eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import { commitPersonalWrite } from '@cc/api-db/personalSync';
import { personalActivityStmt } from '@cc/api-db/personalActivity';
import {
  personalPlannedItems,
  personalTransactions,
  personalWalletCredit,
  personalWallets,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import { isValidAmount, vnDate, type CurrencyCode, type EntrySnapshot } from '@cc/core';
import { signedPersonalAmount, walletBalanceDeltaStmts } from './balanceCache';
import { parseJson } from './validate';
import { loadCachedWalletsSummary } from './wallets';


const CREDIT_CHECK_TOLERANCE = 1000;

function draftTouchesWallet(draftJson: string | null, walletId: string): boolean {
  if (!draftJson) return false;
  try {
    const parsed = JSON.parse(draftJson) as Record<string, unknown>;
    return (
      parsed.walletId === walletId ||
      parsed.fromWalletId === walletId ||
      parsed.toWalletId === walletId
    );
  } catch {
    return false;
  }
}

export function walletCreditRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // Query cost: 2
  app.put('/me/personal/wallets/:id/credit', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const walletId = c.req.param('id');
    const body = await parseJson<Record<string, unknown>>(c);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const wallet = await db
      .select({ id: personalWallets.id, currency: personalWallets.currency })
      .from(personalWallets)
      .where(and(eq(personalWallets.id, walletId), eq(personalWallets.userId, user.id)))
      .get();

    if (!wallet) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }

    const creditLimit = body.creditLimit;
    if (creditLimit !== null) {
      if (
        !isValidAmount(creditLimit, wallet.currency as CurrencyCode, {
          allowZero: true,
          allowNegative: false,
        })
      ) {
        throw new ApiError('VALIDATION', 422, 'Invalid creditLimit');
      }
    }

    const now = nowIso();
    await db
      .insert(personalWalletCredit)
      .values({
        walletId,
        userId: user.id,
        creditLimit,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: personalWalletCredit.walletId,
        set: {
          creditLimit,
          updatedAt: now,
        },
      });

    return c.json({ creditLimit }, 200);
  });

  // Query cost: 4
  app.get('/me/personal/wallets/:id/credit-check', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const walletId = c.req.param('id');
    const db = getDb(c.env);

    const [{ wallets, walletBalances }, creditRow, waitingRows] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      db
        .select({
          creditLimit: personalWalletCredit.creditLimit,
          reportedValue: personalWalletCredit.reportedValue,
          reportedAt: personalWalletCredit.reportedAt,
        })
        .from(personalWalletCredit)
        .where(
          and(
            eq(personalWalletCredit.walletId, walletId),
            eq(personalWalletCredit.userId, user.id),
          ),
        )
        .get(),
      db
        .select({ draft: personalPlannedItems.draft })
        .from(personalPlannedItems)
        .where(
          and(
            eq(personalPlannedItems.userId, user.id),
            eq(personalPlannedItems.status, 'waiting'),
          ),
        )
        .all(),
    ]);

    const wallet = wallets.find((w) => w.id === walletId);
    if (!wallet) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }

    const balance = walletBalances.get(wallet.id) ?? wallet.startAmount;
    const creditLimit = creditRow?.creditLimit ?? null;
    const computed = creditLimit !== null ? creditLimit + balance : balance;
    const reported = creditRow?.reportedValue ?? null;
    const reportedAt = creditRow?.reportedAt ?? null;
    const hasWaiting = waitingRows.some((r) => draftTouchesWallet(r.draft, walletId));
    const show =
      reported !== null && !hasWaiting && Math.abs(reported - computed) > CREDIT_CHECK_TOLERANCE;

    const view: CreditCheckView = {
      show,
      reported,
      computed,
      reportedAt,
    };

    return c.json(view, 200);
  });

  // Query cost: 5
  app.post('/me/personal/wallets/:id/credit-check/fix', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const walletId = c.req.param('id');
    const db = getDb(c.env);

    const [{ wallets, walletBalances }, creditRow] = await Promise.all([
      loadCachedWalletsSummary(db, user.id),
      db
        .select({
          creditLimit: personalWalletCredit.creditLimit,
          reportedValue: personalWalletCredit.reportedValue,
        })
        .from(personalWalletCredit)
        .where(
          and(
            eq(personalWalletCredit.walletId, walletId),
            eq(personalWalletCredit.userId, user.id),
          ),
        )
        .get(),
    ]);

    const wallet = wallets.find((w) => w.id === walletId);
    if (!wallet) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }

    if (!creditRow || creditRow.reportedValue === null) {
      return c.json({ entryId: null }, 200);
    }

    const currentBalance = walletBalances.get(wallet.id) ?? wallet.startAmount;
    const computed =
      creditRow.creditLimit !== null ? creditRow.creditLimit + currentBalance : currentBalance;
    const diff = creditRow.reportedValue - computed;

    const nowDate = new Date();
    const now = nowDate.toISOString();

    const clearReported = db
      .update(personalWalletCredit)
      .set({
        reportedValue: null,
        reportedAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(personalWalletCredit.walletId, wallet.id),
          eq(personalWalletCredit.userId, user.id),
        ),
      ) as unknown as BatchItem<'sqlite'>;

    if (diff === 0) {
      await db.batch([clearReported]);
      return c.json({ entryId: null }, 200);
    }

    const entryId = newId();
    const today = vnDate(nowDate);
    const type = diff > 0 ? 'income' : 'expense';
    const amount = Math.abs(diff);
    const device = c.get('deviceHash') ?? null;
    const snapshot: EntrySnapshot = {
      type,
      amount,
      currency: wallet.currency as CurrencyCode,
      note: 'Điều chỉnh số dư',
      date: today,
      time: null,
      walletName: wallet.name,
      counterpartWalletName: null,
      categoryName: null,
      tags: [],
      assetName: null,
      quantity: null,
    };

    await commitPersonalWrite(db, user.id, (v) => [
      db.insert(personalTransactions).values({
        id: entryId,
        userId: user.id,
        walletId: wallet.id,
        type,
        amount,
        categoryId: null,
        transferId: null,
        assetId: null,
        quantity: null,
        date: today,
        time: null,
        note: 'Điều chỉnh số dư',
        excludeFromReports: 1,
        source: 'adjustment',
        createdAt: now,
        updatedAt: now,
        syncVersion: v as unknown as number,
      }) as unknown as BatchItem<'sqlite'>,
      clearReported,
      ...walletBalanceDeltaStmts(
        db,
        user.id,
        [
          {
            walletId: wallet.id,
            netDelta: signedPersonalAmount(type, amount),
            countDelta: 1,
            needsReplay: wallet.currency !== 'VND' || wallet.kind === 'investment',
          },
        ],
        now,
      ),
      personalActivityStmt(db, {
        userId: user.id,
        action: 'entry_added',
        origin: 'other',
        transactionId: entryId,
        details: { entry: snapshot },
        device,
        now,
      }),
    ]);

    return c.json({ entryId }, 200);
  });

  // Query cost: 2
  app.post('/me/personal/wallets/:id/credit-check/dismiss', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const walletId = c.req.param('id');
    const db = getDb(c.env);

    const wallet = await db
      .select({ id: personalWallets.id })
      .from(personalWallets)
      .where(and(eq(personalWallets.id, walletId), eq(personalWallets.userId, user.id)))
      .get();

    if (!wallet) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }

    const now = nowIso();
    await db
      .update(personalWalletCredit)
      .set({
        reportedValue: null,
        reportedAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(personalWalletCredit.walletId, walletId),
          eq(personalWalletCredit.userId, user.id),
        ),
      );

    return c.json({ ok: true }, 200);
  });

  return app;
}
