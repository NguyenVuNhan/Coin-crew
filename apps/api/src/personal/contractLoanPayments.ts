import { Hono } from 'hono';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  personalContractLoanDisbursements,
  personalContractLoanPartDefaults,
  personalContractLoanPayments,
  personalContractLoans,
  personalTags,
  personalTransactions,
  personalTransactionTags,
  personalWallets,
  personalWalletSettings,
} from '@cc/api-db/schema';
import { commitPersonalWrite, recordDeletions } from '@cc/api-db/personalSync';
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
import { buildLoanView, loadLoanBundle, type LoadedLoanBundle } from './contractLoans';
import { parseNote, parseTags } from './entryInput';
import { prepareEntryWrite, walletNeedsReplay } from './entryWrite';
import { ensureFixedCategories, fixedCategoryId } from './fixedCategories';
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

    const db = getDb(c.env);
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

    const db = getDb(c.env);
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
