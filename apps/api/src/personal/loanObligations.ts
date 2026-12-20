import { Hono } from 'hono';
import { and, asc, desc, eq, isNull, lte, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { requirePersonal } from '@cc/api-auth/personal';
import { getSessionUser } from '@cc/api-auth/session';
import { getDb, type Db } from '@cc/api-db/client';
import type { AppBindings } from '@cc/api-db/env';
import { commitPersonalWrite } from '@cc/api-db/personalSync';
import {
  personalContractLoanDisbursements,
  personalContractLoans,
  personalLoanObligations,
  personalLoanPaymentAllocations,
  personalLoanPrincipalAnchors,
  personalLoanSettings,
  personalReservations,
  personalWriteReceipts,
} from '@cc/api-db/schema';
import { ApiError, isDbError } from '@cc/api-util/errors';
import { newId, nowIso, sha256Hex } from '@cc/api-util/ids';
import { vnDate } from '@cc/core';
import type {
  LoanObligationsInput,
  LoanObligationsResponse,
  LoanObligationView,
  ManualLoanInput,
  ManualLoanResponse,
  ObligationInput,
} from '../../../../libs/shared/core/src/loanObligations';
import { name1to40, parseJson, requireDate } from './validate';

type DueRow = typeof personalLoanObligations.$inferSelect;

function requireObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
  return value as Record<string, unknown>;
}

function wholeNonnegative(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ApiError('VALIDATION', 422, `Invalid ${field}`);
  }
  return value;
}

function requestIdFrom(value: unknown): string {
  if (typeof value !== 'string' || value.length > 128 || !value.trim()) {
    throw new ApiError('VALIDATION', 422, 'Invalid requestId');
  }
  return value;
}

function dueKey(due: ObligationInput): string {
  return `${due.date}:${due.type}`;
}

function parseRows(value: unknown): ObligationInput[] {
  if (!Array.isArray(value)) throw new ApiError('VALIDATION', 422, 'Invalid obligation rows');
  const keys = new Set<string>();
  return value.map((value): ObligationInput => {
    const row = requireObject(value);
    const { type } = row;
    if (type !== 'monthly' && type !== 'annual') {
      throw new ApiError('VALIDATION', 422, 'Invalid obligation type');
    }
    const date = requireDate(row.date);
    const principal = wholeNonnegative(row.principal, 'principal');
    const interest = wholeNonnegative(row.interest, 'interest');
    if ((type === 'monthly' && principal !== 0) || principal + interest === 0 ||
        !Number.isSafeInteger(principal + interest)) {
      throw new ApiError('VALIDATION', 422, 'Invalid obligation amounts');
    }
    const input: ObligationInput = { type, date, principal, interest };
    const key = dueKey(input);
    if (keys.has(key)) throw new ApiError('VALIDATION', 422, 'Duplicate obligation type and date');
    keys.add(key);
    return input;
  }).sort((a, b) => dueKey(a).localeCompare(dueKey(b)));
}

function parseManualLoan(value: unknown): Required<ManualLoanInput> {
  const body = requireObject(value);
  const openingDate = requireDate(body.openingDate);
  const scheduledEndDate = body.scheduledEndDate == null ? null : requireDate(body.scheduledEndDate);
  if (scheduledEndDate && scheduledEndDate < openingDate) {
    throw new ApiError('VALIDATION', 422, 'Scheduled end date is before opening date');
  }
  return {
    requestId: requestIdFrom(body.requestId),
    name: name1to40(body.name),
    openingDate,
    openingPrincipal: wholeNonnegative(body.openingPrincipal, 'opening principal'),
    monthlyTarget: wholeNonnegative(body.monthlyTarget, 'monthly target'),
    scheduledEndDate,
    rows: body.rows === undefined ? [] : parseRows(body.rows),
  };
}

function parseSchedule(value: unknown): LoanObligationsInput {
  const body = requireObject(value);
  return {
    requestId: requestIdFrom(body.requestId),
    revision: wholeNonnegative(body.revision, 'revision'),
    rows: parseRows(body.rows),
  };
}

function scheduleResponse(
  revision: number,
  rows: LoanObligationView[],
  today: string,
  outstanding: bigint,
): LoanObligationsResponse {
  let futurePrincipal = 0n;
  for (const row of rows) {
    if (row.date >= today) futurePrincipal += BigInt(Math.max(0, row.principal - row.paidPrincipal));
  }
  return { revision, rows, futurePrincipalExceedsOutstanding: futurePrincipal > outstanding };
}

async function loadSchedule(db: Db, userId: string, loanId: string, today: string) {
  const [settings, rows, payments, anchors, disbursements] = await db.batch([
    db.select({ revision: personalLoanSettings.revision }).from(personalLoanSettings)
      .where(and(eq(personalLoanSettings.userId, userId), eq(personalLoanSettings.loanId, loanId))),
    db.select().from(personalLoanObligations)
      .where(and(eq(personalLoanObligations.userId, userId), eq(personalLoanObligations.loanId, loanId)))
      .orderBy(asc(personalLoanObligations.date), asc(personalLoanObligations.type)),
    db.select({
      obligationId: personalLoanPaymentAllocations.obligationId,
      principal: personalLoanPaymentAllocations.principal,
      extraPrincipal: personalLoanPaymentAllocations.extraPrincipal,
      interest: personalLoanPaymentAllocations.interest,
      date: personalLoanPaymentAllocations.date,
    }).from(personalLoanPaymentAllocations)
      .where(and(eq(personalLoanPaymentAllocations.userId, userId), eq(personalLoanPaymentAllocations.loanId, loanId))),
    db.select().from(personalLoanPrincipalAnchors)
      .where(and(
        eq(personalLoanPrincipalAnchors.userId, userId), eq(personalLoanPrincipalAnchors.loanId, loanId),
        isNull(personalLoanPrincipalAnchors.reversedAt), lte(personalLoanPrincipalAnchors.date, today),
      ))
      .orderBy(desc(personalLoanPrincipalAnchors.date), desc(personalLoanPrincipalAnchors.createdAt), desc(personalLoanPrincipalAnchors.id))
      .limit(1),
    db.select({ date: personalContractLoanDisbursements.date, amount: personalContractLoanDisbursements.amount })
      .from(personalContractLoanDisbursements)
      .where(and(eq(personalContractLoanDisbursements.userId, userId), eq(personalContractLoanDisbursements.loanId, loanId),
        lte(personalContractLoanDisbursements.date, today))),
  ]);
  const settingsRow = settings[0];
  if (!settingsRow) throw new ApiError('NOT_FOUND', 404, 'Manual loan not found');

  const anchor = anchors[0];
  let outstanding = BigInt(anchor?.principal ?? 0);
  const paid = new Map<string, { principal: number; interest: number }>();
  for (const payment of payments) {
    if (anchor && payment.date > anchor.date && payment.date <= today) {
      outstanding -= BigInt(payment.principal) + BigInt(payment.extraPrincipal);
    }
    if (payment.obligationId) {
      const total = paid.get(payment.obligationId) ?? { principal: 0, interest: 0 };
      total.principal += payment.principal;
      total.interest += payment.interest;
      paid.set(payment.obligationId, total);
    }
  }
  for (const disbursement of disbursements) {
    if (anchor && disbursement.date > anchor.date) outstanding += BigInt(disbursement.amount);
  }
  return {
    revision: settingsRow.revision,
    rows,
    paid,
    outstanding: outstanding < 0n ? 0n : outstanding,
  };
}

function dueView(row: DueRow, paid?: { principal: number; interest: number }): LoanObligationView {
  return {
    id: row.id, type: row.type, date: row.date, principal: row.principal, interest: row.interest,
    paidPrincipal: paid?.principal ?? 0, paidInterest: paid?.interest ?? 0,
  };
}

function dueInsert(db: Db, userId: string, loanId: string, now: string, rows: DueRow[]) {
  // Bind the preview once to keep large recurring schedules within SQLite parameter limits.
  return db.insert(personalLoanObligations).select(sql`
    SELECT json_extract(value, '$.id'), ${userId}, ${loanId},
           json_extract(value, '$.type'), json_extract(value, '$.date'),
           json_extract(value, '$.principal'), json_extract(value, '$.interest'), ${now}, ${now}
    FROM json_each(${JSON.stringify(rows)}) WHERE true
  `).onConflictDoUpdate({
    target: [personalLoanObligations.userId, personalLoanObligations.loanId, personalLoanObligations.type, personalLoanObligations.date],
    set: { principal: sql`excluded.principal`, interest: sql`excluded.interest`, updatedAt: now },
  });
}

async function takeReceipt<T>(db: Db, userId: string, requestId: string, fingerprint: string): Promise<T | undefined> {
  const receipt = await db.select().from(personalWriteReceipts)
    .where(and(eq(personalWriteReceipts.userId, userId), eq(personalWriteReceipts.requestId, requestId)))
    .get();
  if (!receipt) return undefined;
  if (receipt.fingerprint !== fingerprint) {
    throw new ApiError('CONFLICT', 409, 'Request ID was already used for a different write');
  }
  return JSON.parse(receipt.resultJson) as T;
}

async function commitWithReceipt<T>(
  db: Db, userId: string, requestId: string, fingerprint: string, now: string, result: T,
  statements: BatchItem<'sqlite'>[],
  expected?: { loanId: string; revision: number },
): Promise<T> {
  const resultJson = JSON.stringify(result);
  try {
    await commitPersonalWrite(db, userId, () => [
      db.insert(personalWriteReceipts).values({
        userId, requestId, fingerprint, createdAt: now,
        // The receipt's NOT NULL constraint rolls back the batch if the revision moved or vanished.
        resultJson: expected ? sql`CASE WHEN EXISTS (
          SELECT 1 FROM personal_loan_settings
          WHERE user_id = ${userId} AND loan_id = ${expected.loanId} AND revision = ${expected.revision}
        ) THEN ${resultJson} ELSE NULL END` : resultJson,
      }),
      ...statements,
    ]);
    return result;
  } catch (err) {
    const stale = isDbError(err, 'NOT NULL constraint failed: personal_write_receipts.result_json');
    if (stale || isDbError(err, 'UNIQUE constraint failed: personal_write_receipts.user_id, personal_write_receipts.request_id')) {
      const replay = await takeReceipt<T>(db, userId, requestId, fingerprint);
      if (replay !== undefined) return replay;
    }
    if (stale) throw new ApiError('CONFLICT', 409, 'Loan schedule changed');
    throw err;
  }
}

export function loanObligationRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.post('/me/personal/loans/manual', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const { requestId, rows, ...details } = parseManualLoan(await parseJson(c));
    const fingerprint = await sha256Hex(JSON.stringify(['manual-loan', details, rows]));
    const replay = await takeReceipt<ManualLoanResponse>(db, user.id, requestId, fingerprint);
    if (replay) return c.json(replay, 201);

    const now = nowIso();
    const today = vnDate(new Date(now));
    const userId = user.id;
    const loanId = newId();
    const reservationId = newId();
    const dues = rows.map((row) => ({ ...row, id: newId(), userId, loanId, createdAt: now, updatedAt: now }));
    const result: ManualLoanResponse = {
      loan: { id: loanId, reservationId, ...details },
      schedule: scheduleResponse(0, dues.map((row) => dueView(row)), today,
        details.openingDate <= today ? BigInt(details.openingPrincipal) : 0n),
    };
    const statements: BatchItem<'sqlite'>[] = [
      // Keep the required legacy columns inert so the old planner does not invent a timetable.
      db.insert(personalContractLoans).values({
        id: loanId, userId, name: details.name, principal: details.openingPrincipal,
        startDate: details.openingDate, endDate: details.openingDate,
        interestJson: JSON.stringify({ kind: 'dates', dates: [] }), createdAt: now, updatedAt: now,
      }),
      db.insert(personalReservations).values({ id: reservationId, userId, name: details.name, createdAt: now, updatedAt: now }),
      db.insert(personalLoanSettings).values({
        loanId, userId, reservationId, monthlyTarget: details.monthlyTarget, scheduledEndDate: details.scheduledEndDate,
        createdAt: now, updatedAt: now,
      }),
      db.insert(personalLoanPrincipalAnchors).values({
        id: newId(), loanId, userId, date: details.openingDate, principal: details.openingPrincipal,
        kind: 'opening', createdAt: now,
      }),
    ];
    if (dues.length) statements.push(dueInsert(db, userId, loanId, now, dues));
    return c.json(await commitWithReceipt(db, userId, requestId, fingerprint, now, result, statements), 201);
  });

  app.get('/me/personal/loans/:id/obligations', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const today = vnDate(new Date());
    const { revision, rows, paid, outstanding } = await loadSchedule(getDb(c.env), user.id, c.req.param('id'), today);
    return c.json(scheduleResponse(revision, rows.map((row) => dueView(row, paid.get(row.id))), today, outstanding));
  });

  app.put('/me/personal/loans/:id/obligations', requirePersonal, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const userId = user.id;
    const loanId = c.req.param('id');
    const { requestId, revision, rows } = parseSchedule(await parseJson(c));
    const fingerprint = await sha256Hex(JSON.stringify(['loan-schedule', loanId, revision, rows]));
    const replay = await takeReceipt<LoanObligationsResponse>(db, userId, requestId, fingerprint);
    if (replay) return c.json(replay);

    const now = nowIso();
    const today = vnDate(new Date(now));
    const current = await loadSchedule(db, userId, loanId, today);
    if (current.revision !== revision) {
      // A concurrent replay may have committed between the receipt and schedule reads.
      const replay = await takeReceipt<LoanObligationsResponse>(db, userId, requestId, fingerprint);
      if (replay) return c.json(replay);
      throw new ApiError('CONFLICT', 409, 'Loan schedule changed');
    }

    const byKey = new Map(current.rows.map((row) => [dueKey(row), row]));
    const changed: DueRow[] = [];
    const views = rows.map((row) => {
      const key = dueKey(row);
      const existing = byKey.get(key);
      byKey.delete(key);
      const paid = existing && current.paid.get(existing.id);
      if (paid && (row.principal < paid.principal || row.interest < paid.interest)) {
        throw new ApiError('VALIDATION', 422, 'Obligation amounts cannot be smaller than paid amounts');
      }
      const saved = { ...row, id: existing?.id ?? newId(), userId, loanId, createdAt: existing?.createdAt ?? now, updatedAt: now };
      if (!existing || existing.principal !== row.principal || existing.interest !== row.interest) changed.push(saved);
      return dueView(saved, paid);
    });

    const removed = [...byKey.values()].map((row) => row.id);
    if (removed.some((id) => current.paid.has(id))) {
      throw new ApiError('VALIDATION', 422, 'Cannot remove or move an obligation with payment history');
    }
    const result = scheduleResponse(revision + 1, views, today, current.outstanding);
    const statements: BatchItem<'sqlite'>[] = [
      db.update(personalLoanSettings).set({
        revision: result.revision, updatedAt: now,
      }).where(and(eq(personalLoanSettings.userId, userId), eq(personalLoanSettings.loanId, loanId))),
    ];
    if (removed.length) {
      statements.push(db.delete(personalLoanObligations).where(and(
        eq(personalLoanObligations.userId, userId), eq(personalLoanObligations.loanId, loanId),
        sql`${personalLoanObligations.id} IN (SELECT value FROM json_each(${JSON.stringify(removed)}))`,
      )));
    }
    if (changed.length) statements.push(dueInsert(db, userId, loanId, now, changed));
    return c.json(await commitWithReceipt(db, userId, requestId, fingerprint, now, result, statements, { loanId, revision }));
  });

  return app;
}
