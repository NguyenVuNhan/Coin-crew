import { Hono } from 'hono';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { requirePersonal } from '@cc/api-auth/personal';
import { getSessionUser } from '@cc/api-auth/session';
import { getDb, type Db } from '@cc/api-db/client';
import type { AppBindings } from '@cc/api-db/env';
import {
  personalContractLoans,
  personalLoanObligations,
  personalLoanSettings,
  personalReservations,
  personalTermDeposits,
} from '@cc/api-db/schema';
import { ApiError } from '@cc/api-util/errors';
import { vnDate } from '@cc/core';
import { DepositReservations } from './depositReservations';
import {
  baselineAnchor, loanAmount, loanOperationInput, loanPrincipalAt, prepareLoanExpenseSnapshot, runLoanOperation,
  type LoadedLoanHistory,
} from './loanHistory';
import { dueView, paidByDue, replaceDues } from './loanObligations';
import { duesFromTerms, parseLoanTerms, prepareLoanTerms } from './loanTerms';
import { loadLoanSavings } from './loanReadiness';
import { loadReservationLedger } from './reservations';
import { personalWriteVersion } from './writeGuards';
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

async function releaseSurplus(
  db: Db, userId: string, reservationId: string, today: string, now: string, surplusSnapshotVersion: number,
) {
  const ledger = await loadReservationLedger(db, userId);
  if (ledger.version !== surplusSnapshotVersion) throw new ApiError('CONFLICT', 409, 'Reserved savings changed');
  const holdings = ledger.holdings.filter((holding) => holding.reservationId === reservationId);
  const archive = (incrementRevision: boolean) => db.update(personalReservations).set({
    archivedAt: now,
    updatedAt: now,
    ...(incrementRevision && { revision: sql`${personalReservations.revision} + 1` }),
  }).where(and(eq(personalReservations.userId, userId), eq(personalReservations.id, reservationId)));
  // A contribution can race settlement even when the purpose has no holdings yet.
  if (!holdings.length) return [archive(true)];
  const ids = new Set(holdings.map(({ id }) => id));
  const moves = ledger.movements.filter((row) => ids.has(row.fromHoldingId ?? '') || ids.has(row.toHoldingId ?? ''));
  const moveIds = new Set(moves.map(({ id }) => id));
  if (ledger.movements.some((row) =>
    row.date > today && (moveIds.has(row.id) || moveIds.has(row.reversesMovementId ?? '')))) {
    throw new ApiError('CONFLICT', 409, 'Resolve future-dated savings movements before releasing this reservation');
  }

  const plan = new DepositReservations(ledger, userId, holdings[0]!.walletId, now);
  const depositIds = new Set(holdings.flatMap((row) => row.depositId && row.releasedAt === null ? [row.depositId] : []));
  if (depositIds.size) {
    const deposits = await db.select().from(personalTermDeposits).where(and(
      eq(personalTermDeposits.userId, userId), eq(personalTermDeposits.status, 'active'),
      sql`${personalTermDeposits.id} IN (SELECT value FROM json_each(${JSON.stringify([...depositIds])}))`,
    ));
    for (const deposit of deposits) plan.assign(deposit, null, today);
  }
  for (const { id, amount, location } of plan.state(today).lots) {
    if (location.purposeId !== reservationId || location.depositId || location.detachedDepositHoldingId) continue;
    plan.move('release', plan.cash(location.walletId, reservationId), plan.cash(location.walletId, null),
      today, [{ lotId: id, amount }], null);
  }
  return [...plan.statements(db), archive(plan.nextMovements.length === 0)];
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
        const { reservationId } = state.settings;
        const termWrites: WriteItem[] = [];
        if (terms) {
          const today = vnDate(new Date(now));
          const loan = { startDate: startDate ?? state.loan.startDate, today };
          const paid = paidByDue(state.payments);
          const rows = duesFromTerms(terms, {
            ...loan, endDate: scheduledEndDate, principal: loanPrincipalAt(state, today),
            saved: state.dues.map((row) => dueView(row, paid.get(row.id))),
          });
          termWrites.push(...await prepareLoanTerms(db, userId, loanId, terms, loan),
            ...replaceDues(db, userId, loanId, now, state.dues, rows));
        }
        return {
          result: { loanId, revision: command.revision + 1 },
          items: () => [
            ...termWrites,
            db.update(personalContractLoans).set({ name, ...(startDate ? { startDate } : {}), updatedAt: now }).where(and(
              eq(personalContractLoans.userId, userId), eq(personalContractLoans.id, loanId))),
            db.update(personalLoanSettings).set({
              monthlyTarget, scheduledEndDate, ...(confirmReview && { needsReview: false }),
            }).where(and(eq(personalLoanSettings.userId, userId), eq(personalLoanSettings.loanId, loanId))),
            ...(reservationId ? [db.update(personalReservations).set({
              name, revision: sql`${personalReservations.revision} + 1`, updatedAt: now,
            }).where(and(eq(personalReservations.userId, userId), eq(personalReservations.id, reservationId),
              ne(personalReservations.name, name)))] : []),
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
    const { confirmSettlement, cancelFutureDues, surplus } = body;
    const expectedSurplus = loanAmount(body.expectedSurplus);
    const surplusSnapshotVersion = loanAmount(body.surplusSnapshotVersion);
    if (confirmSettlement !== true || typeof cancelFutureDues !== 'boolean' || (surplus !== 'keep' && surplus !== 'release')) {
      throw new ApiError('VALIDATION', 422, 'Confirm settlement and choose what to do with surplus savings');
    }
    const result = await runLoanOperation(db, userId, loanId, command,
      ['settle-manual', cancelFutureDues, surplus, expectedSurplus, surplusSnapshotVersion], async (state, now) => {
        const today = vnDate(new Date(now));
        if (loanPrincipalAt(state, today) !== 0) {
          throw new ApiError('VALIDATION', 422, 'Loan principal is still outstanding');
        }
        const schedule = settlementSchedule(db, state, today, now, cancelFutureDues);
        const { reservationId } = state.settings;
        const snapshot = await loadLoanSavings(db, userId, { loanId, reservationId }, today, []);
        if (snapshot.totalReserved !== expectedSurplus ||
            (snapshot.version ?? await personalWriteVersion(db, userId)) !== surplusSnapshotVersion) {
          throw new ApiError('CONFLICT', 409, 'Reserved savings changed');
        }
        const release = surplus === 'release' && reservationId
          ? await releaseSurplus(db, userId, reservationId, today, now, surplusSnapshotVersion)
          : [];
        return {
          result: { loanId, revision: command.revision + 1 },
          items: () => [
            prepareLoanExpenseSnapshot(db, userId, surplusSnapshotVersion),
            ...release,
            ...schedule,
            db.update(personalTermDeposits).set({ loanId: null }).where(and(
              eq(personalTermDeposits.userId, userId), eq(personalTermDeposits.loanId, loanId),
              eq(personalTermDeposits.status, 'active'))),
            db.update(personalContractLoans).set({ archivedAt: now, updatedAt: now }).where(and(
              eq(personalContractLoans.userId, userId), eq(personalContractLoans.id, loanId))),
            ...(surplus === 'keep' ? [
              db.update(personalLoanSettings).set({ reservationId: null }).where(and(
                eq(personalLoanSettings.userId, userId), eq(personalLoanSettings.loanId, loanId))),
            ] : []),
          ],
        };
      });
    return c.json(result);
  });

  return app;
}
