import { Hono } from 'hono';
import { and, eq, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { requirePersonal } from '@cc/api-auth/personal';
import { getSessionUser } from '@cc/api-auth/session';
import { getDb, type Db } from '@cc/api-db/client';
import type { AppBindings } from '@cc/api-db/env';
import {
  personalContractLoans,
  personalLoanObligations,
  personalLoanSettings,
} from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { vnDate } from '@cc/core';
import { interestAccrualStart, lastProtectedInterestDate } from '@cc/core-loans';
import { unlinkSettledStmts } from './depositLoans';
import {
  baselineAnchor, historyPayments, loanAmount, loanOperationInput, loanPrincipalAt, runLoanOperation,
  type LoadedLoanHistory,
} from './loanHistory';
import { dueView, paidByDue, replaceDues } from './loanObligations';
import { assertCompatibleLegacyTermsEdit, duesFromTerms, parseLoanTerms, prepareLoanTerms } from './loanTerms';
import { name1to40, parseJson, requireDate } from './validate';

type WriteItem = BatchItem<'sqlite'>;

function requireBody(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
  return value as Record<string, unknown>;
}

function settlementSchedule(
  db: Db, state: LoadedLoanHistory, today: string, now: string, cancelFutureDues: boolean,
): WriteItem[] {
  const paid = new Map<string, { principal: number; interest: number; interestThroughToday: number }>();
  for (const payment of state.payments) {
    if (!payment.obligationId) continue;
    const total = paid.get(payment.obligationId) ?? { principal: 0, interest: 0, interestThroughToday: 0 };
    total.principal += payment.principal;
    total.interest += payment.interest;
    if (payment.date <= today) total.interestThroughToday += payment.interest;
    paid.set(payment.obligationId, total);
  }

  const removed: string[] = [];
  const retained: { id: string; principal: number; interest: number }[] = [];
  for (const row of state.dues) {
    const total = paid.get(row.id);
    if (row.date <= today) {
      if (row.interest > (total?.interestThroughToday ?? 0)) {
        throw new ApiError('VALIDATION', 422, 'Interest is still due on the loan');
      }
      continue;
    }
    if (row.principal <= (total?.principal ?? 0) && row.interest <= (total?.interest ?? 0)) continue;
    if (!cancelFutureDues) throw new ApiError('VALIDATION', 422, 'Confirm cancellation of remaining future dues');
    // Keep the date and row ID if a payment references this due.
    if (total) retained.push({ id: row.id, principal: total.principal, interest: total.interest });
    else removed.push(row.id);
  }

  const owner = and(eq(personalLoanObligations.userId, state.loan.userId), eq(personalLoanObligations.loanId, state.loan.id));
  const items: WriteItem[] = [];
  if (removed.length) {
    items.push(db.delete(personalLoanObligations).where(and(owner,
      sql`${personalLoanObligations.id} IN (SELECT value FROM json_each(${JSON.stringify(removed)}))`)));
  }
  if (retained.length) {
    const rows = JSON.stringify(retained);
    items.push(db.update(personalLoanObligations).set({
      principal: sql`(SELECT json_extract(value, '$.principal') FROM json_each(${rows}) WHERE json_extract(value, '$.id') = ${personalLoanObligations.id})`,
      interest: sql`(SELECT json_extract(value, '$.interest') FROM json_each(${rows}) WHERE json_extract(value, '$.id') = ${personalLoanObligations.id})`,
      updatedAt: now,
    }).where(and(owner, sql`${personalLoanObligations.id} IN (SELECT json_extract(value, '$.id') FROM json_each(${rows}))`)));
  }
  return items;
}

export function loanSettingsRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.patch('/me/personal/loans/:id/manual', requirePersonal, async (c) => {
    const { id: userId } = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const loanId = c.req.param('id');
    const body = requireBody(await parseJson(c));
    const command = loanOperationInput({ requestId: body.requestId, revision: body.revision });
    const name = name1to40(body.name);
    const monthlyTarget = loanAmount(body.monthlyTarget);
    const scheduledEndDate = body.scheduledEndDate === null ? null : requireDate(body.scheduledEndDate);
    const startDate = body.startDate === undefined ? undefined : requireDate(body.startDate);
    if (body.confirmReview !== undefined && typeof body.confirmReview !== 'boolean') {
      throw new ApiError('VALIDATION', 422, 'Invalid review confirmation');
    }
    const confirmReview = body.confirmReview === true;
    const terms = parseLoanTerms(body.terms);
    const result = await runLoanOperation(db, userId, loanId, command,
      ['update-manual', name, monthlyTarget, scheduledEndDate, startDate ?? null, confirmReview,
        ...(terms ? [terms] : [])], async (state, now) => {
        if (scheduledEndDate && scheduledEndDate < baselineAnchor(state).date) {
          throw new ApiError('VALIDATION', 422, 'Scheduled end date is before opening date');
        }
        const termWrites: WriteItem[] = [];
        let flagUnlinkedInterest = false;
        if (terms) {
          assertCompatibleLegacyTermsEdit(state.loan.interestJson, terms);
          const today = vnDate(new Date(now));
          const loan = { startDate: startDate ?? state.loan.startDate, today };
          const paid = paidByDue(state.payments);
          const savedViews = state.dues.map((row) => dueView(row, paid.get(row.id)));
          const rows = duesFromTerms(terms, {
            ...loan, endDate: scheduledEndDate, principal: loanPrincipalAt(state, today),
            saved: savedViews,
          });
          if (terms.interest) {
            const lastProtected = lastProtectedInterestDate(savedViews, today);
            const accrualStart = interestAccrualStart({
              startDate: loan.startDate, interest: terms.interest, saved: savedViews, today,
            });
            flagUnlinkedInterest = historyPayments(state).some((payment) =>
              !payment.obligationId && payment.interest > 0 &&
              (lastProtected !== null ? payment.date > lastProtected : payment.date >= accrualStart),
            );
          }
          termWrites.push(...await prepareLoanTerms(db, userId, loanId, terms, { ...loan, endDate: scheduledEndDate! }),
            ...replaceDues(db, userId, loanId, now, state.dues, rows));
        }
        return {
          result: { loanId, revision: command.revision + 1 },
          items: () => [
            ...termWrites,
            db.update(personalContractLoans).set({ name, ...(startDate ? { startDate } : {}), updatedAt: now }).where(and(
              eq(personalContractLoans.userId, userId), eq(personalContractLoans.id, loanId))),
            db.update(personalLoanSettings).set({
              monthlyTarget, scheduledEndDate,
              ...(confirmReview ? { needsReview: false } : flagUnlinkedInterest ? { needsReview: true } : {}),
            }).where(and(eq(personalLoanSettings.userId, userId), eq(personalLoanSettings.loanId, loanId))),
          ],
        };
      });
    return c.json(result);
  });

  app.post('/me/personal/loans/:id/settle', requirePersonal, async (c) => {
    const { id: userId } = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const loanId = c.req.param('id');
    const body = requireBody(await parseJson(c));
    const command = loanOperationInput({ requestId: body.requestId, revision: body.revision });
    const { confirmSettlement, cancelFutureDues } = body;
    if (confirmSettlement !== true || typeof cancelFutureDues !== 'boolean') {
      throw new ApiError('VALIDATION', 422, 'Confirm settlement and specify whether to cancel future dues');
    }
    const result = await runLoanOperation(db, userId, loanId, command,
      // Old surplus fields are ignored except when identifying retries.
      ['settle-manual', cancelFutureDues, body.surplus ?? null, body.expectedSurplus ?? null,
        body.surplusSnapshotVersion ?? null], async (state, now) => {
        const today = vnDate(new Date(now));
        if (loanPrincipalAt(state, today) !== 0) {
          throw new ApiError('VALIDATION', 422, 'Loan principal is still outstanding');
        }
        const schedule = settlementSchedule(db, state, today, now, cancelFutureDues);
        return {
          result: { loanId, revision: command.revision + 1 },
          items: () => [
            ...schedule,
            ...unlinkSettledStmts(db, userId, loanId),
            db.update(personalContractLoans).set({ archivedAt: now, updatedAt: now }).where(and(
              eq(personalContractLoans.userId, userId), eq(personalContractLoans.id, loanId))),
          ],
        };
      });
    return c.json(result);
  });

  return app;
}
