import { Hono } from 'hono';
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalContractLoanDisbursements,
  personalContractLoanPartDefaults,
  personalContractLoanPayments,
  personalContractLoans,
  personalLoanPaymentAllocations,
  personalTransactionFx,
  personalTags,
  personalTransactions,
  personalTransactionTags,
  personalWallets,
  personalWalletSettings,
} from '@cc/api-db/schema';
import { commitPersonalWrite, recordDeletions } from '@cc/api-db/personalSync';
import { personalActivityStmt } from '@cc/api-db/personalActivity';
import { getSessionUser } from '@cc/api-auth/session';
import { requirePersonal } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import {
  isValidAmount,
  vnDate,
  type ContractLoanDisbursementDeleteResponse,
  type ContractLoanDisbursementResponse,
  type ContractLoanDisbursementView,
  type ContractLoanPartDefault,
  type ContractLoanPartDefaultsResponse,
  type ContractLoanPaymentDeleteResponse,
  type ContractLoanPaymentPart,
  type ContractLoanPaymentResponse,
  type ContractLoanPaymentSource,
  type ContractLoanPaymentView,
  type CurrencyCode,
  type EntryInput,
  type EntryView,
  type PersonalEntryType,
  type WalletKind,
} from '@cc/core';
import { signedPersonalAmount, walletBalanceDeltaStmts } from './balanceCache';
import { snapshotWithDbTags, type ActivityLogOption } from './activityLog';
import { assertNoLegacyLoanWrite, buildLoanView, loadLoanBundle, type LoadedLoanBundle } from './contractLoans';
import { parseNote, parseTags } from './entryInput';
import { prepareTransactionDelete } from './entryDelete';
import { loadWalletsMap, prepareEntryWrite, walletNeedsReplay } from './entryWrite';
import { ensureFixedCategories, fixedCategoryId } from './fixedCategories';
import {
  assertLoanPrincipalHistory, findLoanSettings, insertLoanCorrection, loanAmount, loanHistoryView,
  loanOperationInput, markLoanHistoryForReview, prepareBaselineConfirmation, prepareLoanExpenseSnapshot,
  runLoanOperation, validateLoanPayment,
  type LoanOperationInput, type LoanPaymentParts, type LoanPaymentRow,
} from './loanHistory';
import { parseEntryReservations } from './reservations';
import { personalWriteVersion } from './writeGuards';
import { loanExpenseFunding, loanExpenseView } from './loanExpense';
import { assertNotLinkedDepositTx } from './termDeposits';
import { parseJson, requireDate } from './validate';

const PAYMENT_PARTS = new Set<ContractLoanPaymentPart>(['principal', 'interest', 'fee']);
const PAYMENT_SOURCES = new Set<ContractLoanPaymentSource>(['wallet', 'other']);

const PART_TAG: Record<ContractLoanPaymentPart, string> = {
  principal: 'Gốc',
  interest: 'Lãi',
  fee: 'Phí',
};

const PART_TAG_LOWERS = new Set(Object.values(PART_TAG).map((t) => t.toLowerCase()));

const CONTRACT_TAG_PREFIX = 'HĐ-';
const MAX_TAG_LENGTH = 30;

export function contractTagName(loanName: string): string {
  const rawSlug = loanName
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  const maxSlugLen = MAX_TAG_LENGTH - CONTRACT_TAG_PREFIX.length;
  const trimmedSlug = rawSlug.slice(0, maxSlugLen).replace(/-+$/g, '');
  return `${CONTRACT_TAG_PREFIX}${trimmedSlug.length > 0 ? trimmedSlug : 'vay'}`;
}

function defaultExcludeForPart(part: ContractLoanPaymentPart): boolean {
  return part === 'principal';
}

function parseSavedTags(tagsJson: string | undefined): string[] {
  if (!tagsJson) return [];
  try {
    const parsed: unknown = JSON.parse(tagsJson);
    if (Array.isArray(parsed)) {
      return parsed.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
    }
  } catch {
    // ignore malformed JSON
  }
  return [];
}

function ensurePartTag(tags: string[], part: ContractLoanPaymentPart): string[] {
  const partTag = PART_TAG[part];
  const partLower = partTag.toLowerCase();
  if (tags.some((t) => t.toLowerCase() === partLower)) {
    return tags;
  }
  if (tags.length >= 10) {
    throw new ApiError('VALIDATION', 422, 'Invalid tags');
  }
  return [...tags, partTag];
}

function deleteLoanPaymentStmt(db: Db, paymentId: string, userId: string): BatchItem<'sqlite'> {
  return db
    .delete(personalContractLoanPayments)
    .where(
      and(
        eq(personalContractLoanPayments.id, paymentId),
        eq(personalContractLoanPayments.userId, userId),
      ),
    ) as unknown as BatchItem<'sqlite'>;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

type PaymentRow = typeof personalContractLoanPayments.$inferSelect;
type DisbursementRow = typeof personalContractLoanDisbursements.$inferSelect;

function toPaymentView(p: PaymentRow): ContractLoanPaymentView {
  return {
    id: p.id,
    date: p.date,
    part: p.part,
    amount: p.amount,
    transactionId: p.transactionId,
    source: p.source,
    createdAt: p.createdAt,
  };
}

function toDisbursementView(d: DisbursementRow): ContractLoanDisbursementView {
  return {
    id: d.id,
    date: d.date,
    amount: d.amount,
    transactionId: d.transactionId,
    createdAt: d.createdAt,
  };
}

function requiredId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return value.trim();
}

function paymentParts(body: Record<string, unknown>, date: string): LoanPaymentParts {
  const obligationId = body.obligationId == null ? null : requiredId(body.obligationId, 'obligationId');
  if (body.part === undefined) {
    return {
      date, obligationId,
      principal: loanAmount(body.principal ?? 0),
      extraPrincipal: loanAmount(body.extraPrincipal ?? 0),
      interest: loanAmount(body.interest ?? 0),
      fee: loanAmount(body.fee ?? 0),
    };
  }
  if (typeof body.part !== 'string' || !PAYMENT_PARTS.has(body.part as ContractLoanPaymentPart) ||
    ['principal', 'extraPrincipal', 'interest', 'fee'].some((key) => body[key] !== undefined)) {
    throw new ApiError('VALIDATION', 422, 'Invalid payment part');
  }
  const amount = loanAmount(body.amount);
  return {
    date, obligationId,
    principal: body.part === 'principal' && obligationId ? amount : 0,
    extraPrincipal: body.part === 'principal' && !obligationId ? amount : 0,
    interest: body.part === 'interest' ? amount : 0,
    fee: body.part === 'fee' ? amount : 0,
  };
}

async function requireVndLoanWallet(db: Db, userId: string, walletId: string): Promise<void> {
  const wallet = (await loadWalletsMap(db, userId, [walletId])).get(walletId)!;
  if (wallet.currency !== 'VND') throw new ApiError('VALIDATION', 422, 'Loan wallet must use VND');
}

export async function prepareLoanBorrowIncome(db: Db, userId: string, input: {
  walletId: string; amount: number; date: string; loanName: string; note?: string | null;
}, now: string, externalRef: string | null, activity?: ActivityLogOption | false) {
  await requireVndLoanWallet(db, userId, input.walletId);
  await ensureFixedCategories(db, userId);
  return prepareEntryWrite(db, userId, {
    type: 'income', walletId: input.walletId, amount: input.amount, date: input.date,
    categoryId: fixedCategoryId(userId, 'borrow'), time: null, note: input.note ?? input.loanName,
    tags: [contractTagName(input.loanName)], excludeFromReports: true,
  }, { source: 'manual', externalRef, now, activity });
}

const ownedPaymentRef = (id: string) => `loan-payment:${id}`;

function touchLoanExpense(db: Db, userId: string, id: string, now: string, version: SQL): BatchItem<'sqlite'> {
  return db.update(personalTransactions).set({ syncVersion: version, updatedAt: now })
    .where(and(eq(personalTransactions.userId, userId), eq(personalTransactions.id, id)));
}

async function saveManualPayment(
  db: Db,
  userId: string,
  loanId: string,
  body: Record<string, unknown>,
  device: string | null,
) {
  const command = loanOperationInput(body);
  const parts = paymentParts(body, requireDate(body.date));
  const source = body.source;
  if (source !== 'wallet' && source !== 'other') throw new ApiError('VALIDATION', 422, 'Invalid source');
  const transactionId = body.transactionId == null ? null : requiredId(body.transactionId, 'transactionId');
  const reservedAmount = body.reservedAmount === undefined ? undefined : loanAmount(body.reservedAmount);
  if ((transactionId && (source !== 'wallet' || body.walletId != null || reservedAmount !== undefined)) ||
    (source === 'other' && reservedAmount !== undefined)) {
    throw new ApiError('VALIDATION', 422, 'Invalid transaction link');
  }
  return runLoanOperation(db, userId, loanId, command, ['payment', body], async (state, now) => {
    if (state.loan.archivedAt) throw new ApiError('VALIDATION', 422, 'Loan is archived');
    const id = newId();
    const amount = parts.principal + parts.extraPrincipal + parts.interest + parts.fee;
    const anchor = parts.principal || parts.extraPrincipal
      ? prepareBaselineConfirmation(state, parts.date, command, now) : undefined;
    const anchors = anchor ? [...state.anchors, anchor] : state.anchors;
    validateLoanPayment({ ...state, anchors }, parts);
    const saved: LoanPaymentRow = {
      ...parts, id, userId, loanId, transactionId, source, createdAt: now, updatedAt: now,
    };
    let entry: EntryView | null = null;
    let entryItems: (version: SQL) => BatchItem<'sqlite'>[] = () => [];
    if (transactionId) {
      // Bind the allocation to the expense snapshot, including funding changes through the entry path.
      const expectedVersion = await personalWriteVersion(db, userId);
      const transaction = await db.select({
        amount: personalTransactions.amount,
        type: personalTransactions.type,
        currency: personalWallets.currency,
        date: personalTransactions.date,
        fx: personalTransactionFx.transactionId,
      }).from(personalTransactions).innerJoin(personalWallets, and(
        eq(personalWallets.id, personalTransactions.walletId), eq(personalWallets.userId, userId),
      )).leftJoin(personalTransactionFx, eq(personalTransactionFx.transactionId, personalTransactions.id))
        .where(and(eq(personalTransactions.id, transactionId), eq(personalTransactions.userId, userId))).get();
      if (!transaction) throw new ApiError('NOT_FOUND', 404, 'Expense not found');
      if (transaction.type !== 'expense' || transaction.currency !== 'VND' || transaction.fx ||
        transaction.amount !== amount || transaction.date !== parts.date) {
        throw new ApiError('VALIDATION', 422, 'Loan payment must match an actual VND expense');
      }
      await assertNotLinkedDepositTx(db, userId, transactionId);
      const [allocated, legacy] = await db.batch([
        db.select({ id: personalLoanPaymentAllocations.id }).from(personalLoanPaymentAllocations).where(and(
          eq(personalLoanPaymentAllocations.userId, userId), eq(personalLoanPaymentAllocations.transactionId, transactionId),
        )),
        db.select({ id: personalContractLoanPayments.id }).from(personalContractLoanPayments).where(and(
          eq(personalContractLoanPayments.userId, userId), eq(personalContractLoanPayments.transactionId, transactionId),
        )),
      ]);
      if (allocated.length || legacy.length) throw new ApiError('CONFLICT', 409, 'Expense already has a loan payment');
      entryItems = (version) => [
        prepareLoanExpenseSnapshot(db, userId, expectedVersion),
        touchLoanExpense(db, userId, transactionId, now, version),
      ];
    } else if (source === 'wallet') {
      const walletId = requiredId(body.walletId, 'walletId');
      await requireVndLoanWallet(db, userId, walletId);
      const part = parts.interest ? 'interest' : parts.fee ? 'fee' : 'principal';
      const defaults = await db.select().from(personalContractLoanPartDefaults).where(and(
        eq(personalContractLoanPartDefaults.userId, userId), eq(personalContractLoanPartDefaults.loanId, loanId),
        eq(personalContractLoanPartDefaults.part, part),
      )).get();
      const categoryId = requiredId(body.categoryId ?? defaults?.categoryId, 'categoryId');
      if (body.excludeFromReports !== undefined && typeof body.excludeFromReports !== 'boolean') {
        throw new ApiError('VALIDATION', 422, 'Invalid excludeFromReports');
      }
      const savedTags = parseSavedTags(defaults?.tagsJson);
      const tags = ensurePartTag(body.tags !== undefined
        ? parseTags(body.tags) : savedTags.length ? savedTags : [contractTagName(state.loan.name), PART_TAG[part]], part);
      const loanReservationPayment = loanExpenseFunding(state, parts, reservedAmount);
      const prepared = await prepareEntryWrite(db, userId, {
        type: 'expense', walletId, amount, date: parts.date, categoryId, tags,
        note: parseNote(body.note), time: null,
        excludeFromReports: body.excludeFromReports as boolean | undefined ??
          (defaults ? Boolean(defaults.excludeFromReports) : defaultExcludeForPart(part)),
      }, {
        source: 'manual', externalRef: ownedPaymentRef(id), now,
        reservations: parseEntryReservations(body, 'expense'), loanReservationPayment,
        activity: { origin: 'loan', device },
      });
      entry = prepared.entries[0]!;
      saved.transactionId = entry.id;
      entryItems = prepared.items;
    }
    const next = { ...state, anchors, payments: [...state.payments, saved], settings: { ...state.settings, revision: command.revision + 1 } };
    return {
      result: {
        payment: saved, entry: entry && { ...entry, loanAllocation: loanExpenseView(saved, command.revision + 1) },
        history: loanHistoryView(next, vnDate(new Date(now))),
      },
      items: (version) => [
        ...entryItems(version), ...(anchor ? insertLoanCorrection(db, state, anchor) : []),
        db.insert(personalLoanPaymentAllocations).values(saved),
      ],
    };
  });
}

async function saveManualDraw(
  db: Db,
  userId: string,
  loanId: string,
  body: Record<string, unknown>,
  device: string | null,
) {
  const command = loanOperationInput(body);
  const date = requireDate(body.date);
  const amount = loanAmount(body.amount);
  if (!amount) throw new ApiError('VALIDATION', 422, 'Invalid amount');
  const walletId = requiredId(body.walletId, 'walletId');
  const note = parseNote(body.note);
  return runLoanOperation(db, userId, loanId, command, ['draw', date, amount, walletId, note], async (state, now) => {
    if (state.loan.archivedAt) throw new ApiError('VALIDATION', 422, 'Loan is archived');
    const anchor = prepareBaselineConfirmation(state, date, command, now);
    const prepared = await prepareLoanBorrowIncome(db, userId, {
      walletId, amount, date, loanName: state.loan.name, note,
    }, now, null, { origin: 'loan', device });
    const entry = prepared.entries[0]!;
    const draw: DisbursementRow = { id: newId(), userId, loanId, date, amount, transactionId: entry.id, createdAt: now };
    const next = {
      ...state, anchors: anchor ? [...state.anchors, anchor] : state.anchors, draws: [...state.draws, draw],
      settings: { ...state.settings, revision: command.revision + 1, needsReview: true },
    };
    assertLoanPrincipalHistory(next);
    return {
      result: { disbursement: toDisbursementView(draw), entry, history: loanHistoryView(next, vnDate(new Date(now))) },
      items: (version) => [
        ...prepared.items(version), ...(anchor ? insertLoanCorrection(db, state, anchor) : []),
        db.insert(personalContractLoanDisbursements).values(draw),
        markLoanHistoryForReview(db, userId, loanId),
      ],
    };
  });
}

async function reverseManualPaymentOrDraw(
  db: Db,
  userId: string,
  loanId: string,
  kind: 'payment' | 'draw',
  id: string,
  command: LoanOperationInput,
  device: string | null,
) {
  return runLoanOperation(db, userId, loanId, command, ['reverse', kind, id], async (state, now) => {
    const directLegacy = kind === 'payment' ? state.legacyPayments.find((row) => row.id === id) : undefined;
    const payment = kind === 'payment' ? state.payments.find((row) => row.id === id ||
      (directLegacy?.transactionId && row.transactionId === directLegacy.transactionId)) : undefined;
    const legacy = directLegacy ?? (kind === 'payment' ? state.legacyPayments.find((row) =>
      payment?.transactionId && row.transactionId === payment.transactionId) : undefined);
    const draw = kind === 'draw' ? state.draws.find((row) => row.id === id) : undefined;
    const row = payment ?? legacy ?? draw;
    if (!row) throw new ApiError('NOT_FOUND', 404, 'Loan operation not found');
    const affectsPrincipal = draw || (payment && (payment.principal || payment.extraPrincipal)) || legacy?.part === 'principal';
    const anchor = affectsPrincipal ? prepareBaselineConfirmation(state, row.date, command, now) : undefined;
    const deleteRows: BatchItem<'sqlite'>[] = [];
    if (payment) {
      deleteRows.push(db.delete(personalLoanPaymentAllocations).where(and(
        eq(personalLoanPaymentAllocations.userId, userId), eq(personalLoanPaymentAllocations.loanId, loanId),
        eq(personalLoanPaymentAllocations.id, payment.id),
      )));
    }
    if (legacy) deleteRows.push(deleteLoanPaymentStmt(db, legacy.id, userId));
    if (draw) {
      deleteRows.push(db.delete(personalContractLoanDisbursements).where(and(
        eq(personalContractLoanDisbursements.userId, userId), eq(personalContractLoanDisbursements.loanId, loanId),
        eq(personalContractLoanDisbursements.id, draw.id),
      )));
    }
    const next = {
      ...state, anchors: anchor ? [...state.anchors, anchor] : state.anchors,
      payments: state.payments.filter((existing) => existing.id !== payment?.id),
      legacyPayments: state.legacyPayments.filter((existing) => existing.id !== legacy?.id),
      draws: state.draws.filter((existing) => existing.id !== draw?.id),
      settings: { ...state.settings, revision: command.revision + 1 },
    };
    if (affectsPrincipal) assertLoanPrincipalHistory(next);
    let transactionItems: BatchItem<'sqlite'>[] = [];
    let touchTransaction = false;
    const transactionId = row.transactionId;
    if (transactionId) {
      const transaction = await db.select({ externalRef: personalTransactions.externalRef }).from(personalTransactions)
        .where(and(eq(personalTransactions.id, transactionId), eq(personalTransactions.userId, userId))).get();
      if (transaction && (draw || legacy || transaction.externalRef === ownedPaymentRef(id))) {
        transactionItems = (
          await prepareTransactionDelete(db, userId, transactionId, {
            now,
            loanHistoryReversal: true,
            activity: { origin: 'loan', device },
          })
        ).stmts;
      } else {
        touchTransaction = Boolean(transaction);
      }
    }
    return {
      result: { ok: true, history: loanHistoryView(next, vnDate(new Date(now))) },
      items: (version) => [
        ...deleteRows, ...transactionItems,
        ...(transactionId && touchTransaction ? [touchLoanExpense(db, userId, transactionId, now, version)] : []),
        ...(anchor ? insertLoanCorrection(db, state, anchor) : []),
      ],
    };
  });
}

export function contractLoanPaymentRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // §13 cost: 3 queries (loan + part defaults + payment tag counts; +1 fallback tag lookup only when no non-part payment tags); writes 0.
  app.get('/me/personal/loans/:id/part-defaults', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const db = getDb(c.env);

    const [loan, rows, paymentTags] = await Promise.all([
      db
        .select({ id: personalContractLoans.id, name: personalContractLoans.name })
        .from(personalContractLoans)
        .where(and(eq(personalContractLoans.id, loanId), eq(personalContractLoans.userId, user.id)))
        .get(),
      db
        .select()
        .from(personalContractLoanPartDefaults)
        .where(
          and(
            eq(personalContractLoanPartDefaults.loanId, loanId),
            eq(personalContractLoanPartDefaults.userId, user.id),
          ),
        )
        .all(),
      db
        .select({
          tagId: personalTransactionTags.tagId,
          name: personalTags.name,
        })
        .from(personalContractLoanPayments)
        .innerJoin(
          personalTransactionTags,
          eq(personalTransactionTags.transactionId, personalContractLoanPayments.transactionId),
        )
        .innerJoin(personalTags, eq(personalTags.id, personalTransactionTags.tagId))
        .where(
          and(
            eq(personalContractLoanPayments.userId, user.id),
            eq(personalContractLoanPayments.loanId, loanId),
          ),
        )
        .groupBy(personalTransactionTags.tagId, personalTags.name)
        .orderBy(desc(sql`count(*)`), asc(personalTags.name))
        .all(),
    ]);

    if (!loan) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    const byPart = new Map(rows.map((r) => [r.part, r]));
    const contractTag = contractTagName(loan.name);

    let contractTagId: string | null =
      paymentTags.find((t) => !PART_TAG_LOWERS.has(t.name.toLowerCase()))?.tagId ?? null;
    if (contractTagId === null) {
      const fallbackTag = await db
        .select({ id: personalTags.id })
        .from(personalTags)
        .where(
          and(
            eq(personalTags.userId, user.id),
            sql`lower(${personalTags.name}) = lower(${contractTag})`,
          ),
        )
        .get();
      contractTagId = fallbackTag?.id ?? null;
    }

    const buildPart = (part: ContractLoanPaymentPart): ContractLoanPartDefault => {
      const saved = byPart.get(part);
      const savedTags = parseSavedTags(saved?.tagsJson);
      return {
        categoryId: saved?.categoryId ?? null,
        excludeFromReports: saved
          ? Boolean(saved.excludeFromReports)
          : defaultExcludeForPart(part),
        tags:
          savedTags.length > 0
            ? ensurePartTag(savedTags, part)
            : [contractTag, PART_TAG[part]],
      };
    };

    const resBody: ContractLoanPartDefaultsResponse = {
      contractTagId,
      principal: buildPart('principal'),
      interest: buildPart('interest'),
      fee: buildPart('fee'),
    };
    return c.json(resBody, 200);
  });

  // §13 cost: ~8-12 queries (bundle + defaults + entry validation + 1 atomic batch + view rebuild); writes 1-4 rows.
  app.post('/me/personal/loans/:id/payments', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const rawBody = await parseJson(c);

    if (!isPlainObject(rawBody)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    const db = getDb(c.env);
    const device = c.get('deviceHash') ?? null;
    if (await findLoanSettings(db, user.id, loanId)) {
      return c.json(await saveManualPayment(db, user.id, loanId, rawBody, device), 201);
    }
    await assertNoLegacyLoanWrite(db, user.id, loanId);

    if (
      typeof rawBody.part !== 'string' ||
      !PAYMENT_PARTS.has(rawBody.part as ContractLoanPaymentPart)
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid part');
    }
    const part = rawBody.part as ContractLoanPaymentPart;

    if (!isValidAmount(rawBody.amount, 'VND', { allowZero: false, allowNegative: false })) {
      throw new ApiError('VALIDATION', 422, 'Invalid amount');
    }
    const amount = rawBody.amount;
    const date = requireDate(rawBody.date);

    if (
      typeof rawBody.source !== 'string' ||
      !PAYMENT_SOURCES.has(rawBody.source as ContractLoanPaymentSource)
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid source');
    }
    const source = rawBody.source as ContractLoanPaymentSource;

    const bundle = await loadLoanBundle(db, user.id, loanId);
    if (!bundle) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    if (part === 'fee' && bundle.fees.length === 0) {
      throw new ApiError('VALIDATION', 422, 'Loan has no fee tiers');
    }

    const now = nowIso();
    const today = vnDate(new Date());
    const paymentId = newId();

    let entry: EntryView | null = null;
    let paymentRow: PaymentRow;

    if (source === 'other') {
      paymentRow = {
        id: paymentId,
        loanId,
        userId: user.id,
        date,
        part,
        amount,
        transactionId: null,
        source: 'other',
        createdAt: now,
      };
      await commitPersonalWrite(db, user.id, () => [
        db.insert(personalContractLoanPayments).values(paymentRow) as unknown as BatchItem<'sqlite'>,
      ]);
    } else {
      const savedDefault = await db
        .select()
        .from(personalContractLoanPartDefaults)
        .where(
          and(
            eq(personalContractLoanPartDefaults.loanId, loanId),
            eq(personalContractLoanPartDefaults.userId, user.id),
            eq(personalContractLoanPartDefaults.part, part),
          ),
        )
        .get();

      let walletId: string | null = null;
      if (rawBody.walletId !== undefined && rawBody.walletId !== null) {
        if (typeof rawBody.walletId !== 'string' || rawBody.walletId.trim().length === 0) {
          throw new ApiError('VALIDATION', 422, 'Invalid walletId');
        }
        walletId = rawBody.walletId.trim();
      } else {
        walletId = bundle.loan.fundWalletId;
      }
      if (!walletId) {
        throw new ApiError('VALIDATION', 422, 'Invalid walletId');
      }

      let categoryId: string | null = null;
      if (rawBody.categoryId !== undefined && rawBody.categoryId !== null) {
        if (typeof rawBody.categoryId !== 'string' || rawBody.categoryId.trim().length === 0) {
          throw new ApiError('VALIDATION', 422, 'Invalid categoryId');
        }
        categoryId = rawBody.categoryId.trim();
      } else {
        categoryId = savedDefault?.categoryId ?? null;
      }
      if (!categoryId) {
        throw new ApiError('VALIDATION', 422, 'Invalid categoryId');
      }

      let excludeFromReports: boolean;
      if (rawBody.excludeFromReports !== undefined) {
        if (typeof rawBody.excludeFromReports !== 'boolean') {
          throw new ApiError('VALIDATION', 422, 'Invalid excludeFromReports');
        }
        excludeFromReports = rawBody.excludeFromReports;
      } else if (savedDefault) {
        excludeFromReports = Boolean(savedDefault.excludeFromReports);
      } else {
        excludeFromReports = defaultExcludeForPart(part);
      }

      const savedTags = parseSavedTags(savedDefault?.tagsJson);
      const baseTags =
        rawBody.tags !== undefined
          ? parseTags(rawBody.tags)
          : savedTags.length > 0
            ? savedTags
            : [contractTagName(bundle.loan.name), PART_TAG[part]];
      const tags = ensurePartTag(baseTags, part);
      const note = parseNote(rawBody.note);

      const entryInput: EntryInput = {
        type: 'expense',
        walletId,
        amount,
        categoryId,
        date,
        time: null,
        note,
        tags,
        excludeFromReports,
      };

      const prepared = await prepareEntryWrite(db, user.id, entryInput, {
        source: 'manual',
        externalRef: null,
        now,
        activity: { origin: 'loan', device },
      });
      entry = prepared.entries[0]!;

      paymentRow = {
        id: paymentId,
        loanId,
        userId: user.id,
        date,
        part,
        amount,
        transactionId: entry.id,
        source: 'wallet',
        createdAt: now,
      };

      const tagsJson = JSON.stringify(entry.tags);

      await commitPersonalWrite(db, user.id, (v) => [
        ...prepared.items(v),
        db.insert(personalContractLoanPayments).values(paymentRow) as unknown as BatchItem<'sqlite'>,
        db
          .insert(personalContractLoanPartDefaults)
          .values({
            loanId,
            userId: user.id,
            part,
            categoryId,
            excludeFromReports: excludeFromReports ? 1 : 0,
            tagsJson,
          })
          .onConflictDoUpdate({
            target: [personalContractLoanPartDefaults.loanId, personalContractLoanPartDefaults.part],
            set: {
              categoryId,
              excludeFromReports: excludeFromReports ? 1 : 0,
              tagsJson,
            },
          }) as unknown as BatchItem<'sqlite'>,
      ]);
    }

    const nextPayments = [...bundle.payments, paymentRow].sort((a, b) =>
      a.date !== b.date
        ? a.date > b.date
          ? -1
          : 1
        : a.createdAt > b.createdAt
          ? -1
          : a.createdAt < b.createdAt
            ? 1
            : 0,
    );
    const nextBundle: LoadedLoanBundle = { ...bundle, payments: nextPayments };
    const loan = buildLoanView(nextBundle, today).view;

    const resBody: ContractLoanPaymentResponse = {
      payment: toPaymentView(paymentRow),
      entry,
      loan,
    };
    return c.json(resBody, 201);
  });

  // §13 cost: ~7-10 queries (bundle + optional tx lookup + 1 atomic batch delete + view rebuild); writes 1-4 rows.
  app.delete('/me/personal/loans/:id/payments/:paymentId', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const paymentId = c.req.param('paymentId');
    const db = getDb(c.env);
    const device = c.get('deviceHash') ?? null;
    if (await findLoanSettings(db, user.id, loanId)) {
      const body = await parseJson(c);
      if (!isPlainObject(body)) throw new ApiError('VALIDATION', 422, 'Invalid request');
      return c.json(await reverseManualPaymentOrDraw(db, user.id, loanId, 'payment', paymentId, loanOperationInput(body), device), 200);
    }
    await assertNoLegacyLoanWrite(db, user.id, loanId);

    const bundle = await loadLoanBundle(db, user.id, loanId);
    if (!bundle) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    const payment = bundle.payments.find((p) => p.id === paymentId);
    if (!payment) {
      throw new ApiError('NOT_FOUND', 404, 'Payment not found');
    }

    const now = nowIso();
    const today = vnDate(new Date());

    const tx = payment.transactionId
      ? await db
          .select({
            id: personalTransactions.id,
            walletId: personalTransactions.walletId,
            type: personalTransactions.type,
            amount: personalTransactions.amount,
            categoryId: personalTransactions.categoryId,
            assetId: personalTransactions.assetId,
            quantity: personalTransactions.quantity,
            transferId: personalTransactions.transferId,
            date: personalTransactions.date,
            time: personalTransactions.time,
            note: personalTransactions.note,
            currency: personalWallets.currency,
            kind: personalWalletSettings.kind,
          })
          .from(personalTransactions)
          .innerJoin(personalWallets, eq(personalWallets.id, personalTransactions.walletId))
          .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
          .where(
            and(
              eq(personalTransactions.id, payment.transactionId),
              eq(personalTransactions.userId, user.id),
            ),
          )
          .get()
      : undefined;

    const deletePayment = deleteLoanPaymentStmt(db, payment.id, user.id);

    if (tx) {
      const snapshots = await snapshotWithDbTags(db, user.id, [
        {
          id: tx.id,
          walletId: tx.walletId,
          type: tx.type as PersonalEntryType,
          amount: tx.amount,
          currency: tx.currency as CurrencyCode,
          categoryId: tx.categoryId ?? null,
          assetId: tx.assetId ?? null,
          quantity: tx.quantity ?? null,
          transferId: tx.transferId ?? null,
          counterpartWalletId: null,
          date: tx.date,
          time: tx.time ?? null,
          note: tx.note ?? null,
          tags: [],
        },
      ]);
      const snapshot = snapshots.get(tx.id);
      await commitPersonalWrite(db, user.id, () => [
        recordDeletions(db, user.id, eq(personalTransactions.id, tx.id)),
        db.delete(personalTransactionTags).where(eq(personalTransactionTags.transactionId, tx.id)),
        deletePayment,
        db
          .delete(personalTransactions)
          .where(and(eq(personalTransactions.id, tx.id), eq(personalTransactions.userId, user.id))),
        ...walletBalanceDeltaStmts(
          db,
          user.id,
          [
            {
              walletId: tx.walletId,
              netDelta: -signedPersonalAmount(tx.type as PersonalEntryType, tx.amount),
              countDelta: -1,
              needsReplay: walletNeedsReplay({
                currency: tx.currency as CurrencyCode,
                kind: (tx.kind ?? 'everyday') as WalletKind,
              }),
            },
          ],
          now,
        ),
        ...(snapshot
          ? [
              personalActivityStmt(db, {
                userId: user.id,
                action: 'entry_deleted',
                origin: 'loan',
                transactionId: tx.id,
                details: { entry: snapshot },
                device,
                now,
              }),
            ]
          : []),
      ]);
    } else {
      await commitPersonalWrite(db, user.id, () => [deletePayment]);
    }

    const nextBundle: LoadedLoanBundle = {
      ...bundle,
      payments: bundle.payments.filter((p) => p.id !== payment.id),
    };
    const loan = buildLoanView(nextBundle, today).view;

    const resBody: ContractLoanPaymentDeleteResponse = { ok: true, loan };
    return c.json(resBody, 200);
  });

  // §13 cost: ~10-13 queries (6 bundle + ensureFixedCategories + entry validation + 1 atomic batch + view rebuild); writes 1-4 rows.
  app.post('/me/personal/loans/:id/disbursements', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const rawBody = await parseJson(c);

    if (!isPlainObject(rawBody)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    const db = getDb(c.env);
    const device = c.get('deviceHash') ?? null;
    if (await findLoanSettings(db, user.id, loanId)) {
      return c.json(await saveManualDraw(db, user.id, loanId, rawBody, device), 201);
    }
    await assertNoLegacyLoanWrite(db, user.id, loanId);

    const date = requireDate(rawBody.date);
    if (!isValidAmount(rawBody.amount, 'VND', { allowZero: false, allowNegative: false })) {
      throw new ApiError('VALIDATION', 422, 'Invalid amount');
    }
    const amount = rawBody.amount;

    if (typeof rawBody.walletId !== 'string' || rawBody.walletId.trim().length === 0) {
      throw new ApiError('VALIDATION', 422, 'Invalid walletId');
    }
    const walletId = rawBody.walletId.trim();
    const note = parseNote(rawBody.note);

    const bundle = await loadLoanBundle(db, user.id, loanId);
    if (!bundle) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }
    if (bundle.loan.archivedAt !== null) {
      throw new ApiError('VALIDATION', 422, 'Loan is archived');
    }

    await ensureFixedCategories(db, user.id);
    const categoryId = fixedCategoryId(user.id, 'borrow');

    const now = nowIso();
    const today = vnDate(new Date());
    const disbursementId = newId();

    const entryInput: EntryInput = {
      type: 'income',
      walletId,
      amount,
      categoryId,
      date,
      time: null,
      note: note ?? bundle.loan.name,
      tags: [contractTagName(bundle.loan.name)],
      excludeFromReports: false,
    };

    const prepared = await prepareEntryWrite(db, user.id, entryInput, {
      source: 'manual',
      externalRef: null,
      now,
      activity: { origin: 'loan', device },
    });
    const entry = prepared.entries[0]!;

    const disbursementRow: DisbursementRow = {
      id: disbursementId,
      loanId,
      userId: user.id,
      date,
      amount,
      transactionId: entry.id,
      createdAt: now,
    };

    await commitPersonalWrite(db, user.id, (v) => [
      ...prepared.items(v),
      db
        .insert(personalContractLoanDisbursements)
        .values(disbursementRow) as unknown as BatchItem<'sqlite'>,
    ]);

    const nextDisbursements = [...bundle.disbursements, disbursementRow].sort((a, b) =>
      a.date !== b.date
        ? a.date > b.date
          ? -1
          : 1
        : a.createdAt > b.createdAt
          ? -1
          : a.createdAt < b.createdAt
            ? 1
            : 0,
    );
    const nextBundle: LoadedLoanBundle = { ...bundle, disbursements: nextDisbursements };
    const loan = buildLoanView(nextBundle, today).view;

    const resBody: ContractLoanDisbursementResponse = {
      disbursement: toDisbursementView(disbursementRow),
      entry,
      loan,
    };
    return c.json(resBody, 201);
  });

  // §13 cost: ~8-11 queries (6 bundle + optional tx lookup + 1 atomic batch delete + view rebuild); writes 1-4 rows.
  app.delete('/me/personal/loans/:id/disbursements/:disbursementId', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const loanId = c.req.param('id');
    const disbursementId = c.req.param('disbursementId');
    const db = getDb(c.env);
    const device = c.get('deviceHash') ?? null;
    if (await findLoanSettings(db, user.id, loanId)) {
      const body = await parseJson(c);
      if (!isPlainObject(body)) throw new ApiError('VALIDATION', 422, 'Invalid request');
      return c.json(await reverseManualPaymentOrDraw(db, user.id, loanId, 'draw', disbursementId, loanOperationInput(body), device), 200);
    }
    await assertNoLegacyLoanWrite(db, user.id, loanId);

    const bundle = await loadLoanBundle(db, user.id, loanId);
    if (!bundle) {
      throw new ApiError('NOT_FOUND', 404, 'Loan not found');
    }

    const disbursement = bundle.disbursements.find((d) => d.id === disbursementId);
    if (!disbursement) {
      throw new ApiError('NOT_FOUND', 404, 'Disbursement not found');
    }

    const now = nowIso();
    const today = vnDate(new Date());

    const tx = disbursement.transactionId
      ? await db
          .select({
            id: personalTransactions.id,
            walletId: personalTransactions.walletId,
            type: personalTransactions.type,
            amount: personalTransactions.amount,
            categoryId: personalTransactions.categoryId,
            assetId: personalTransactions.assetId,
            quantity: personalTransactions.quantity,
            transferId: personalTransactions.transferId,
            date: personalTransactions.date,
            time: personalTransactions.time,
            note: personalTransactions.note,
            currency: personalWallets.currency,
            kind: personalWalletSettings.kind,
          })
          .from(personalTransactions)
          .innerJoin(personalWallets, eq(personalWallets.id, personalTransactions.walletId))
          .leftJoin(personalWalletSettings, eq(personalWalletSettings.walletId, personalWallets.id))
          .where(
            and(
              eq(personalTransactions.id, disbursement.transactionId),
              eq(personalTransactions.userId, user.id),
            ),
          )
          .get()
      : undefined;

    const deleteDisbursement = db
      .delete(personalContractLoanDisbursements)
      .where(
        and(
          eq(personalContractLoanDisbursements.id, disbursement.id),
          eq(personalContractLoanDisbursements.userId, user.id),
        ),
      ) as unknown as BatchItem<'sqlite'>;

    if (tx) {
      const snapshots = await snapshotWithDbTags(db, user.id, [
        {
          id: tx.id,
          walletId: tx.walletId,
          type: tx.type as PersonalEntryType,
          amount: tx.amount,
          currency: tx.currency as CurrencyCode,
          categoryId: tx.categoryId ?? null,
          assetId: tx.assetId ?? null,
          quantity: tx.quantity ?? null,
          transferId: tx.transferId ?? null,
          counterpartWalletId: null,
          date: tx.date,
          time: tx.time ?? null,
          note: tx.note ?? null,
          tags: [],
        },
      ]);
      const snapshot = snapshots.get(tx.id);
      await commitPersonalWrite(db, user.id, () => [
        recordDeletions(db, user.id, eq(personalTransactions.id, tx.id)),
        db.delete(personalTransactionTags).where(eq(personalTransactionTags.transactionId, tx.id)),
        deleteDisbursement,
        db
          .delete(personalTransactions)
          .where(and(eq(personalTransactions.id, tx.id), eq(personalTransactions.userId, user.id))),
        ...walletBalanceDeltaStmts(
          db,
          user.id,
          [
            {
              walletId: tx.walletId,
              netDelta: -signedPersonalAmount(tx.type as PersonalEntryType, tx.amount),
              countDelta: -1,
              needsReplay: walletNeedsReplay({
                currency: tx.currency as CurrencyCode,
                kind: (tx.kind ?? 'everyday') as WalletKind,
              }),
            },
          ],
          now,
        ),
        ...(snapshot
          ? [
              personalActivityStmt(db, {
                userId: user.id,
                action: 'entry_deleted',
                origin: 'loan',
                transactionId: tx.id,
                details: { entry: snapshot },
                device,
                now,
              }),
            ]
          : []),
      ]);
    } else {
      await commitPersonalWrite(db, user.id, () => [deleteDisbursement]);
    }

    const nextBundle: LoadedLoanBundle = {
      ...bundle,
      disbursements: bundle.disbursements.filter((d) => d.id !== disbursement.id),
    };
    const loan = buildLoanView(nextBundle, today).view;

    const resBody: ContractLoanDisbursementDeleteResponse = { loan };
    return c.json(resBody, 200);
  });

  return app;
}
