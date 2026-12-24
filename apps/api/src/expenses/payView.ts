import { Hono } from 'hono';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { ExpensePayNoRow, ExpensePayView } from '@cc/core-groups';
import type { PaidBy } from '@cc/core';
import {
  CLIENT_DATE_HEADER,
  MAX_AMOUNT,
  expenseRemaining,
  isFundPaid,
  isPlanningExpense,
  linkedPaid,
  statusForNewPayment,
} from '@cc/core';
import { expenseShareOf, rowSlots, slotTiles } from '@cc/core-groups';
import { pairwiseTransfers } from '@cc/api-domain';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import { accountMergeRequests, participants, paymentKeys, transactions, transactionShares, trips } from '@cc/api-db/schema';
import { assertWritable, resolveActor, type ResolvedActor } from '@cc/api-auth/actor';
import { guardedTripWrite } from '@cc/api-db/commit';
import { buildPayInfo } from '../bank/routes';
import { ApiError, isDbError, validationError } from '@cc/api-util/errors';
import { parseIdempotencyKey } from '@cc/api-util/idempotency';
import { newId, nowIso } from '@cc/api-util/ids';
import { requestToday } from '@cc/api-util/today';
import { dispatchPaymentNotification } from '../notifications/transactionDispatcher';
import { paymentForKey } from '../payments/routes';
import { getSnapshot, toLedger } from '../trips/snapshot';
import { getClaimGrant } from './claimGrant';
import { getFriendGrant } from './friendGrant';

export async function buildExpensePayView(
  db: Db,
  actor: ResolvedActor,
  expenseId: string,
): Promise<ExpensePayView | ExpensePayNoRow> {
  const tripId = actor.trip.id;
  const snapshot = await getSnapshot(db, actor.trip);
  const expense = snapshot.expenses.find(
    (e) =>
      (e.id === expenseId || e.rootId === expenseId) &&
      (e.status === 'approved' || e.status === 'pending') &&
      !isFundPaid(e) &&
      !isPlanningExpense(e),
  );
  if (!expense) {
    throw new ApiError('NOT_FOUND', 404);
  }

  const rootId = expense.rootId ?? expense.id;
  let rowId: string | null = null;
  let viewer: PaidBy | 'claim' = 'self';
  let claimRequestId: string | null = null;

  if (
    actor.participantId &&
    actor.participantId !== expense.payerId &&
    expenseShareOf(expense, actor.participantId) > 0
  ) {
    rowId = actor.participantId;
    viewer = 'self';
  }
  if (!rowId) {
    const grantedId = await getFriendGrant(db, actor.deviceHash, tripId, rootId);
    if (
      grantedId &&
      grantedId !== expense.payerId &&
      expenseShareOf(expense, grantedId) > 0
    ) {
      rowId = grantedId;
      viewer = 'friend';
    }
  }
  let waitingClaim: { participantId: string; requestId: string } | null = null;
  if (!rowId) {
    const claimGrant = await getClaimGrant(db, actor.userId, tripId);
    waitingClaim = claimGrant;
    if (
      claimGrant &&
      claimGrant.participantId !== expense.payerId &&
      expenseShareOf(expense, claimGrant.participantId) > 0
    ) {
      rowId = claimGrant.participantId;
      viewer = 'claim';
      claimRequestId = claimGrant.requestId;
    }
  }

  if (!rowId) {
    if (waitingClaim) {
      const claimed = snapshot.people.find((p) => p.id === waitingClaim.participantId);
      const reqRow = await db
        .select({ expiresAt: accountMergeRequests.expiresAt })
        .from(accountMergeRequests)
        .where(eq(accountMergeRequests.id, waitingClaim.requestId))
        .get();
      if (claimed && reqRow) {
        return { row: null, claim: { name: claimed.name, expiresAt: reqRow.expiresAt } };
      }
    }
    return { row: null };
  }

  const person = snapshot.people.find((p) => p.id === rowId);
  const payer = snapshot.people.find((p) => p.id === expense.payerId);
  if (!person || !payer) {
    return { row: null };
  }

  let claim: { name: string; expiresAt: string } | undefined;
  if (viewer === 'claim' && claimRequestId) {
    const reqRow = await db
      .select({ expiresAt: accountMergeRequests.expiresAt })
      .from(accountMergeRequests)
      .where(eq(accountMergeRequests.id, claimRequestId))
      .get();
    if (reqRow) {
      claim = { name: person.name, expiresAt: reqRow.expiresAt };
    }
  }

  const rowParticipant = await db
    .select({ userId: participants.userId })
    .from(participants)
    .where(eq(participants.id, rowId))
    .get();
  const isMember = rowParticipant ? rowParticipant.userId !== null : person.isMember;

  const ledger = toLedger(snapshot);
  const pairwise = pairwiseTransfers(ledger.order, ledger.expenses, ledger.payments);
  const pairOwed =
    pairwise.find((t) => t.fromId === rowId && t.toId === expense.payerId)?.amount ?? 0;

  const share = expenseShareOf(expense, rowId);
  const paidSum = linkedPaid(snapshot.payments, rootId, rowId);
  let remaining = expenseRemaining(share, paidSum, pairOwed);
  if (actor.trip.roundTransfers === 1 && remaining > 0) {
    remaining = remaining <= 500 ? 0 : Math.round(remaining / 1000) * 1000;
  }
  const slots = rowSlots(expense, rowId);
  const tiles = slotTiles(expense, rowId, person.gender, remaining);

  const pay =
    remaining > 0
      ? await buildPayInfo(db, actor.trip, {
          payerId: rowId,
          toId: expense.payerId,
          amount: remaining,
          snapshot,
          purpose: expense.description,
          senderId: actor.participantId,
        })
      : null;

  const paid = snapshot.payments
    .filter((p) => p.expenseId === rootId && p.fromId === rowId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => ({
      paymentId: p.id,
      amount: p.amountConfirmed ?? p.amountClaimed,
      status: p.status,
      paidBy: p.paidBy ?? 'self',
      notArrived: p.notArrived,
      ...(p.claimPending ? { claimPending: true as const } : {}),
    }));

  return {
    expense: {
      id: rootId,
      description: expense.description,
      spentOn: expense.spentOn,
      amount: expense.amount,
      // A foreign-currency expense also shows this row's share in the paid currency; the QR stays VND.
      ...(expense.meta?.fx
        ? {
            fx: {
              currency: expense.meta.fx.currency,
              amount: expense.meta.fx.amount,
              rate: expense.meta.fx.rate,
              rateMode: expense.meta.fx.rateMode,
              shareAmount: expense.meta.fx.shares.find((s) => s.participantId === rowId)?.amount ?? 0,
            },
          }
        : {}),
    },
    payer: {
      id: payer.id,
      name: payer.name,
    },
    row: {
      participantId: rowId,
      name: person.name,
      isMember,
      slots,
      share,
      remaining,
      tiles,
    },
    viewer,
    ...(claim ? { claim } : {}),
    paid,
    pay,
  };
}

export function expensePayRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // GET /trips/:id/expenses/:eid/pay
  app.get('/trips/:id/expenses/:eid/pay', async (c) => {
    const tripId = c.req.param('id');
    const expenseId = c.req.param('eid');
    const actor = await resolveActor(c, tripId);
    const db = getDb(c.env);

    const result = await buildExpensePayView(db, actor, expenseId);
    return c.json(result);
  });

  // POST /trips/:id/expenses/:eid/pay-report
  app.post('/trips/:id/expenses/:eid/pay-report', async (c) => {
    const tripId = c.req.param('id');
    const expenseId = c.req.param('eid');
    const actor = await resolveActor(c, tripId);
    assertWritable(actor.trip);

    if (actor.kind === 'viewer' || actor.participantPending) {
      throw new ApiError('FORBIDDEN', 403);
    }

    let body: { amount?: unknown; paidBy?: unknown; idempotencyKey?: unknown };
    try {
      body = await c.req.json();
    } catch {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    if (!body || typeof body !== 'object') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const idempotencyKey = parseIdempotencyKey(body.idempotencyKey);

    const db = getDb(c.env);
    const view = await buildExpensePayView(db, actor, expenseId);
    if (!view.row) {
      throw new ApiError('FORBIDDEN', 403);
    }

    if (
      typeof body.amount !== 'number' ||
      !Number.isSafeInteger(body.amount) ||
      body.amount < 1 ||
      body.amount > MAX_AMOUNT
    ) {
      throw validationError('amountInvalid', 'Invalid amount');
    }
    const amount = body.amount;

    if (
      view.viewer === 'self' &&
      body.paidBy !== 'self' &&
      body.paidBy !== 'friend'
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    const paidBy: PaidBy =
      view.viewer === 'friend'
        ? 'friend'
        : view.viewer === 'claim'
          ? 'self'
          : (body.paidBy as PaidBy);

    const rowId = view.row.participantId;
    const payerId = view.payer.id;
    const rootId = view.expense.id;

    // Before the remaining check, so a retry of a submit that brought remaining to 0 returns the original payment.
    if (idempotencyKey) {
      const existing = await paymentForKey(db, idempotencyKey, tripId, {
        fromId: rowId,
        toId: payerId,
        amount,
      });
      if (existing) return c.json(existing, 200);
    }

    if (view.row.remaining === 0) {
      throw new ApiError('ALREADY_HANDLED', 409, 'Someone already handled this.');
    }

    if (amount > view.row.remaining) {
      throw validationError('amountInvalid', 'Invalid amount');
    }

    const tripParticipants = await db
      .select()
      .from(participants)
      .where(
        and(
          eq(participants.tripId, tripId),
          inArray(participants.id, [rowId, payerId]),
          inArray(participants.status, ['active', 'left']),
        ),
      );

    const fromP = tripParticipants.find((p) => p.id === rowId);
    const toP = tripParticipants.find((p) => p.id === payerId);
    if (!fromP || !toP) {
      throw new ApiError('VALIDATION', 422, 'Participants must be active members of the trip');
    }

    const receiverIsMember = toP.userId !== null && toP.status === 'active';
    const payerIsMember = fromP.userId !== null && fromP.status === 'active';

    let status: 'says_paid' | 'confirmed';
    let claimRequestId: string | null = null;
    if (view.viewer === 'claim') {
      const claimGrant = await getClaimGrant(db, actor.userId, tripId);
      if (!claimGrant || claimGrant.participantId !== rowId) {
        throw new ApiError('FORBIDDEN', 403);
      }
      claimRequestId = claimGrant.requestId;
      status = 'says_paid';
    } else if (view.viewer === 'self') {
      const s = statusForNewPayment({
        actorId: rowId,
        fromId: rowId,
        toId: payerId,
        receiverIsMember,
        payerIsMember,
      });
      if (s === 'forbidden') {
        throw new ApiError('FORBIDDEN', 403);
      }
      status = s;
    } else {
      status = receiverIsMember ? 'says_paid' : 'confirmed';
    }

    const paidSum = view.paid
      .filter((p) => !p.notArrived && (p.status === 'says_paid' || p.status === 'confirmed'))
      .reduce((sum, p) => sum + p.amount, 0);
    const maxAllowedPaid = paidSum + view.row.remaining;

    const paymentId = newId();
    const now = nowIso();
    const spentOn = requestToday(c.req.header(CLIENT_DATE_HEADER));
    const metaJson = JSON.stringify({ expenseId: rootId, paidBy });

    const guard = db
      .update(trips)
      .set({ version: trips.version })
      .where(
        and(
          eq(trips.id, tripId),
          sql`(SELECT coalesce(sum(coalesce(amount_confirmed, amount)), 0) FROM transactions WHERE trip_id = ${tripId} AND type = 'payment' AND is_latest = 1 AND payer_id = ${rowId} AND json_extract(meta_json, '$.expenseId') = ${rootId} AND status IN ('says_paid', 'confirmed') AND not_arrived_at IS NULL) + ${amount} <= ${maxAllowedPaid}`,
        ),
      );

    const paymentRow = db.insert(transactions).values({
      id: paymentId,
      rootId: paymentId,
      parentId: null,
      isLatest: 1,
      tripId,
      type: 'payment',
      description: '',
      amount,
      amountConfirmed: status === 'confirmed' ? amount : null,
      currency: 'VND',
      spentOn,
      payerId: rowId,
      toId: payerId,
      splitMode: 'equal',
      status,
      rejectReason: null,
      notArrivedAt: null,
      disabledByUserId: null,
      createdByParticipantId: rowId,
      createdByDevice: actor.deviceHash,
      confirmedByParticipantId: status === 'confirmed' ? actor.participantId : null,
      metaJson,
      claimRequestId,
      createdAt: now,
      updatedAt: now,
    });

    const shareRow = db.insert(transactionShares).values({
      transactionId: paymentId,
      participantId: payerId,
      inputValue: amount,
      amount,
    });

    const keyRow = idempotencyKey
      ? [db.insert(paymentKeys).values({ key: idempotencyKey, tripId, paymentId, createdAt: now })]
      : [];

    try {
      await guardedTripWrite(db, tripId, guard, [...keyRow, paymentRow, shareRow], {
        action: 'payment_recorded',
        actorParticipantId: actor.participantId,
        actorUserId: actor.userId,
        actorDevice: actor.deviceHash,
        details: {
          fromId: rowId,
          toId: payerId,
          amount,
          status,
          expenseId: rootId,
        },
      });
    } catch (err) {
      if (
        idempotencyKey &&
        (isDbError(err, 'UNIQUE constraint failed: payment_keys.key') ||
          (err instanceof ApiError && err.code === 'ALREADY_HANDLED'))
      ) {
        const existing = await paymentForKey(db, idempotencyKey, tripId, {
          fromId: rowId,
          toId: payerId,
          amount,
        });
        if (existing) return c.json(existing, 200);
      }
      throw err;
    }

    if (status === 'says_paid') {
      await dispatchPaymentNotification(c, 'says_paid', paymentId, {
        actorUserId: actor.userId,
        actorParticipantId: actor.participantId,
      });
    }

    return c.json({ paymentId, status }, 201);
  });

  return app;
}
