import { Hono } from 'hono';
import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalPlannedItems,
  personalRecurringRules,
  personalTags,
  personalTransactionFx,
  personalTransactions,
  personalTransactionTags,
  personalWallets,
  personalWalletSettings,
} from '@cc/api-db/schema';
import { personalActivityStmt } from '@cc/api-db/personalActivity';
import { clearDeletions } from '@cc/api-db/personalSync';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  entryChanges,
  isBeforeStart,
  isValidAmount,
  isValidQuantity,
  roundSig8,
  vnDate,
  type CalcEntry,
  type CurrencyCode,
  type EntryFx,
  type EntryInput,
  type EntryReservationInput,
  type EntryView,
  type EntriesResponse,
  type PersonalEntryType,
  type WalletKind,
} from '@cc/core';
import { snapshotBeforeAfter, snapshotEntries } from './activityLog';
import { prepareTransactionDelete, type DeleteTransactionOptions } from './entryDelete';
import { assertEntryFx, fxInsertStmt, loadEntryFxMap, parseEntryFx } from './entryFx';
import { parseEntryInput, parseEntryRequestId, parseNote, parseTags } from './entryInput';
import { commitEntryResult } from './entryReceipt';
import {
  assertNotManualDraw, clearExpenseUndo, loadExpenseUndo, loadLegacyLoanExpense, loadLinkedLoanExpense,
  loanExpenseView, prepareLoanExpenseChange, readLoanExpense, saveExpenseUndo,
} from './loanExpense';
import { loanAmount, prepareLoanExpenseSnapshot } from './loanHistory';
import {
  assetCountDeltaStmts,
  markAllNonVndOrInvestmentReplayStmt,
  signedPersonalAmount,
  walletBalanceDeltaStmts,
} from './balanceCache';
import {
  assertNoOversell,
  buildEntryView,
  loadWalletsMap,
  loadWalletTrades,
  planTags,
  requireAsset,
  requireCategory,
  resolveTransferAmounts,
  walletNeedsReplay,
  writeEntry,
} from './entryWrite';
import { optionalTime, parseJson, requireDate } from './validate';
import { maybeSuggestRule } from './planned';
import { maybeQueueAllocSuggestion } from './allocationRun';
import { assertNotLinkedDepositTx } from './termDeposits';
import {
  loadEntryReservationFunding, parseEntryReservations, prepareEntryReservationWrite, reservationWriteVersion,
} from './reservations';

async function loadWalletFlagsMap(
  db: Db,
  userId: string,
  walletIds: string[],
): Promise<Map<string, { currency: CurrencyCode; kind: WalletKind }>> {
  const uniqueIds = [...new Set(walletIds)];
  if (uniqueIds.length === 0) return new Map();
  const rows = await db
    .select({
      id: personalWallets.id,
      currency: personalWallets.currency,
      kind: personalWalletSettings.kind,
    })
    .from(personalWallets)
    .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
    .where(and(eq(personalWallets.userId, userId), inArray(personalWallets.id, uniqueIds)))
    .all();

  return new Map(
    rows.map((r) => [
      r.id,
      { currency: r.currency as CurrencyCode, kind: (r.kind ?? 'everyday') as WalletKind },
    ]),
  );
}

interface ParsedRestoreItem {
  id: string;
  walletId: string;
  type: PersonalEntryType;
  amount: number;
  categoryId: string | null;
  assetId: string | null;
  quantity: number | null;
  transferId: string | null;
  date: string;
  time: string | null;
  note: string | null;
  tags: string[];
  excludeFromReports: boolean;
  createdAt: string;
  fx: EntryFx | null;
}

interface ExpenseUndoSnapshot {
  entry: ParsedRestoreItem;
  funding: Awaited<ReturnType<typeof loadEntryReservationFunding>>;
  loan: Awaited<ReturnType<typeof prepareLoanExpenseChange>>['removed'];
  source: string;
  externalRef: string | null;
}

function sameTagSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b.map((t) => t.toLowerCase()));
  return a.every((t) => setB.has(t.toLowerCase()));
}

function parseRestoreItem(raw: unknown): ParsedRestoreItem {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError('VALIDATION', 422, 'Invalid entry');
  }
  const e = raw as Record<string, unknown>;
  if (typeof e.id !== 'string' || e.id.trim().length === 0) {
    throw new ApiError('VALIDATION', 422, 'Invalid id');
  }
  if (typeof e.walletId !== 'string' || e.walletId.trim().length === 0) {
    throw new ApiError('VALIDATION', 422, 'Invalid walletId');
  }
  if (
    e.type !== 'expense' &&
    e.type !== 'income' &&
    e.type !== 'transfer_out' &&
    e.type !== 'transfer_in' &&
    e.type !== 'buy' &&
    e.type !== 'sell'
  ) {
    throw new ApiError('VALIDATION', 422, 'Invalid type');
  }
  if (typeof e.amount !== 'number' || !Number.isSafeInteger(e.amount) || e.amount <= 0) {
    throw new ApiError('VALIDATION', 422, 'Invalid amount');
  }

  let categoryId: string | null = null;
  if (e.type === 'expense' || e.type === 'income') {
    if (typeof e.categoryId !== 'string' || e.categoryId.trim().length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid categoryId');
    }
    categoryId = e.categoryId;
  } else if (e.categoryId !== undefined && e.categoryId !== null) {
    throw new ApiError('VALIDATION', 422, 'Entry cannot have categoryId');
  }

  let assetId: string | null = null;
  let quantity: number | null = null;
  if (e.type === 'buy' || e.type === 'sell') {
    if (typeof e.assetId !== 'string' || e.assetId.trim().length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid assetId');
    }
    if (typeof e.quantity !== 'number' || !isValidQuantity(e.quantity)) {
      throw new ApiError('VALIDATION', 422, 'Invalid quantity');
    }
    assetId = e.assetId;
    quantity = e.quantity;
  } else {
    if (e.assetId !== undefined && e.assetId !== null) {
      throw new ApiError('VALIDATION', 422, 'Non-trade cannot have assetId');
    }
    if (e.quantity !== undefined && e.quantity !== null) {
      throw new ApiError('VALIDATION', 422, 'Non-trade cannot have quantity');
    }
  }

  let transferId: string | null = null;
  if (e.type === 'transfer_out' || e.type === 'transfer_in') {
    if (typeof e.transferId !== 'string' || e.transferId.trim().length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid transferId');
    }
    transferId = e.transferId;
  } else if (e.transferId !== undefined && e.transferId !== null) {
    throw new ApiError('VALIDATION', 422, 'Non-transfer cannot have transferId');
  }

  const date = requireDate(e.date);
  const time = optionalTime(e.time);
  const note = parseNote(e.note);
  const tags = parseTags(e.tags);

  if (e.excludeFromReports !== undefined && typeof e.excludeFromReports !== 'boolean') {
    throw new ApiError('VALIDATION', 422, 'Invalid excludeFromReports');
  }
  const excludeFromReports =
    e.type === 'buy' || e.type === 'sell'
      ? false
      : (e.excludeFromReports ?? (e.type === 'transfer_out' || e.type === 'transfer_in'));

  if (typeof e.createdAt !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid createdAt');
  }
  const parsedMs = Date.parse(e.createdAt);
  if (Number.isNaN(parsedMs) || new Date(parsedMs).toISOString() !== e.createdAt) {
    throw new ApiError('VALIDATION', 422, 'Invalid createdAt');
  }
  const createdAt = e.createdAt;

  let fx: EntryFx | null = null;
  if (e.type === 'expense' || e.type === 'income') {
    fx = parseEntryFx(e.fx);
  } else if (e.fx !== undefined && e.fx !== null) {
    throw new ApiError('VALIDATION', 422, 'Invalid fx');
  }

  return {
    id: e.id,
    walletId: e.walletId,
    type: e.type,
    amount: e.amount,
    categoryId,
    assetId,
    quantity,
    transferId,
    date,
    time,
    note,
    tags,
    excludeFromReports,
    createdAt,
    fx,
  };
}

export function entryRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/personal/transactions/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);

    const row = await db
      .select({
        id: personalTransactions.id,
        walletId: personalTransactions.walletId,
        type: personalTransactions.type,
        amount: personalTransactions.amount,
        categoryId: personalTransactions.categoryId,
        assetId: personalTransactions.assetId,
        quantity: personalTransactions.quantity,
        transferId: personalTransactions.transferId,
        counterpartWalletId: sql<string | null>`(SELECT pt2.wallet_id FROM personal_transactions pt2 WHERE pt2.transfer_id = personal_transactions.transfer_id AND pt2.id <> personal_transactions.id LIMIT 1)`,
        fundingTransactionId: sql<string>`coalesce(
          (SELECT pt2.id FROM personal_transactions pt2 WHERE pt2.user_id = personal_transactions.user_id
            AND pt2.transfer_id = personal_transactions.transfer_id AND pt2.type = 'transfer_out' LIMIT 1),
          personal_transactions.id
        )`,
        date: personalTransactions.date,
        time: personalTransactions.time,
        note: personalTransactions.note,
        excludeFromReports: personalTransactions.excludeFromReports,
        source: personalTransactions.source,
        externalRef: personalTransactions.externalRef,
        createdAt: personalTransactions.createdAt,
      })
      .from(personalTransactions)
      .where(and(eq(personalTransactions.id, id), eq(personalTransactions.userId, user.id)))
      .get();

    if (!row) {
      throw new ApiError('NOT_FOUND', 404, 'Transaction not found');
    }

    const [wallet, tagRows, fxByTx, funding, loanAllocation] = await Promise.all([
      db
        .select({
          id: personalWallets.id,
          currency: personalWallets.currency,
          startDate: personalWallets.startDate,
        })
        .from(personalWallets)
        .where(and(eq(personalWallets.id, row.walletId), eq(personalWallets.userId, user.id)))
        .get(),
      db
        .select({ name: personalTags.name })
        .from(personalTransactionTags)
        .innerJoin(personalTags, eq(personalTags.id, personalTransactionTags.tagId))
        .where(eq(personalTransactionTags.transactionId, row.id))
        .orderBy(sql`${personalTransactionTags}.rowid asc`)
        .all(),
      loadEntryFxMap(db, [row.id]),
      loadEntryReservationFunding(db, user.id, row.fundingTransactionId),
      row.type === 'expense' ? readLoanExpense(db, user.id, row.id) : undefined,
    ]);

    if (!wallet) {
      throw new ApiError('NOT_FOUND', 404, 'Transaction not found');
    }

    const entrySource: EntryView['source'] =
      row.source === 'recurring' ? 'recurring' : 'manual';
    const ruleId =
      entrySource === 'recurring' && row.externalRef
        ? row.externalRef.split(':')[0] || null
        : null;
    const fx = fxByTx.get(row.id);

    const entry: EntryView = {
      id: row.id,
      walletId: row.walletId,
      type: row.type as PersonalEntryType,
      amount: row.amount,
      currency: wallet.currency as CurrencyCode,
      categoryId: row.categoryId ?? null,
      assetId: row.assetId ?? null,
      quantity: row.quantity ?? null,
      transferId: row.transferId ?? null,
      counterpartWalletId: row.counterpartWalletId ?? null,
      date: row.date,
      time: row.time ?? null,
      note: row.note ?? null,
      tags: tagRows.map((t) => t.name),
      excludeFromReports: Boolean(row.excludeFromReports),
      source: entrySource,
      ...(ruleId ? { ruleId } : {}),
      ...(fx ? { fx } : {}),
      beforeStart: isBeforeStart({ date: row.date }, { startDate: wallet.startDate }),
      createdAt: row.createdAt,
    };

    return c.json({ entry: { ...entry, ...funding, ...(loanAllocation ? { loanAllocation } : {}) } }, 200);
  });

  app.post('/me/personal/transactions', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const rawBody = await parseJson(c);
    const input = parseEntryInput(rawBody, true);
    const db = getDb(c.env);
    const now = nowIso();
    const entries = await writeEntry(db, user.id, input, {
      source: 'manual',
      externalRef: null,
      now,
      rejectSavingExpense: true,
      reservations: parseEntryReservations(rawBody, input.type),
      activity: { origin: 'manual', device: c.get('deviceHash') ?? null },
    });
    const entry = entries[0];
    if (entry && (entry.type === 'expense' || entry.type === 'income')) {
      try {
        await maybeSuggestRule(db, user.id, entry, vnDate(new Date(now)));
      } catch (err) {
        console.error('maybeSuggestRule failed', err);
      }
    }
    if (entry && entry.type === 'income') {
      try {
        await maybeQueueAllocSuggestion(db, user.id, entry, vnDate(new Date(now)));
      } catch (err) {
        console.error('maybeQueueAllocSuggestion failed', err);
      }
    }
    return c.json({ entries }, 201);
  });

  app.patch('/me/personal/transactions/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const rawBody = await parseJson(c);
    const db = getDb(c.env);
    const input = parseEntryInput(rawBody, true);
    const reservations = parseEntryReservations(rawBody, input.type);
    const now = nowIso();
    const requestId = 'requestId' in input ? input.requestId : undefined;
    const device = c.get('deviceHash') ?? null;
    const result = await commitEntryResult(db, user.id, requestId, ['entry', 'edit', id, input, reservations], now,
      () => prepareEdit(db, user, id, input, reservations, now, device, requestId),
    );
    return c.json(result, 200);
  });

  async function prepareEdit(
    db: Db, user: { id: string }, id: string,
    input: EntryInput, reservations: EntryReservationInput, now: string, device: string | null, requestId?: string,
  ) {
    const expectedVersion = await reservationWriteVersion(db, user.id);
    await assertNotLinkedDepositTx(db, user.id, id);
    await assertNotManualDraw(db, user.id, id);

    const target = await db
      .select({
        id: personalTransactions.id,
        walletId: personalTransactions.walletId,
        type: personalTransactions.type,
        amount: personalTransactions.amount,
        date: personalTransactions.date,
        time: personalTransactions.time,
        note: personalTransactions.note,
        categoryId: personalTransactions.categoryId,
        assetId: personalTransactions.assetId,
        quantity: personalTransactions.quantity,
        transferId: personalTransactions.transferId,
        source: personalTransactions.source,
        externalRef: personalTransactions.externalRef,
        createdAt: personalTransactions.createdAt,
      })
      .from(personalTransactions)
      .where(and(eq(personalTransactions.id, id), eq(personalTransactions.userId, user.id)))
      .get();

    if (!target) {
      throw new ApiError('NOT_FOUND', 404, 'Transaction not found');
    }

    // R14: editing a recurring transaction confirms its rule and resolves any open check-in
    const recurringRuleId =
      target.source === 'recurring' && target.externalRef && target.externalRef.includes(':')
        ? target.externalRef.slice(0, target.externalRef.indexOf(':'))
        : null;
    const r14Stmts: BatchItem<'sqlite'>[] = recurringRuleId
      ? [
          db
            .update(personalRecurringRules)
            .set({ lastConfirmedOn: vnDate(new Date()), updatedAt: now })
            .where(
              and(
                eq(personalRecurringRules.id, recurringRuleId),
                eq(personalRecurringRules.userId, user.id),
              ),
            ) as unknown as BatchItem<'sqlite'>,
          db
            .update(personalPlannedItems)
            .set({ status: 'confirmed', resolvedAt: now })
            .where(
              and(
                eq(personalPlannedItems.userId, user.id),
                eq(personalPlannedItems.ruleId, recurringRuleId),
                eq(personalPlannedItems.kind, 'recurring_checkin'),
                eq(personalPlannedItems.status, 'waiting'),
              ),
            ) as unknown as BatchItem<'sqlite'>,
        ]
      : [];

    const targetIsTransfer = target.type === 'transfer_out' || target.type === 'transfer_in';
    const inputIsTransfer = input.type === 'transfer';
    if (targetIsTransfer !== inputIsTransfer) {
      throw new ApiError('VALIDATION', 422, 'Cannot change between transfer and non-transfer');
    }

    const targetIsTrade = target.type === 'buy' || target.type === 'sell';
    const inputIsTrade = input.type === 'buy' || input.type === 'sell';
    if (targetIsTrade !== inputIsTrade) {
      throw new ApiError('VALIDATION', 422, 'Cannot change between trade and non-trade');
    }

    if (input.type === 'buy' || input.type === 'sell') {
      const wallets = await loadWalletsMap(db, user.id, [target.walletId, input.walletId]);
      const oldWallet = wallets.get(target.walletId)!;
      const newWallet = wallets.get(input.walletId)!;

      if (newWallet.kind !== 'investment') {
        throw new ApiError('VALIDATION', 422, 'Wallet must be an investment wallet');
      }
      if (!isValidAmount(input.amount, newWallet.currency)) {
        throw new ApiError('VALIDATION', 422, 'Invalid amount');
      }

      const allowHidden = target.assetId === input.assetId;
      await requireAsset(db, user.id, input.assetId, allowHidden);

      const updatedEntry: CalcEntry = {
        id: target.id,
        walletId: newWallet.id,
        type: input.type,
        amount: input.amount,
        date: input.date,
        time: input.time ?? null,
        createdAt: target.createdAt,
        transferId: null,
        excludeFromReports: false,
        assetId: input.assetId,
        quantity: input.quantity,
      };

      if (oldWallet.id === newWallet.id) {
        const trades = await loadWalletTrades(db, user.id, newWallet.id);
        const nextTrades = trades.map((t) => (t.id === target.id ? updatedEntry : t));
        assertNoOversell(newWallet, nextTrades);
      } else {
        const oldTrades = await loadWalletTrades(db, user.id, oldWallet.id);
        assertNoOversell(
          oldWallet,
          oldTrades.filter((t) => t.id !== target.id),
        );
        const newTrades = await loadWalletTrades(db, user.id, newWallet.id);
        assertNoOversell(newWallet, [...newTrades, updatedEntry]);
      }

      const { tags: resolvedTags, insertStmts: tagStmts } = await planTags(db, user.id, input.tags ?? [], now);

      const cash = await prepareEntryReservationWrite(db, user.id, now, {
        expectedVersion,
        deltas: [
          { walletId: oldWallet.id, netDelta: -signedPersonalAmount(target.type as PersonalEntryType, target.amount) },
          { walletId: newWallet.id, netDelta: signedPersonalAmount(input.type, input.amount) },
        ],
        reverseTransactionIds: [target.id],
        debit: input.type === 'buy' ? { walletId: newWallet.id, amount: input.amount, transactionId: target.id, date: input.date } : undefined,
      });
      const entry = buildEntryView({
        id: target.id,
        wallet: newWallet,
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
        tags: resolvedTags.map((t) => t.name),
        excludeFromReports: false,
        createdAt: target.createdAt,
      });

      const { before, after } = await snapshotBeforeAfter(
        db,
        user.id,
        [
          {
            id: target.id,
            walletId: target.walletId,
            type: target.type as PersonalEntryType,
            amount: target.amount,
            currency: oldWallet.currency,
            categoryId: null,
            assetId: target.assetId ?? null,
            quantity: target.quantity ?? null,
            transferId: null,
            counterpartWalletId: null,
            date: target.date,
            time: target.time ?? null,
            note: target.note ?? null,
            tags: [],
          },
        ],
        [entry],
        { loadBeforeTagsForTxId: target.id },
      );
      const changes = entryChanges(before, after);
      const activityStmts: BatchItem<'sqlite'>[] =
        changes.length > 0
          ? [
              personalActivityStmt(db, {
                userId: user.id,
                action: 'entry_edited',
                origin: 'manual',
                transactionId: target.id,
                details: { entry: after, changes },
                device,
                now,
              }),
            ]
          : [];

      const items = (v: SQL): BatchItem<'sqlite'>[] => [
        ...cash.before,
        ...tagStmts,
        db
          .update(personalTransactions)
          .set({
            walletId: newWallet.id,
            type: input.type,
            amount: input.amount,
            categoryId: null,
            assetId: input.assetId,
            quantity: input.quantity,
            date: input.date,
            time: input.time ?? null,
            note: input.note ?? null,
            excludeFromReports: 0,
            syncVersion: v,
            updatedAt: now,
          })
          .where(and(eq(personalTransactions.id, target.id), eq(personalTransactions.userId, user.id))),
        db
          .delete(personalTransactionTags)
          .where(eq(personalTransactionTags.transactionId, target.id)),
        ...resolvedTags.map((t) =>
          db.insert(personalTransactionTags).values({
            transactionId: target.id,
            tagId: t.id,
          }),
        ),
        ...walletBalanceDeltaStmts(
          db,
          user.id,
          [
            {
              walletId: oldWallet.id,
              netDelta: -signedPersonalAmount(target.type as PersonalEntryType, target.amount),
              countDelta: -1,
              needsReplay: true,
            },
            {
              walletId: newWallet.id,
              netDelta: signedPersonalAmount(input.type, input.amount),
              countDelta: 1,
              needsReplay: true,
            },
          ],
          now,
        ),
        ...assetCountDeltaStmts(db, user.id, [
          ...(target.assetId ? [{ assetId: target.assetId, delta: -1 }] : []),
          { assetId: input.assetId, delta: 1 },
        ]),
        ...r14Stmts,
        ...cash.after,
        ...activityStmts,
      ];

      return { items, result: { entries: [entry] } };
    }

    if (input.type === 'expense' || input.type === 'income') {
      const wallets = await loadWalletsMap(db, user.id, [input.walletId]);
      const wallet = wallets.get(input.walletId)!;

      // A saving wallet takes no new ordinary expense; editing one already there (old rows,
      // loan payments) is still allowed.
      const alreadyExpenseHere = target.type === 'expense' && target.walletId === input.walletId;
      if (input.type === 'expense' && wallet.kind === 'saving' && !alreadyExpenseHere) {
        throw new ApiError('VALIDATION', 422, 'Saving wallets only take deposits');
      }

      if (!isValidAmount(input.amount, wallet.currency)) {
        throw new ApiError('VALIDATION', 422, 'Invalid amount');
      }

      const fx = input.fx ? { ...input.fx, rate: roundSig8(input.fx.rate) } : null;
      if (fx) {
        assertEntryFx(fx, input.amount, wallet.currency);
      }

      const allowHidden = target.categoryId === input.categoryId;
      await requireCategory(db, user.id, input.categoryId, input.type, allowHidden);

      const existingTags = input.tags === undefined ? await db.select({ id: personalTags.id, name: personalTags.name })
        .from(personalTransactionTags)
        .innerJoin(personalTags, eq(personalTags.id, personalTransactionTags.tagId))
        .where(eq(personalTransactionTags.transactionId, target.id))
        .orderBy(sql`${personalTransactionTags}.rowid asc`) : undefined;
      const { tags: resolvedTags, insertStmts: tagStmts } = existingTags
        ? { tags: existingTags, insertStmts: [] }
        : await planTags(db, user.id, input.tags ?? [], now);
      const oldFlagsMap =
        target.walletId !== wallet.id
          ? await loadWalletFlagsMap(db, user.id, [target.walletId])
          : null;
      const oldWalletNeedsReplay = oldFlagsMap
        ? walletNeedsReplay(oldFlagsMap.get(target.walletId)!)
        : walletNeedsReplay(wallet);

      const debitUnchanged = target.walletId === wallet.id && target.type === input.type &&
        target.amount === input.amount && target.date === input.date;
      const [existing, legacy] = target.type === 'expense' ? await Promise.all([
        loadLinkedLoanExpense(db, user.id, id), loadLegacyLoanExpense(db, user.id, id),
      ]) : [];
      if ((existing || legacy?.manualLoanId) && input.loanAllocation === undefined && (!debitUnchanged || fx)) {
        throw new ApiError('VALIDATION', 422, 'Include a loan allocation when changing a linked expense');
      }
      if (input.loanAllocation && target.type !== 'expense') {
        throw new ApiError('VALIDATION', 422, 'Only existing expenses can be linked to a loan');
      }
      const allocation = input.loanAllocation;
      const originalFunding = target.type === 'expense' && input.type === 'expense' && (existing || allocation)
        ? await loadEntryReservationFunding(db, user.id, target.id) : undefined;
      const originalPayment = originalFunding?.reservationPayments?.[0];
      const carriedPayment = allocation === undefined || allocation?.loanId === existing?.row.loanId
        ? originalPayment : undefined;
      const loan = allocation !== undefined ? await prepareLoanExpenseChange(db, user.id, now, {
        transactionId: target.id,
        expense: { type: input.type, currency: wallet.currency, amount: input.amount, date: input.date, hasFx: Boolean(fx) },
        allocation: allocation && { ...allocation, reservedAmount: allocation.reservedAmount ?? carriedPayment?.amount },
        expectedVersion, requestId, existing, legacy,
        previousLoanRevision: input.previousLoanRevision,
        previousBaselinePrincipal: input.previousBaselinePrincipal,
      }) : undefined;
      const keepFunding = reservations.reservationReleases === undefined &&
        allocation?.reservedAmount === undefined && debitUnchanged && carriedPayment === originalPayment;
      const reservationReleases = reservations.reservationReleases ?? originalFunding?.reservationReleases;
      const loanPayment = allocation?.reservedAmount === undefined ? carriedPayment : loan?.funding;
      const cash = keepFunding ? {
        before: loan ? [] : [prepareLoanExpenseSnapshot(db, user.id, expectedVersion)], after: [],
      } : await prepareEntryReservationWrite(db, user.id, now, {
        expectedVersion,
        deltas: [
          { walletId: target.walletId, netDelta: -signedPersonalAmount(target.type as PersonalEntryType, target.amount) },
          { walletId: wallet.id, netDelta: signedPersonalAmount(input.type, input.amount) },
        ],
        reverseTransactionIds: [target.id],
        debit: input.type === 'expense' ? {
          walletId: wallet.id, amount: input.amount, transactionId: target.id, date: input.date,
          funding: reservationReleases,
          loanPayment,
        } : undefined,
      });
      const entry = buildEntryView({
        id: target.id,
        wallet,
        type: input.type,
        amount: input.amount,
        categoryId: input.categoryId,
        transferId: null,
        counterpartWalletId: null,
        date: input.date,
        time: input.time ?? null,
        note: input.note ?? null,
        tags: resolvedTags.map((t) => t.name),
        excludeFromReports: Boolean(input.excludeFromReports),
        createdAt: target.createdAt,
        ...(fx ? { fx } : {}),
      });

      const oldCurrency = oldFlagsMap ? oldFlagsMap.get(target.walletId)!.currency : wallet.currency;
      const { before, after } = await snapshotBeforeAfter(
        db,
        user.id,
        [
          {
            id: target.id,
            walletId: target.walletId,
            type: target.type as PersonalEntryType,
            amount: target.amount,
            currency: oldCurrency,
            categoryId: target.categoryId ?? null,
            assetId: null,
            quantity: null,
            transferId: null,
            counterpartWalletId: null,
            date: target.date,
            time: target.time ?? null,
            note: target.note ?? null,
            tags: existingTags ? existingTags.map((t) => t.name) : [],
          },
        ],
        [entry],
        existingTags ? undefined : { loadBeforeTagsForTxId: target.id },
      );
      const changes = entryChanges(before, after);
      const activityStmts: BatchItem<'sqlite'>[] =
        changes.length > 0
          ? [
              personalActivityStmt(db, {
                userId: user.id,
                action: 'entry_edited',
                origin: 'manual',
                transactionId: target.id,
                details: { entry: after, changes },
                device,
                now,
              }),
            ]
          : [];

      const items = (v: SQL): BatchItem<'sqlite'>[] => [
        ...(loan?.before ?? []),
        ...cash.before,
        ...tagStmts,
        db
          .update(personalTransactions)
          .set({
            walletId: wallet.id,
            type: input.type,
            amount: input.amount,
            categoryId: input.categoryId,
            date: input.date,
            time: input.time ?? null,
            note: input.note ?? null,
            excludeFromReports: input.excludeFromReports ? 1 : 0,
            syncVersion: v,
            updatedAt: now,
          })
          .where(and(eq(personalTransactions.id, target.id), eq(personalTransactions.userId, user.id))),
        db
          .delete(personalTransactionFx)
          .where(eq(personalTransactionFx.transactionId, target.id)),
        ...(fx ? [fxInsertStmt(db, user.id, target.id, fx, target.createdAt)] : []),
        ...(existingTags ? [] : [
          db.delete(personalTransactionTags).where(eq(personalTransactionTags.transactionId, target.id)),
          ...resolvedTags.map((tag) => db.insert(personalTransactionTags).values({
            transactionId: target.id, tagId: tag.id,
          })),
        ]),
        ...walletBalanceDeltaStmts(
          db,
          user.id,
          [
            {
              walletId: target.walletId,
              netDelta: -signedPersonalAmount(target.type as PersonalEntryType, target.amount),
              countDelta: -1,
              needsReplay: oldWalletNeedsReplay,
            },
            {
              walletId: wallet.id,
              netDelta: signedPersonalAmount(input.type, input.amount),
              countDelta: 1,
              needsReplay: walletNeedsReplay(wallet),
            },
          ],
          now,
        ),
        ...r14Stmts,
        ...cash.after,
        ...(loan?.after ?? []),
        ...activityStmts,
      ];

      const loanAllocation = loan ? loan.view : existing && loanExpenseView(existing.row, existing.revision);
      return { items, result: { entries: [loanAllocation ? { ...entry, loanAllocation } : entry] } };
    }
    if (input.type !== 'transfer') {
      throw new ApiError('NOT_IMPLEMENTED', 501, 'Not implemented');
    }

    if (!target.transferId) {
      throw new ApiError('VALIDATION', 422, 'Missing transferId');
    }

    const pairRows = await db
      .select({
        id: personalTransactions.id,
        walletId: personalTransactions.walletId,
        type: personalTransactions.type,
        amount: personalTransactions.amount,
        createdAt: personalTransactions.createdAt,
      })
      .from(personalTransactions)
      .where(
        and(
          eq(personalTransactions.userId, user.id),
          eq(personalTransactions.transferId, target.transferId),
        ),
      )
      .all();

    const outRow = pairRows.find((r) => r.type === 'transfer_out');
    const inRow = pairRows.find((r) => r.type === 'transfer_in');
    if (!outRow || !inRow) {
      throw new ApiError('NOT_FOUND', 404, 'Transfer pair not found');
    }

    const wallets = await loadWalletsMap(db, user.id, [input.fromWalletId, input.toWalletId]);
    const fromWallet = wallets.get(input.fromWalletId)!;
    const toWallet = wallets.get(input.toWalletId)!;

    const amountReceived = resolveTransferAmounts(
      input.amountSent,
      input.amountReceived,
      fromWallet.currency,
      toWallet.currency,
    );

    const { tags: resolvedTags, insertStmts: tagStmts } = await planTags(db, user.id, input.tags ?? [], now);
    const excludeInt = input.excludeFromReports ? 1 : 0;
    const oldTransferWalletIds = [outRow.walletId, inRow.walletId].filter(
      (wid) => wid !== fromWallet.id && wid !== toWallet.id,
    );
    const oldTransferFlags = await loadWalletFlagsMap(db, user.id, oldTransferWalletIds);
    const getTransferWalletFlags = (wid: string) =>
      wid === fromWallet.id
        ? fromWallet
        : wid === toWallet.id
          ? toWallet
          : oldTransferFlags.get(wid)!;
    const oldOutFlags = getTransferWalletFlags(outRow.walletId);
    const oldInFlags = getTransferWalletFlags(inRow.walletId);
    const touchesNonVnd =
      fromWallet.currency !== 'VND' ||
      toWallet.currency !== 'VND' ||
      oldOutFlags.currency !== 'VND' ||
      oldInFlags.currency !== 'VND';

    const keepFunding = reservations.reservationTransfers === undefined &&
      outRow.walletId === fromWallet.id && inRow.walletId === toWallet.id &&
      outRow.amount === input.amountSent && inRow.amount === amountReceived && target.date === input.date;
    const cash = await prepareEntryReservationWrite(db, user.id, now, {
      expectedVersion,
      deltas: [
        { walletId: outRow.walletId, netDelta: outRow.amount },
        { walletId: inRow.walletId, netDelta: -inRow.amount },
        { walletId: fromWallet.id, netDelta: -input.amountSent },
        { walletId: toWallet.id, netDelta: amountReceived },
      ],
      reverseTransactionIds: keepFunding ? [] : [outRow.id, inRow.id],
      debit: keepFunding ? undefined : {
        walletId: fromWallet.id, toWalletId: toWallet.id, amount: input.amountSent, transactionId: outRow.id,
        date: input.date, funding: reservations.reservationTransfers,
      },
    });
    const tagNames = resolvedTags.map((t) => t.name);
    const outEntry = buildEntryView({
      id: outRow.id,
      wallet: fromWallet,
      type: 'transfer_out',
      amount: input.amountSent,
      categoryId: null,
      transferId: target.transferId,
      counterpartWalletId: toWallet.id,
      date: input.date,
      time: input.time ?? null,
      note: input.note ?? null,
      tags: tagNames,
      excludeFromReports: Boolean(input.excludeFromReports),
      createdAt: outRow.createdAt,
    });
    const inEntry = buildEntryView({
      id: inRow.id,
      wallet: toWallet,
      type: 'transfer_in',
      amount: amountReceived,
      categoryId: null,
      transferId: target.transferId,
      counterpartWalletId: fromWallet.id,
      date: input.date,
      time: input.time ?? null,
      note: input.note ?? null,
      tags: tagNames,
      excludeFromReports: Boolean(input.excludeFromReports),
      createdAt: inRow.createdAt,
    });

    const { before, after } = await snapshotBeforeAfter(
      db,
      user.id,
      [
        {
          id: outRow.id,
          walletId: outRow.walletId,
          type: 'transfer_out',
          amount: outRow.amount,
          currency: oldOutFlags.currency,
          categoryId: null,
          assetId: null,
          quantity: null,
          transferId: target.transferId,
          counterpartWalletId: inRow.walletId,
          date: target.date,
          time: target.time ?? null,
          note: target.note ?? null,
          tags: [],
        },
        {
          id: inRow.id,
          walletId: inRow.walletId,
          type: 'transfer_in',
          amount: inRow.amount,
          currency: oldInFlags.currency,
          categoryId: null,
          assetId: null,
          quantity: null,
          transferId: target.transferId,
          counterpartWalletId: outRow.walletId,
          date: target.date,
          time: target.time ?? null,
          note: target.note ?? null,
          tags: [],
        },
      ],
      [outEntry, inEntry],
      { loadBeforeTagsForTxId: outRow.id },
    );
    const changes = entryChanges(before, after);
    const activityStmts: BatchItem<'sqlite'>[] =
      changes.length > 0
        ? [
            personalActivityStmt(db, {
              userId: user.id,
              action: 'entry_edited',
              origin: 'manual',
              transactionId: outRow.id,
              details: { entry: after, changes },
              device,
              now,
            }),
          ]
        : [];

    const items = (v: SQL): BatchItem<'sqlite'>[] => [
      ...cash.before,
      ...tagStmts,
      db
        .update(personalTransactions)
        .set({
          walletId: fromWallet.id,
          amount: input.amountSent,
          date: input.date,
          time: input.time ?? null,
          note: input.note ?? null,
          excludeFromReports: excludeInt,
          syncVersion: v,
          updatedAt: now,
        })
        .where(and(eq(personalTransactions.id, outRow.id), eq(personalTransactions.userId, user.id))),
      db
        .update(personalTransactions)
        .set({
          walletId: toWallet.id,
          amount: amountReceived,
          date: input.date,
          time: input.time ?? null,
          note: input.note ?? null,
          excludeFromReports: excludeInt,
          syncVersion: v,
          updatedAt: now,
        })
        .where(and(eq(personalTransactions.id, inRow.id), eq(personalTransactions.userId, user.id))),
      db
        .delete(personalTransactionTags)
        .where(inArray(personalTransactionTags.transactionId, [outRow.id, inRow.id])),
      ...resolvedTags.map((t) =>
        db.insert(personalTransactionTags).values({
          transactionId: outRow.id,
          tagId: t.id,
        }),
      ),
      ...resolvedTags.map((t) =>
        db.insert(personalTransactionTags).values({
          transactionId: inRow.id,
          tagId: t.id,
        }),
      ),
      ...walletBalanceDeltaStmts(
        db,
        user.id,
        [
          {
            walletId: outRow.walletId,
            netDelta: outRow.amount,
            countDelta: -1,
            needsReplay: walletNeedsReplay(oldOutFlags),
          },
          {
            walletId: inRow.walletId,
            netDelta: -inRow.amount,
            countDelta: -1,
            needsReplay: walletNeedsReplay(oldInFlags),
          },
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
      ...(touchesNonVnd ? [markAllNonVndOrInvestmentReplayStmt(db, user.id, now)] : []),
      ...r14Stmts,
      ...cash.after,
      ...activityStmts,
    ];

    return { items, result: { entries: [outEntry, inEntry] } };
  }

  app.delete('/me/personal/transactions/:id', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const id = c.req.param('id');
    const db = getDb(c.env);
    const raw = await c.req.text();
    let command: Record<string, unknown> = {};
    if (raw) {
      command = await parseJson(c);
      if (!command || typeof command !== 'object' || Array.isArray(command)) {
        throw new ApiError('VALIDATION', 422, 'Invalid request');
      }
    }
    const requestId = parseEntryRequestId(command.requestId);
    const previousLoanRevision = command.previousLoanRevision === undefined ? undefined : loanAmount(command.previousLoanRevision);
    const previousBaselinePrincipal = command.previousBaselinePrincipal === undefined ? undefined : loanAmount(command.previousBaselinePrincipal);
    const now = nowIso();
    const device = c.get('deviceHash') ?? null;
    const result = await commitEntryResult(db, user.id, requestId, ['entry', 'delete', id, previousLoanRevision, previousBaselinePrincipal], now,
      () => prepareDelete(db, user, id, now, device, { requestId, previousLoanRevision, previousBaselinePrincipal }),
    );
    return c.json(result, 200);
  });

  async function prepareDelete(
    db: Db, user: { id: string }, id: string,
    now: string, device: string | null, loanExpense: NonNullable<DeleteTransactionOptions['loanExpense']>,
  ): Promise<{ items: (version: SQL) => BatchItem<'sqlite'>[]; result: EntriesResponse }> {
    await assertNotLinkedDepositTx(db, user.id, id);

    const { stmts, deletedIds: txIds, rows: sortedRows, removedLoan } = await prepareTransactionDelete(
      db,
      user.id,
      id,
      { now, loanExpense, activity: { origin: 'manual', device } },
    );

    const tagRows = await db
      .select({
        transactionId: personalTransactionTags.transactionId,
        name: personalTags.name,
      })
      .from(personalTransactionTags)
      .innerJoin(personalTags, eq(personalTags.id, personalTransactionTags.tagId))
      .where(inArray(personalTransactionTags.transactionId, txIds))
      .orderBy(sql`${personalTransactionTags}.rowid asc`)
      .all();

    const tagsByTx = new Map<string, string[]>();
    for (const tr of tagRows) {
      const list = tagsByTx.get(tr.transactionId) ?? [];
      list.push(tr.name);
      tagsByTx.set(tr.transactionId, list);
    }

    const [fxByTx, funding] = await Promise.all([
      loadEntryFxMap(db, txIds),
      loadEntryReservationFunding(db, user.id, sortedRows[0]!.id),
    ]);

    const entries: EntryView[] = sortedRows.map((r) => {
      const other =
        sortedRows.length === 2 ? sortedRows.find((o) => o.id !== r.id) ?? null : null;
      const fx = fxByTx.get(r.id);
      const entry = buildEntryView({
        id: r.id,
        wallet: {
          id: r.walletId,
          name: '',
          currency: r.currency as CurrencyCode,
          kind: 'everyday',
          startAmount: 0,
          startDate: r.startDate,
          startCostVnd: null,
          archived: false,
        },
        type: r.type as PersonalEntryType,
        amount: r.amount,
        categoryId: r.categoryId ?? null,
        assetId: r.assetId ?? null,
        quantity: r.quantity ?? null,
        transferId: r.transferId ?? null,
        counterpartWalletId: other ? other.walletId : null,
        date: r.date,
        time: r.time ?? null,
        note: r.note ?? null,
        tags: tagsByTx.get(r.id) ?? [],
        excludeFromReports: Boolean(r.excludeFromReports),
        createdAt: r.createdAt,
        ...(fx ? { fx } : {}),
      });
      return r.id === sortedRows[0]!.id ? { ...entry, ...funding } : entry;
    });

    if (!removedLoan && !funding.reservationPayments?.length) return { items: () => stmts, result: { entries } };

    const restoreToken = newId();
    const [row] = sortedRows;
    const snapshot: ExpenseUndoSnapshot = {
      entry: parseRestoreItem(entries[0]), funding, loan: removedLoan,
      source: row!.source, externalRef: row!.externalRef,
    };
    return {
      items: () => [...stmts, saveExpenseUndo(db, user.id, id, restoreToken, now, snapshot)],
      result: { entries, restoreToken },
    };
  }

  app.post('/me/personal/transactions/restore', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const rawBody = await parseJson<Record<string, unknown>>(c);

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    if (
      !Array.isArray(rawBody.entries) ||
      rawBody.entries.length < 1 ||
      rawBody.entries.length > 2
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid entries');
    }

    const items = rawBody.entries.map((item) => parseRestoreItem(item));

    if (items.length === 1) {
      const item = items[0]!;
      if (
        item.type !== 'expense' &&
        item.type !== 'income' &&
        item.type !== 'buy' &&
        item.type !== 'sell'
      ) {
        throw new ApiError('VALIDATION', 422, 'Single restored entry must be expense, income, buy or sell');
      }
    } else {
      const [outItem, inItem] = items as [ParsedRestoreItem, ParsedRestoreItem];
      if (outItem.type !== 'transfer_out' || inItem.type !== 'transfer_in') {
        throw new ApiError('VALIDATION', 422, 'Two restored entries must be a transfer pair');
      }
      if (
        !outItem.transferId ||
        outItem.transferId !== inItem.transferId ||
        outItem.id === inItem.id ||
        outItem.walletId === inItem.walletId ||
        outItem.date !== inItem.date ||
        outItem.time !== inItem.time ||
        outItem.note !== inItem.note ||
        outItem.excludeFromReports !== inItem.excludeFromReports ||
        outItem.createdAt !== inItem.createdAt ||
        !sameTagSet(outItem.tags, inItem.tags)
      ) {
        throw new ApiError('VALIDATION', 422, 'Invalid transfer pair');
      }
    }

    const db = getDb(c.env);
    const now = nowIso();
    const restoreToken = parseEntryRequestId(rawBody.restoreToken);
    const requestId = parseEntryRequestId(rawBody.requestId) ??
      (restoreToken && `entry-restore:${'/'.repeat(128)}${restoreToken}`);
    const funding = parseEntryReservations(rawBody.entries[0], items.length === 2 ? 'transfer' : items[0]!.type);
    const device = c.get('deviceHash') ?? null;
    try {
      const result = await commitEntryResult(db, user.id, requestId, ['entry', 'restore', items, funding, restoreToken], now,
        () => prepareRestore(db, user, items, funding, now, device, restoreToken),
      );
      return c.json(result, 200);
    } catch (err) {
      if (isDbError(err, 'UNIQUE constraint failed') || isDbError(err, 'UNIQUE')) {
        throw new ApiError('ALREADY_HANDLED', 409, 'Transaction already exists.');
      }
      throw err;
    }
  });

  async function prepareRestore(
    db: Db, user: { id: string }, items: ParsedRestoreItem[], funding: EntryReservationInput, now: string,
    device: string | null, restoreToken?: string,
  ) {
    const itemIds = items.map((i) => i.id);
    const transferId = items.length === 2 ? items[0]!.transferId : null;
    const first = items[0]!;
    const expectedVersion = await reservationWriteVersion(db, user.id);
    const undo = (await Promise.all(itemIds.map((id) => loadExpenseUndo<ExpenseUndoSnapshot>(db, user.id, id))))
      .find((snapshot) => snapshot !== undefined);
    if (restoreToken && (!undo || undo.token !== restoreToken)) {
      throw new ApiError('NOT_FOUND', 404, 'Expense undo not found');
    }
    if (undo && (!restoreToken || transferId || JSON.stringify(undo.snapshot.entry) !== JSON.stringify(first))) {
      throw new ApiError('CONFLICT', 409, 'Restore the original deleted expense');
    }

    const existingRows = await db
      .select({
        id: personalTransactions.id,
        userId: personalTransactions.userId,
      })
      .from(personalTransactions)
      .where(
        transferId
          ? or(
              inArray(personalTransactions.id, itemIds),
              and(
                eq(personalTransactions.userId, user.id),
                eq(personalTransactions.transferId, transferId),
              ),
            )
          : inArray(personalTransactions.id, itemIds),
      )
      .all();

    if (existingRows.some((r) => r.userId !== user.id)) {
      throw new ApiError('NOT_FOUND', 404, 'Transaction not found');
    }
    if (existingRows.length > 0) {
      throw new ApiError('ALREADY_HANDLED', 409, 'Transaction already exists.');
    }

    const wallets = await loadWalletsMap(
      db,
      user.id,
      items.map((i) => i.walletId),
    );

    if (items.length === 1) {
      const item = items[0]!;
      const wallet = wallets.get(item.walletId)!;
      if (!isValidAmount(item.amount, wallet.currency)) {
        throw new ApiError('VALIDATION', 422, 'Invalid amount');
      }
      if (item.type === 'buy' || item.type === 'sell') {
        if (wallet.kind !== 'investment') {
          throw new ApiError('VALIDATION', 422, 'Wallet must be an investment wallet');
        }
        await requireAsset(db, user.id, item.assetId!, true);
        const existingTrades = await loadWalletTrades(db, user.id, wallet.id);
        assertNoOversell(wallet, [
          ...existingTrades,
          {
            id: item.id,
            walletId: item.walletId,
            type: item.type,
            amount: item.amount,
            date: item.date,
            time: item.time,
            createdAt: item.createdAt,
            transferId: null,
            excludeFromReports: false,
            assetId: item.assetId,
            quantity: item.quantity,
          },
        ]);
      } else {
        if (item.fx) {
          assertEntryFx(item.fx, item.amount, wallet.currency);
        }
        await requireCategory(db, user.id, item.categoryId!, item.type as 'expense' | 'income', true);
      }
    } else {
      const [outItem, inItem] = items as [ParsedRestoreItem, ParsedRestoreItem];
      const fromWallet = wallets.get(outItem.walletId)!;
      const toWallet = wallets.get(inItem.walletId)!;
      resolveTransferAmounts(
        outItem.amount,
        inItem.amount,
        fromWallet.currency,
        toWallet.currency,
      );
    }

    // Collect all unique tag names across items
    const allTagNames: string[] = [];
    const seenLower = new Set<string>();
    for (const item of items) {
      for (const t of item.tags) {
        const lower = t.toLowerCase();
        if (!seenLower.has(lower)) {
          seenLower.add(lower);
          allTagNames.push(t);
        }
      }
    }

    const { tags: resolvedAll, insertStmts: tagStmts } = await planTags(db, user.id, allTagNames, now);
    const resolvedByLower = new Map(resolvedAll.map((t) => [t.name.toLowerCase(), t]));

    const restoredIds = items.map((i) => i.id);
    const restoreTouchesNonVndTransfer =
      items.length === 2 &&
      items.some((item) => wallets.get(item.walletId)!.currency !== 'VND');
    const snapshot = undo?.snapshot;
    const originalLoan = snapshot?.loan;
    const loan = originalLoan ? await prepareLoanExpenseChange(db, user.id, now, {
      transactionId: first.id,
      expense: { type: first.type, currency: wallets.get(first.walletId)!.currency, amount: first.amount, date: first.date, hasFx: Boolean(first.fx) },
      expectedVersion,
      allocation: { ...loanExpenseView(originalLoan.row, originalLoan.revision), baselinePrincipal: originalLoan.baselinePrincipal },
      restorePayment: originalLoan.row,
    }) : undefined;
    const originalFunding = snapshot?.funding ?? funding;
    const cash = await prepareEntryReservationWrite(db, user.id, now, {
      expectedVersion,
      deltas: items.map((item) => ({
        walletId: item.walletId, netDelta: signedPersonalAmount(item.type, item.amount),
      })),
      debit: signedPersonalAmount(first.type, first.amount) < 0 ? {
        walletId: first.walletId, toWalletId: items[1]?.walletId, amount: first.amount,
        transactionId: first.id, date: first.date,
        funding: items.length === 2 ? originalFunding.reservationTransfers : originalFunding.reservationReleases,
        loanPayment: snapshot?.funding.reservationPayments?.[0],
      } : undefined,
    });

    const entries: EntryView[] = items.map((item) => {
      const other = items.length === 2 ? items.find((o) => o.id !== item.id) ?? null : null;
      const wallet = wallets.get(item.walletId)!;
      const canonicalTags = item.tags.map((t) => resolvedByLower.get(t.toLowerCase())!.name);
      return buildEntryView({
        id: item.id,
        wallet,
        type: item.type,
        amount: item.amount,
        categoryId: item.categoryId,
        assetId: item.assetId,
        quantity: item.quantity,
        transferId: item.transferId,
        counterpartWalletId: other ? other.walletId : null,
        date: item.date,
        time: item.time,
        note: item.note,
        tags: canonicalTags,
        excludeFromReports: item.excludeFromReports,
        createdAt: item.createdAt,
        ...(item.fx ? { fx: item.fx } : {}),
      });
    });

    const primaryId = entries[0]!.id;
    const snapshots = await snapshotEntries(db, user.id, entries);
    const restoredSnapshot = snapshots.get(primaryId);
    const activityStmts: BatchItem<'sqlite'>[] = restoredSnapshot
      ? [
          personalActivityStmt(db, {
            userId: user.id,
            action: 'entry_restored',
            origin: 'manual',
            transactionId: primaryId,
            details: { entry: restoredSnapshot },
            device,
            now,
          }),
        ]
      : [];

    const writeItems = (v: SQL): BatchItem<'sqlite'>[] => [
      ...(loan?.before ?? []),
      ...cash.before,
      ...tagStmts,
      clearDeletions(db, user.id, restoredIds),
      ...items.flatMap((item) => [
        db.insert(personalTransactions).values({
          id: item.id,
          userId: user.id,
          walletId: item.walletId,
          type: item.type,
          amount: item.amount,
          categoryId: item.categoryId,
          assetId: item.assetId,
          quantity: item.quantity,
          transferId: item.transferId,
          date: item.date,
          time: item.time,
          note: item.note,
          excludeFromReports: item.excludeFromReports ? 1 : 0,
          source: snapshot?.source ?? 'manual',
          externalRef: snapshot?.externalRef ?? null,
          createdAt: item.createdAt,
          updatedAt: now,
          syncVersion: v,
        }),
        ...(item.fx ? [fxInsertStmt(db, user.id, item.id, item.fx, item.createdAt)] : []),
        ...item.tags.map((rawTag) => {
          const tag = resolvedByLower.get(rawTag.toLowerCase())!;
          return db.insert(personalTransactionTags).values({
            transactionId: item.id,
            tagId: tag.id,
          });
        }),
      ]),
      ...walletBalanceDeltaStmts(
        db,
        user.id,
        items.map((item) => {
          const w = wallets.get(item.walletId)!;
          return {
            walletId: item.walletId,
            netDelta: signedPersonalAmount(item.type, item.amount),
            countDelta: 1,
            needsReplay:
              item.type === 'buy' || item.type === 'sell' || walletNeedsReplay(w),
          };
        }),
        now,
      ),
      ...assetCountDeltaStmts(
        db,
        user.id,
        items
          .filter((item) => item.assetId)
          .map((item) => ({ assetId: item.assetId!, delta: 1 })),
      ),
      ...(restoreTouchesNonVndTransfer
        ? [markAllNonVndOrInvestmentReplayStmt(db, user.id, now)]
        : []),
      ...cash.after,
      ...(loan?.after ?? []),
      ...(snapshot ? [clearExpenseUndo(db, user.id, first.id)] : []),
      ...activityStmts,
    ];

    if (snapshot) entries[0] = { ...entries[0]!, ...snapshot.funding, ...(loan?.view ? { loanAllocation: loan.view } : {}) };
    return { items: writeItems, result: { entries } };
  }

  return app;
}
