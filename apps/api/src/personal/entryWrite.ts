import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '@cc/api-db/client';
import {
  personalAssets,
  personalCategories,
  personalTags,
  personalTransactions,
  personalTransactionTags,
  personalWallets,
  personalWalletSettings,
} from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { newId } from '@cc/api-util/ids';
import { findOversell } from '@cc/api-domain';
import {
  isBeforeStart,
  isValidAmount,
  roundSig8,
  type CalcEntry,
  type CalcWallet,
  type CurrencyCode,
  type EntryFx,
  type EntryInput,
  type EntryReservationInput,
  type EntryView,
  type LinkedEntryRef,
  type PersonalEntryType,
  type ReservationFunding,
  type WalletKind,
} from '@cc/core';
import { isValidQuantity } from '@cc/core-capture';
import { personalActivityStmt } from '@cc/api-db/personalActivity';
import {
  assetCountDeltaStmts,
  markAllNonVndOrInvestmentReplayStmt,
  signedPersonalAmount,
  walletBalanceDeltaStmts,
} from './balanceCache';
import { originFromSource, snapshotFromNames, type ActivityLogOption } from './activityLog';
import { assertEntryFx, fxInsertStmt } from './entryFx';
import { commitEntryResult } from './entryReceipt';
import {
  linkedLegCreatedAt,
  linkedMoveStmts,
  requireCashWallet,
  type LinkedMoveSpec,
} from './linkedMove';
import { prepareLoanExpenseChange } from './loanExpense';
import { hasReservationMovements, prepareEntryReservationWrite } from './reservations';
import { personalWriteVersion } from './writeGuards';

export interface EntryWriteOptions {
  source: 'manual' | 'recurring' | 'capture' | 'allocation' | 'import_sheet';
  externalRef: string | null;
  now: string;
  /** Entry-page writes: a saving wallet takes no ordinary expense (term deposits and loan payments only). */
  rejectSavingExpense?: boolean;
  reservations?: EntryReservationInput;
  loanReservationPayment?: ReservationFunding;
  activity?: ActivityLogOption | false;
}

export interface WalletInfo {
  id: string;
  name: string;
  currency: CurrencyCode;
  kind: WalletKind;
  startAmount: number;
  startDate: string;
  startCostVnd: number | null;
  archived: boolean;
  hasReservationMovements?: boolean;
}

export function walletNeedsReplay(w: { currency: CurrencyCode; kind: WalletKind }): boolean {
  return w.currency !== 'VND' || w.kind === 'investment';
}

export async function loadWalletsMap(
  db: Db,
  userId: string,
  walletIds: string[],
): Promise<Map<string, WalletInfo>> {
  const uniqueIds = [...new Set(walletIds)];
  const rows = await db
    .select({
      id: personalWallets.id,
      name: personalWallets.name,
      currency: personalWallets.currency,
      startAmount: personalWallets.startAmount,
      startDate: personalWallets.startDate,
      kind: personalWalletSettings.kind,
      startCostVnd: personalWalletSettings.startCostVnd,
      archivedAt: personalWalletSettings.archivedAt,
      hasReservationMovements: hasReservationMovements(userId),
    })
    .from(personalWallets)
    .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
    .where(and(eq(personalWallets.userId, userId), inArray(personalWallets.id, uniqueIds)))
    .all();

  const map = new Map<string, WalletInfo>();
  for (const r of rows) {
    map.set(r.id, {
      id: r.id,
      name: r.name,
      currency: r.currency as CurrencyCode,
      kind: (r.kind ?? 'everyday') as WalletKind,
      startAmount: r.startAmount,
      startDate: r.startDate,
      startCostVnd: r.startCostVnd ?? null,
      archived: r.archivedAt !== null && r.archivedAt !== undefined,
      hasReservationMovements: Boolean(r.hasReservationMovements),
    });
  }

  for (const wid of uniqueIds) {
    if (!map.has(wid)) {
      throw new ApiError('NOT_FOUND', 404, 'Wallet not found');
    }
  }
  for (const wid of uniqueIds) {
    if (map.get(wid)!.archived) {
      throw new ApiError('VALIDATION', 422, 'Wallet is archived');
    }
  }

  return map;
}

function entrySyncVersion(v: SQL, userId: string, untrackedDebit: boolean): SQL {
  // Preserve the fast path for wallets without reservation history and abort if a movement raced the write.
  return untrackedDebit ? sql`CASE WHEN NOT ${hasReservationMovements(userId)} THEN ${v} END` : v;
}

export async function requireCategory(
  db: Db,
  userId: string,
  categoryId: string,
  expectedType: 'expense' | 'income',
  allowHidden = false,
): Promise<{ name: string }> {
  const cat = await db
    .select({
      id: personalCategories.id,
      name: personalCategories.name,
      type: personalCategories.type,
      hidden: personalCategories.hidden,
    })
    .from(personalCategories)
    .where(and(eq(personalCategories.id, categoryId), eq(personalCategories.userId, userId)))
    .get();

  if (!cat) {
    throw new ApiError('NOT_FOUND', 404, 'Category not found');
  }
  if (cat.type !== expectedType || (!allowHidden && Boolean(cat.hidden))) {
    throw new ApiError('VALIDATION', 422, 'Invalid category');
  }
  return { name: cat.name };
}

export async function requireAsset(
  db: Db,
  userId: string,
  assetId: string,
  allowHidden = false,
): Promise<{ name: string }> {
  const asset = await db
    .select({
      id: personalAssets.id,
      name: personalAssets.name,
      hidden: personalAssets.hidden,
    })
    .from(personalAssets)
    .where(and(eq(personalAssets.id, assetId), eq(personalAssets.userId, userId)))
    .get();

  if (!asset) {
    throw new ApiError('NOT_FOUND', 404, 'Asset not found');
  }
  if (!allowHidden && Boolean(asset.hidden)) {
    throw new ApiError('VALIDATION', 422, 'Asset is hidden');
  }
  return { name: asset.name };
}

export async function loadWalletTrades(
  db: Db,
  userId: string,
  walletId: string,
): Promise<CalcEntry[]> {
  const rows = await db
    .select({
      id: personalTransactions.id,
      walletId: personalTransactions.walletId,
      type: personalTransactions.type,
      amount: personalTransactions.amount,
      date: personalTransactions.date,
      time: personalTransactions.time,
      createdAt: personalTransactions.createdAt,
      transferId: personalTransactions.transferId,
      excludeFromReports: personalTransactions.excludeFromReports,
      assetId: personalTransactions.assetId,
      quantity: personalTransactions.quantity,
    })
    .from(personalTransactions)
    .where(
      and(
        eq(personalTransactions.userId, userId),
        eq(personalTransactions.walletId, walletId),
        inArray(personalTransactions.type, ['buy', 'sell']),
      ),
    )
    .all();

  return rows.map((r) => ({
    id: r.id,
    walletId: r.walletId,
    type: r.type as PersonalEntryType,
    amount: r.amount,
    date: r.date,
    time: r.time ?? null,
    createdAt: r.createdAt,
    transferId: r.transferId ?? null,
    excludeFromReports: Boolean(r.excludeFromReports),
    assetId: r.assetId ?? null,
    quantity: r.quantity ?? null,
  }));
}

export function assertNoOversell(
  wallet: Pick<CalcWallet, 'id' | 'currency' | 'startAmount' | 'startDate' | 'startCostVnd' | 'archived'>,
  trades: CalcEntry[],
): void {
  const oversell = findOversell(wallet, trades);
  if (oversell) {
    throw new ApiError('OVERSELL', 422, 'Insufficient asset quantity', {
      details: oversell,
    });
  }
}

export async function planTags(
  db: Db,
  userId: string,
  names: string[],
  now: string,
): Promise<{ tags: { id: string; name: string }[]; insertStmts: BatchItem<'sqlite'>[] }> {
  if (names.length === 0) {
    return { tags: [], insertStmts: [] };
  }

  const seenLower = new Set<string>();
  const uniqueNames: string[] = [];
  for (const name of names) {
    const lower = name.toLowerCase();
    if (!seenLower.has(lower)) {
      seenLower.add(lower);
      uniqueNames.push(name);
    }
  }

  // SQLite lower() is ASCII-only ("Đà Lạt" vs "đà lạt"), so match existing tags case-insensitively in JS.
  const rows = await db
    .select({
      id: personalTags.id,
      name: personalTags.name,
    })
    .from(personalTags)
    .where(eq(personalTags.userId, userId))
    .all();

  const byLower = new Map<string, { id: string; name: string }>();
  for (const r of rows) {
    byLower.set(r.name.toLowerCase(), r);
  }

  const missing: { id: string; name: string }[] = [];
  const resolved: { id: string; name: string }[] = [];
  for (const name of uniqueNames) {
    const lower = name.toLowerCase();
    const existing = byLower.get(lower);
    if (existing) {
      resolved.push(existing);
    } else {
      const created = { id: newId(), name };
      byLower.set(lower, created);
      missing.push(created);
      resolved.push(created);
    }
  }

  const insertStmts: BatchItem<'sqlite'>[] =
    missing.length > 0
      ? [
          db
            .insert(personalTags)
            .values(
              missing.map((t) => ({
                id: t.id,
                userId,
                name: t.name,
                createdAt: now,
              })),
            )
            .onConflictDoNothing() as unknown as BatchItem<'sqlite'>,
        ]
      : [];

  return { tags: resolved, insertStmts };
}

export async function resolveTags(
  db: Db,
  userId: string,
  names: string[],
  now: string,
): Promise<{ id: string; name: string }[]> {
  if (names.length === 0) return [];

  // SQLite lower() is ASCII-only, so match existing tags case-insensitively in JS.
  const existingRows = await db
    .select({
      id: personalTags.id,
      name: personalTags.name,
    })
    .from(personalTags)
    .where(eq(personalTags.userId, userId))
    .all();

  const byLower = new Map<string, { id: string; name: string }>();
  for (const r of existingRows) {
    byLower.set(r.name.toLowerCase(), r);
  }

  const missing: string[] = [];
  const seenMissing = new Set<string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (!byLower.has(key) && !seenMissing.has(key)) {
      seenMissing.add(key);
      missing.push(name);
    }
  }

  if (missing.length > 0) {
    await db
      .insert(personalTags)
      .values(
        missing.map((name) => ({
          id: newId(),
          userId,
          name,
          createdAt: now,
        })),
      )
      .onConflictDoNothing();

    const insertedRows = await db
      .select({
        id: personalTags.id,
        name: personalTags.name,
      })
      .from(personalTags)
      .where(and(eq(personalTags.userId, userId), inArray(personalTags.name, missing)))
      .all();

    for (const r of insertedRows) {
      byLower.set(r.name.toLowerCase(), r);
    }
  }

  return names.map((n) => {
    const resolved = byLower.get(n.toLowerCase());
    if (!resolved) {
      throw new ApiError('INTERNAL', 500, `Failed to resolve tag "${n}"`);
    }
    return resolved;
  });
}

export function resolveTransferAmounts(
  amountSent: number,
  amountReceived: number | undefined,
  fromCurrency: CurrencyCode,
  toCurrency: CurrencyCode,
): number {
  if (!isValidAmount(amountSent, fromCurrency)) {
    throw new ApiError('VALIDATION', 422, 'Invalid amountSent');
  }
  if (fromCurrency === toCurrency) {
    if (amountReceived !== undefined && amountReceived !== amountSent) {
      throw new ApiError('VALIDATION', 422, 'Invalid amountReceived for same-currency transfer');
    }
    return amountSent;
  }
  if (amountReceived === undefined || !isValidAmount(amountReceived, toCurrency)) {
    throw new ApiError('VALIDATION', 422, 'Invalid amountReceived');
  }
  return amountReceived;
}

export function buildEntryView(params: {
  id: string;
  wallet: WalletInfo;
  type: PersonalEntryType;
  amount: number;
  categoryId: string | null;
  assetId?: string | null;
  quantity?: number | null;
  transferId: string | null;
  counterpartWalletId: string | null;
  date: string;
  time: string | null;
  note: string | null;
  tags: string[];
  excludeFromReports: boolean;
  source?: 'manual' | 'adjustment' | 'recurring' | 'capture' | 'allocation' | 'import_sheet';
  externalRef?: string | null;
  createdAt: string;
  fx?: EntryFx;
  cashWalletId?: string | null;
  linkedEntry?: LinkedEntryRef;
}): EntryView {
  const source: EntryView['source'] = params.source ?? 'manual';
  const ruleId =
    source === 'recurring' && params.externalRef
      ? (params.externalRef.split(':')[0] || null)
      : null;

  return {
    id: params.id,
    walletId: params.wallet.id,
    type: params.type,
    amount: params.amount,
    currency: params.wallet.currency,
    categoryId: params.categoryId,
    assetId: params.assetId ?? null,
    quantity: params.quantity ?? null,
    transferId: params.transferId,
    counterpartWalletId: params.counterpartWalletId,
    date: params.date,
    time: params.time,
    note: params.note,
    tags: params.tags,
    excludeFromReports: params.excludeFromReports,
    source,
    ruleId,
    beforeStart: isBeforeStart({ date: params.date }, { startDate: params.wallet.startDate }),
    createdAt: params.createdAt,
    ...(params.fx ? { fx: params.fx } : {}),
    ...(params.cashWalletId !== undefined ? { cashWalletId: params.cashWalletId } : {}),
    ...(params.linkedEntry !== undefined ? { linkedEntry: params.linkedEntry } : {}),
  };
}

export function buildLinkedLegViews(params: {
  ids: { transferId: string; outId: string; inId: string };
  direction: 'to_parent' | 'from_parent';
  parentWallet: WalletInfo;
  cashWallet: WalletInfo;
  amount: number;
  date: string;
  time: string | null;
  parentCreatedAt: string;
  linkedEntry: LinkedEntryRef;
}): [EntryView, EntryView] {
  const outWallet = params.direction === 'to_parent' ? params.cashWallet : params.parentWallet;
  const inWallet = params.direction === 'to_parent' ? params.parentWallet : params.cashWallet;
  const legCreatedAt = linkedLegCreatedAt(params.parentCreatedAt, params.direction);

  return [
    buildEntryView({
      id: params.ids.outId,
      wallet: outWallet,
      type: 'transfer_out',
      amount: params.amount,
      categoryId: null,
      transferId: params.ids.transferId,
      counterpartWalletId: inWallet.id,
      date: params.date,
      time: params.time,
      note: null,
      tags: [],
      excludeFromReports: true,
      source: 'manual',
      externalRef: null,
      createdAt: legCreatedAt,
      linkedEntry: params.linkedEntry,
    }),
    buildEntryView({
      id: params.ids.inId,
      wallet: inWallet,
      type: 'transfer_in',
      amount: params.amount,
      categoryId: null,
      transferId: params.ids.transferId,
      counterpartWalletId: outWallet.id,
      date: params.date,
      time: params.time,
      note: null,
      tags: [],
      excludeFromReports: true,
      source: 'manual',
      externalRef: null,
      createdAt: legCreatedAt,
      linkedEntry: params.linkedEntry,
    }),
  ];
}

function buildWriteActivityStmts(
  db: Db,
  userId: string,
  entries: EntryView[],
  opts: EntryWriteOptions,
  names: { wallets: Map<string, string>; category?: string | null; asset?: string | null },
): BatchItem<'sqlite'>[] {
  if (opts.activity === false) return [];
  const primaryId = entries[0]?.id;
  if (!primaryId) return [];
  const snapshots = snapshotFromNames(entries, names);
  const snapshot = snapshots.get(primaryId);
  if (!snapshot) return [];
  const action = opts.activity?.action ?? 'entry_added';
  const origin = opts.activity?.origin ?? originFromSource(opts.source);
  const device = opts.activity?.device ?? null;
  return [
    personalActivityStmt(db, {
      userId,
      action,
      origin,
      transactionId: primaryId,
      details: { entry: snapshot },
      device,
      now: opts.now,
    }),
  ];
}

/** Validates (wallet, category, asset, oversell, amounts) exactly as POST /me/personal/transactions does, and returns the batch items without running them. */
export async function prepareEntryWrite(
  db: Db,
  userId: string,
  input: EntryInput,
  opts: EntryWriteOptions,
): Promise<{ items: (v: SQL) => BatchItem<'sqlite'>[]; entries: EntryView[] }> {
  const { source, externalRef, now } = opts;
  if ('loanAllocation' in input && input.loanAllocation !== undefined &&
    (input.type !== 'expense' || source !== 'manual' || !input.loanAllocation || !input.requestId)) {
    throw new ApiError('VALIDATION', 422, 'New loan allocations require an actual expense and requestId');
  }

  if (input.type === 'buy' || input.type === 'sell') {
    if (typeof input.quantity !== 'number' || !isValidQuantity(input.quantity)) {
      throw new ApiError('VALIDATION', 422, 'Invalid quantity');
    }
    const cashWalletId =
      input.cashWalletId && input.cashWalletId !== input.walletId
        ? input.cashWalletId
        : null;
    const wallets = await loadWalletsMap(
      db,
      userId,
      cashWalletId ? [input.walletId, cashWalletId] : [input.walletId],
    );
    const wallet = wallets.get(input.walletId)!;
    const cashWallet = cashWalletId ? wallets.get(cashWalletId)! : null;
    if (wallet.kind !== 'investment') {
      throw new ApiError('VALIDATION', 422, 'Wallet must be an investment wallet');
    }
    if (cashWallet) {
      requireCashWallet(wallet, cashWallet);
    }
    if (!isValidAmount(input.amount, wallet.currency)) {
      throw new ApiError('VALIDATION', 422, 'Invalid amount');
    }

    const asset = await requireAsset(db, userId, input.assetId, false);

    const txId = newId();
    const existingTrades = await loadWalletTrades(db, userId, wallet.id);
    const nextTrades: CalcEntry[] = [
      ...existingTrades,
      {
        id: txId,
        walletId: wallet.id,
        type: input.type,
        amount: input.amount,
        date: input.date,
        time: input.time ?? null,
        createdAt: now,
        transferId: null,
        excludeFromReports: false,
        assetId: input.assetId,
        quantity: input.quantity,
      },
    ];
    assertNoOversell(wallet, nextTrades);

    const tagPlan = await planTags(db, userId, input.tags ?? [], now);
    const untrackedDebit = cashWallet
      ? false
      : input.type === 'buy' && !wallet.hasReservationMovements;
    const cash = cashWallet
      ? await prepareEntryReservationWrite(db, userId, now, {
          deltas: [{ walletId: cashWallet.id, netDelta: signedPersonalAmount(input.type, input.amount) }],
          debit:
            input.type === 'buy'
              ? { walletId: cashWallet.id, amount: input.amount, transactionId: txId, date: input.date }
              : undefined,
        })
      : input.type === 'buy' && !untrackedDebit
        ? await prepareEntryReservationWrite(db, userId, now, {
            deltas: [{ walletId: wallet.id, netDelta: signedPersonalAmount(input.type, input.amount) }],
            debit: { walletId: wallet.id, amount: input.amount, transactionId: txId, date: input.date },
          })
        : null;

    const entry = buildEntryView({
      id: txId,
      wallet,
      type: input.type,
      amount: input.amount,
      categoryId: null,
      assetId: input.assetId,
      quantity: input.quantity,
      transferId: null,
      counterpartWalletId: null,
      date: input.date,
      time: input.time ?? null,
      note: input.note ?? null,
      tags: tagPlan.tags.map((t) => t.name),
      excludeFromReports: false,
      source,
      externalRef,
      createdAt: now,
      ...(cashWallet ? { cashWalletId: cashWallet.id } : {}),
    });

    let linkedSpec: LinkedMoveSpec | null = null;
    const entries: EntryView[] = [entry];
    if (cashWallet) {
      const direction = input.type === 'buy' ? 'to_parent' : 'from_parent';
      const ids = { transferId: newId(), outId: newId(), inId: newId() };
      linkedSpec = {
        parentId: txId,
        parentCreatedAt: now,
        direction,
        parentWallet: wallet,
        cashWallet,
        amount: input.amount,
        date: input.date,
        time: input.time ?? null,
        ids,
      };
      entries.push(
        ...buildLinkedLegViews({
          ids,
          direction,
          parentWallet: wallet,
          cashWallet,
          amount: input.amount,
          date: input.date,
          time: input.time ?? null,
          parentCreatedAt: now,
          linkedEntry: {
            id: txId,
            walletId: wallet.id,
            type: input.type,
            assetId: input.assetId,
          },
        }),
      );
    }

    const activityStmts = buildWriteActivityStmts(db, userId, [entry], opts, {
      wallets: new Map([[wallet.id, wallet.name]]),
      asset: asset.name,
    });

    const items = (v: SQL): BatchItem<'sqlite'>[] => [
      ...(cash?.before ?? []),
      ...tagPlan.insertStmts,
      db.insert(personalTransactions).values({
        id: txId,
        userId,
        walletId: wallet.id,
        type: input.type,
        amount: input.amount,
        categoryId: null,
        transferId: null,
        assetId: input.assetId,
        quantity: input.quantity,
        date: input.date,
        time: input.time ?? null,
        note: input.note ?? null,
        excludeFromReports: 0,
        source,
        externalRef,
        createdAt: now,
        updatedAt: now,
        syncVersion: entrySyncVersion(v, userId, untrackedDebit),
      }) as unknown as BatchItem<'sqlite'>,
      ...tagPlan.tags.map(
        (t) =>
          db.insert(personalTransactionTags).values({
            transactionId: txId,
            tagId: t.id,
          }) as unknown as BatchItem<'sqlite'>,
      ),
      ...(linkedSpec ? linkedMoveStmts(db, userId, null, linkedSpec, v, now) : []),
      ...walletBalanceDeltaStmts(
        db,
        userId,
        [
          {
            walletId: wallet.id,
            netDelta: signedPersonalAmount(input.type, input.amount),
            countDelta: 1,
            needsReplay: true,
          },
        ],
        now,
      ),
      ...assetCountDeltaStmts(db, userId, [{ assetId: input.assetId, delta: 1 }]),
      ...(cash?.after ?? []),
      ...activityStmts,
    ];

    return { items, entries };
  }

  if (input.type === 'expense' || input.type === 'income') {
    const wallets = await loadWalletsMap(db, userId, [input.walletId]);
    const wallet = wallets.get(input.walletId)!;

    // From the entry page a saving wallet takes term deposits (POST /me/personal/deposits) and loan payments,
    // no other expense. Other writers still record expenses there.
    if (input.type === 'expense' && wallet.kind === 'saving' && opts.rejectSavingExpense && !input.loanAllocation) {
      throw new ApiError('VALIDATION', 422, 'Saving wallets only take deposits');
    }

    if (!isValidAmount(input.amount, wallet.currency)) {
      throw new ApiError('VALIDATION', 422, 'Invalid amount');
    }

    const fx = input.fx ? { ...input.fx, rate: roundSig8(input.fx.rate) } : null;
    if (fx) {
      assertEntryFx(fx, input.amount, wallet.currency);
    }

    const allowHidden = false;
    const category = await requireCategory(db, userId, input.categoryId, input.type, allowHidden);

    const tagPlan = await planTags(db, userId, input.tags ?? [], now);
    const txId = newId();
    const loan = input.loanAllocation ? await prepareLoanExpenseChange(db, userId, now, {
      transactionId: txId,
      expense: { type: input.type, currency: wallet.currency, amount: input.amount, date: input.date, hasFx: Boolean(fx) },
      allocation: input.loanAllocation,
      expectedVersion: await personalWriteVersion(db, userId),
      requestId: input.requestId,
    }) : undefined;
    const loanPayment = loan?.funding ?? opts.loanReservationPayment;
    const untrackedDebit = input.type === 'expense' && !wallet.hasReservationMovements &&
      !opts.reservations?.reservationReleases?.length && !loanPayment;
    const cash = input.type === 'expense' && !untrackedDebit ? await prepareEntryReservationWrite(db, userId, now, {
      deltas: [{ walletId: wallet.id, netDelta: signedPersonalAmount(input.type, input.amount) }],
      debit: input.type === 'expense' ? {
        walletId: wallet.id, amount: input.amount, transactionId: txId, date: input.date,
        funding: opts.reservations?.reservationReleases,
        loanPayment,
      } : undefined,
    }) : null;

    const entry = buildEntryView({
      id: txId,
      wallet,
      type: input.type,
      amount: input.amount,
      categoryId: input.categoryId,
      transferId: null,
      counterpartWalletId: null,
      date: input.date,
      time: input.time ?? null,
      note: input.note ?? null,
      tags: tagPlan.tags.map((t) => t.name),
      excludeFromReports: Boolean(input.excludeFromReports),
      source,
      externalRef,
      createdAt: now,
      ...(fx ? { fx } : {}),
    });

    const activityStmts = buildWriteActivityStmts(db, userId, [entry], opts, {
      wallets: new Map([[wallet.id, wallet.name]]),
      category: category.name,
    });

    const items = (v: SQL): BatchItem<'sqlite'>[] => [
      ...(loan?.before ?? []),
      ...(cash?.before ?? []),
      ...tagPlan.insertStmts,
      db.insert(personalTransactions).values({
        id: txId,
        userId,
        walletId: wallet.id,
        type: input.type,
        amount: input.amount,
        categoryId: input.categoryId,
        transferId: null,
        date: input.date,
        time: input.time ?? null,
        note: input.note ?? null,
        excludeFromReports: input.excludeFromReports ? 1 : 0,
        source,
        externalRef,
        createdAt: now,
        updatedAt: now,
        syncVersion: entrySyncVersion(v, userId, untrackedDebit),
      }) as unknown as BatchItem<'sqlite'>,
      ...(fx ? [fxInsertStmt(db, userId, txId, fx, now)] : []),
      ...tagPlan.tags.map(
        (t) =>
          db.insert(personalTransactionTags).values({
            transactionId: txId,
            tagId: t.id,
          }) as unknown as BatchItem<'sqlite'>,
      ),
      ...walletBalanceDeltaStmts(
        db,
        userId,
        [
          {
            walletId: wallet.id,
            netDelta: signedPersonalAmount(input.type, input.amount),
            countDelta: 1,
            needsReplay: walletNeedsReplay(wallet),
          },
        ],
        now,
      ),
      ...(cash?.after ?? []),
    ];

    return {
      items: (v) => [...items(v), ...(loan?.after ?? []), ...activityStmts],
      entries: [loan?.view ? { ...entry, loanAllocation: loan.view } : entry],
    };
  }

  if (input.type !== 'transfer') {
    throw new ApiError('NOT_IMPLEMENTED', 501, 'Not implemented');
  }

  if (input.fromWalletId === input.toWalletId) {
    throw new ApiError('VALIDATION', 422, 'Transfer wallets must differ');
  }

  const wallets = await loadWalletsMap(db, userId, [input.fromWalletId, input.toWalletId]);
  const fromWallet = wallets.get(input.fromWalletId)!;
  const toWallet = wallets.get(input.toWalletId)!;

  const amountReceived = resolveTransferAmounts(
    input.amountSent,
    input.amountReceived,
    fromWallet.currency,
    toWallet.currency,
  );

  const tagPlan = await planTags(db, userId, input.tags ?? [], now);
  const transferId = newId();
  const outId = newId();
  const inId = newId();
  const untrackedDebit = !fromWallet.hasReservationMovements && !opts.reservations?.reservationTransfers?.length;
  const cash = !untrackedDebit ? await prepareEntryReservationWrite(db, userId, now, {
    deltas: [
      { walletId: fromWallet.id, netDelta: -input.amountSent },
      { walletId: toWallet.id, netDelta: amountReceived },
    ],
    debit: {
      walletId: fromWallet.id, toWalletId: toWallet.id, amount: input.amountSent, transactionId: outId,
      date: input.date, funding: opts.reservations?.reservationTransfers,
    },
  }) : null;
  const excludeFromReports = input.excludeFromReports ?? true;
  const excludeInt = excludeFromReports ? 1 : 0;
  const outExternalRef = externalRef;
  const inExternalRef = externalRef !== null ? `${externalRef}:in` : null;

  const tagNames = tagPlan.tags.map((t) => t.name);
  const outEntry = buildEntryView({
    id: outId,
    wallet: fromWallet,
    type: 'transfer_out',
    amount: input.amountSent,
    categoryId: null,
    transferId,
    counterpartWalletId: toWallet.id,
    date: input.date,
    time: input.time ?? null,
    note: input.note ?? null,
    tags: tagNames,
    excludeFromReports,
    source,
    externalRef: outExternalRef,
    createdAt: now,
  });
  const inEntry = buildEntryView({
    id: inId,
    wallet: toWallet,
    type: 'transfer_in',
    amount: amountReceived,
    categoryId: null,
    transferId,
    counterpartWalletId: fromWallet.id,
    date: input.date,
    time: input.time ?? null,
    note: input.note ?? null,
    tags: tagNames,
    excludeFromReports,
    source,
    externalRef: inExternalRef,
    createdAt: now,
  });

  const activityStmts = buildWriteActivityStmts(db, userId, [outEntry, inEntry], opts, {
    wallets: new Map([
      [fromWallet.id, fromWallet.name],
      [toWallet.id, toWallet.name],
    ]),
  });

  const items = (v: SQL): BatchItem<'sqlite'>[] => [
    ...(cash?.before ?? []),
    ...tagPlan.insertStmts,
    db.insert(personalTransactions).values({
      id: outId,
      userId,
      walletId: fromWallet.id,
      type: 'transfer_out',
      amount: input.amountSent,
      categoryId: null,
      transferId,
      date: input.date,
      time: input.time ?? null,
      note: input.note ?? null,
      excludeFromReports: excludeInt,
      source,
      externalRef: outExternalRef,
      createdAt: now,
      updatedAt: now,
      syncVersion: entrySyncVersion(v, userId, untrackedDebit),
    }) as unknown as BatchItem<'sqlite'>,
    db.insert(personalTransactions).values({
      id: inId,
      userId,
      walletId: toWallet.id,
      type: 'transfer_in',
      amount: amountReceived,
      categoryId: null,
      transferId,
      date: input.date,
      time: input.time ?? null,
      note: input.note ?? null,
      excludeFromReports: excludeInt,
      source,
      externalRef: inExternalRef,
      createdAt: now,
      updatedAt: now,
      syncVersion: v,
    }) as unknown as BatchItem<'sqlite'>,
    ...tagPlan.tags.map(
      (t) =>
        db.insert(personalTransactionTags).values({
          transactionId: outId,
          tagId: t.id,
        }) as unknown as BatchItem<'sqlite'>,
    ),
    ...tagPlan.tags.map(
      (t) =>
        db.insert(personalTransactionTags).values({
          transactionId: inId,
          tagId: t.id,
        }) as unknown as BatchItem<'sqlite'>,
    ),
    ...walletBalanceDeltaStmts(
      db,
      userId,
      [
        {
          walletId: fromWallet.id,
          netDelta: -input.amountSent,
          countDelta: 1,
          needsReplay: walletNeedsReplay(fromWallet),
        },
        {
          walletId: toWallet.id,
          netDelta: amountReceived,
          countDelta: 1,
          needsReplay: walletNeedsReplay(toWallet),
        },
      ],
      now,
    ),
    ...(fromWallet.currency !== 'VND' || toWallet.currency !== 'VND'
      ? [markAllNonVndOrInvestmentReplayStmt(db, userId, now)]
      : []),
    ...(cash?.after ?? []),
    ...activityStmts,
  ];

  return { items, entries: [outEntry, inEntry] };
}

/** prepare + commitPersonalWrite in one call. */
export async function writeEntry(
  db: Db,
  userId: string,
  input: EntryInput,
  opts: EntryWriteOptions,
): Promise<EntryView[]> {
  const requestId = 'requestId' in input ? input.requestId : undefined;
  return commitEntryResult(db, userId, requestId, ['entry', 'create', input, opts.reservations], opts.now, async () => {
    const { items, entries } = await prepareEntryWrite(db, userId, input, opts);
    return { items, result: entries };
  });
}
