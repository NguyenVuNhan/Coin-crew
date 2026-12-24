import type { Context } from 'hono';
import { Hono } from 'hono';
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { MyBankResponse, PayInfo } from '@cc/core-groups';
import { buildTransferNote, buildVietQrPayload, SETTLE_PURPOSE } from '@cc/api-domain';
import { can, toTransferNote } from '@cc/core-groups';
import { equalBillShare, findBank, isFundPaid, isPlanningExpense, maskAccountNumber, snapResidual } from '@cc/core';
import type { AppBindings } from '@cc/api-db/env';
import type { Db } from '@cc/api-db/client';
import { getDb } from '@cc/api-db/client';
import { activity, bankDetails, participants, trips } from '@cc/api-db/schema';
import { getSessionUser, requireUser } from '@cc/api-auth/session';
import { assertWritable, resolveActor, type TripRow } from '@cc/api-auth/actor';
import { ensure } from '@cc/api-auth/guard';
import { commitTripWrite, guardedTripWrite } from '@cc/api-db/commit';
import { ApiError, validationError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import { getSnapshot, type TripSnapshot } from '../trips/snapshot';

async function parseJson<T>(c: Context): Promise<T> {
  try {
    return await c.req.json<T>();
  } catch {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
}

interface ValidatedBankInput {
  bin: string;
  accountNumber: string;
  holderName: string;
}

function validateBankInput(body: unknown): ValidatedBankInput {
  if (!body || typeof body !== 'object') {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }

  const input = body as Record<string, unknown>;

  if (input.consent !== true) {
    throw new ApiError('VALIDATION', 422, 'Consent is required');
  }

  if (typeof input.bin !== 'string' || !findBank(input.bin)) {
    throw new ApiError('VALIDATION', 422, 'Invalid bank BIN');
  }

  if (typeof input.accountNumber !== 'string' || !/^\d{6,19}$/.test(input.accountNumber)) {
    throw validationError('bankAccountNumber', 'Invalid account number');
  }

  if (typeof input.holderName !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid holder name');
  }

  const holderName = toTransferNote(input.holderName, 50);
  if (!holderName) {
    throw validationError('bankHolderName', 'Invalid holder name');
  }

  return {
    bin: input.bin,
    accountNumber: input.accountNumber,
    holderName,
  };
}

const ACTIVITY_ROWS_PER_INSERT = 12; // 8 columns (<= 100 D1 bind params)
const TRIP_IDS_PER_UPDATE = 90;

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function saveMemberBank(
  db: Db,
  userId: string,
  input: ValidatedBankInput,
  deviceHash: string | null,
): Promise<void> {
  const now = nowIso();

  const updateReplaced = db
    .update(bankDetails)
    .set({ status: 'replaced' })
    .where(
      and(
        eq(bankDetails.userId, userId),
        inArray(bankDetails.status, ['approved', 'pending']),
      ),
    );

  const insertApproved = db.insert(bankDetails).values({
    id: newId(),
    userId,
    participantId: null,
    bin: input.bin,
    accountNumber: input.accountNumber,
    holderName: input.holderName,
    status: 'approved',
    approvedByUserId: userId,
    consentAt: now,
    createdAt: now,
  });

  const memberParticipants = await db
    .select({
      tripId: participants.tripId,
      participantId: participants.id,
    })
    .from(participants)
    .innerJoin(trips, eq(trips.id, participants.tripId))
    .where(
      and(
        eq(participants.userId, userId),
        eq(participants.status, 'active'),
        isNull(trips.archivedAt),
      ),
    );

  const tripMap = new Map<string, string>();
  for (const p of memberParticipants) {
    if (!tripMap.has(p.tripId)) {
      tripMap.set(p.tripId, p.participantId);
    }
  }

  const tripsList = Array.from(tripMap.entries()).map(([tripId, participantId]) => ({
    tripId,
    participantId,
  }));

  if (tripsList.length === 0) {
    await db.batch([updateReplaced, insertApproved] as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
    return;
  }

  const activeTripIds = tripsList.map((t) => t.tripId);
  const detailsJson = JSON.stringify({ member: true });
  const activities = tripsList.map((item) => ({
    id: newId(),
    tripId: item.tripId,
    actorParticipantId: item.participantId,
    actorUserId: userId,
    actorDevice: deviceHash,
    action: 'bank_submitted' as const,
    detailsJson,
    createdAt: now,
  }));

  const queries: BatchItem<'sqlite'>[] = [updateReplaced, insertApproved];
  for (const ids of chunks(activeTripIds, TRIP_IDS_PER_UPDATE)) {
    queries.push(
      db
        .update(trips)
        .set({ version: sql`${trips.version} + 1` })
        .where(inArray(trips.id, ids)),
    );
  }
  for (const rows of chunks(activities, ACTIVITY_ROWS_PER_INSERT)) {
    queries.push(db.insert(activity).values(rows));
  }

  await db.batch(queries as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]);
}

/** The guest whose bank details a member manages: an active person in this trip without an account. */
async function guestTarget(db: Db, tripId: string, participantId: string): Promise<string> {
  const person = await db
    .select({ id: participants.id, userId: participants.userId })
    .from(participants)
    .where(
      and(
        eq(participants.id, participantId),
        eq(participants.tripId, tripId),
        eq(participants.status, 'active'),
      ),
    )
    .get();

  if (!person) {
    throw new ApiError('NOT_FOUND', 404);
  }
  if (person.userId !== null) {
    throw new ApiError('FORBIDDEN', 403, 'Members manage their own bank details.');
  }
  return person.id;
}

function liveGuestBank(participantId: string) {
  return and(
    eq(bankDetails.participantId, participantId),
    inArray(bankDetails.status, ['approved', 'pending']),
  );
}

export function bankRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // GET /me/bank
  app.get('/me/bank', requireUser, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const row = await db
      .select({
        bin: bankDetails.bin,
        accountNumber: bankDetails.accountNumber,
        holderName: bankDetails.holderName,
      })
      .from(bankDetails)
      .where(
        and(
          eq(bankDetails.userId, user.id),
          eq(bankDetails.status, 'approved'),
        ),
      )
      .orderBy(desc(bankDetails.createdAt))
      .get();

    return c.json<MyBankResponse | null>(row ?? null);
  });

  // PUT /me/bank
  app.put('/me/bank', requireUser, async (c) => {
    const user = (await getSessionUser(c))!;
    const body = await parseJson<unknown>(c);
    const input = validateBankInput(body);
    const db = getDb(c.env);
    const deviceHash = c.get('deviceHash') ?? null;

    await saveMemberBank(db, user.id, input, deviceHash);
    return c.body(null, 204);
  });

  // PUT /trips/:id/bank
  app.put('/trips/:id/bank', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'set_own_bank');

    if (!actor.participantId) {
      throw new ApiError('FORBIDDEN', 403, 'Pick your name first.');
    }

    const body = await parseJson<unknown>(c);
    const input = validateBankInput(body);

    const db = getDb(c.env);

    if (actor.kind === 'member' && actor.userId) {
      await saveMemberBank(db, actor.userId, input, actor.deviceHash);
      return c.body(null, 204);
    }

    // Guests: replace details while they wait; once approved, only a member changes them.
    const approved = await db
      .select({ id: bankDetails.id })
      .from(bankDetails)
      .where(
        and(
          eq(bankDetails.participantId, actor.participantId),
          eq(bankDetails.status, 'approved'),
        ),
      )
      .get();
    if (!can(actor, 'set_own_bank', { bankApproved: approved !== undefined })) {
      throw new ApiError('FORBIDDEN', 403, 'Ask a member to change your bank details.');
    }

    const now = nowIso();
    const updatePending = db
      .update(bankDetails)
      .set({ status: 'replaced' })
      .where(
        and(
          eq(bankDetails.participantId, actor.participantId),
          eq(bankDetails.status, 'pending'),
        ),
      );

    const insertPending = db.insert(bankDetails).values({
      id: newId(),
      participantId: actor.participantId,
      userId: null,
      bin: input.bin,
      accountNumber: input.accountNumber,
      holderName: input.holderName,
      status: 'pending',
      consentAt: now,
      createdAt: now,
    });

    await commitTripWrite(db, tripId, [updatePending, insertPending], {
      action: 'bank_submitted',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { participantId: actor.participantId },
    });

    return c.body(null, 204);
  });

  // PUT /trips/:id/people/:pid/bank: a member saves a guest's details; they count straight away.
  app.put('/trips/:id/people/:pid/bank', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'manage_bank');

    const db = getDb(c.env);
    const participantId = await guestTarget(db, tripId, c.req.param('pid'));
    const input = validateBankInput(await parseJson<unknown>(c));
    const now = nowIso();

    const replaceLive = db
      .update(bankDetails)
      .set({ status: 'replaced' })
      .where(liveGuestBank(participantId));

    const insertApproved = db.insert(bankDetails).values({
      id: newId(),
      participantId,
      userId: null,
      bin: input.bin,
      accountNumber: input.accountNumber,
      holderName: input.holderName,
      status: 'approved',
      approvedByUserId: actor.userId,
      consentAt: now,
      createdAt: now,
    });

    await commitTripWrite(db, tripId, [replaceLive, insertApproved], {
      action: 'bank_set',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { participantId },
    });

    return c.body(null, 204);
  });

  // DELETE /trips/:id/people/:pid/bank: a member removes a guest's details (approved or waiting).
  app.delete('/trips/:id/people/:pid/bank', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'manage_bank');

    const db = getDb(c.env);
    const participantId = await guestTarget(db, tripId, c.req.param('pid'));

    const live = await db
      .select({ id: bankDetails.id })
      .from(bankDetails)
      .where(liveGuestBank(participantId))
      .get();
    if (!live) {
      throw new ApiError('NOT_FOUND', 404);
    }

    const removeLive = db
      .update(bankDetails)
      .set({ status: 'removed' })
      .where(liveGuestBank(participantId));

    await commitTripWrite(db, tripId, [removeLive], {
      action: 'bank_removed',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { participantId },
    });

    return c.body(null, 204);
  });

  // POST /trips/:id/bank/:bid/approve
  app.post('/trips/:id/bank/:bid/approve', async (c) => {
    const tripId = c.req.param('id');
    const bid = c.req.param('bid');
    const actor = await resolveActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'approve');

    const db = getDb(c.env);
    const row = await db
      .select({
        id: bankDetails.id,
        participantId: bankDetails.participantId,
      })
      .from(bankDetails)
      .innerJoin(participants, eq(bankDetails.participantId, participants.id))
      .where(
        and(
          eq(bankDetails.id, bid),
          eq(participants.tripId, tripId),
        ),
      )
      .get();

    if (!row || !row.participantId) {
      throw new ApiError('NOT_FOUND', 404);
    }

    const guard = db
      .update(bankDetails)
      .set({
        status: 'approved',
        approvedByUserId: actor.userId,
      })
      .where(
        and(
          eq(bankDetails.id, bid),
          eq(bankDetails.status, 'pending'),
        ),
      );

    const replaceOthers = db
      .update(bankDetails)
      .set({ status: 'replaced' })
      .where(
        and(
          eq(bankDetails.participantId, row.participantId),
          eq(bankDetails.status, 'approved'),
          ne(bankDetails.id, bid),
        ),
      );

    await guardedTripWrite(db, tripId, guard, [replaceOthers], {
      action: 'bank_approved',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { participantId: row.participantId },
    });

    return c.body(null, 204);
  });

  // POST /trips/:id/bank/:bid/reject
  app.post('/trips/:id/bank/:bid/reject', async (c) => {
    const tripId = c.req.param('id');
    const bid = c.req.param('bid');
    const actor = await resolveActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'approve');

    const db = getDb(c.env);
    const row = await db
      .select({
        id: bankDetails.id,
        participantId: bankDetails.participantId,
      })
      .from(bankDetails)
      .innerJoin(participants, eq(bankDetails.participantId, participants.id))
      .where(
        and(
          eq(bankDetails.id, bid),
          eq(participants.tripId, tripId),
        ),
      )
      .get();

    if (!row || !row.participantId) {
      throw new ApiError('NOT_FOUND', 404);
    }

    const guard = db
      .update(bankDetails)
      .set({
        status: 'rejected',
      })
      .where(
        and(
          eq(bankDetails.id, bid),
          eq(bankDetails.status, 'pending'),
        ),
      );

    await guardedTripWrite(db, tripId, guard, [], {
      action: 'bank_rejected',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { participantId: row.participantId },
    });

    return c.body(null, 204);
  });

  // GET /trips/:id/pay/:toId
  app.get('/trips/:id/pay/:toId', async (c) => {
    const tripId = c.req.param('id');
    const toId = c.req.param('toId');
    const actor = await resolveActor(c, tripId);
    const db = getDb(c.env);

    const toParticipant = await db
      .select()
      .from(participants)
      .where(
        and(
          eq(participants.id, toId),
          eq(participants.tripId, tripId),
          // Someone who left can still be paid what they are owed.
          inArray(participants.status, ['active', 'pending', 'left']),
        ),
      )
      .get();

    if (!toParticipant) {
      throw new ApiError('NOT_FOUND', 404);
    }

    const self = actor.participantId === toId;

    // ?from=<payer>: the receiver asks for their own bank details and QR for one specific payer.
    // Without it, the caller is the payer.
    const fromParam = c.req.query('from');
    const forPayer = fromParam !== undefined;
    let payerId = actor.participantId;
    if (forPayer) {
      if (!self) {
        throw new ApiError('FORBIDDEN', 403);
      }
      const fromParticipant = await db
        .select({ id: participants.id })
        .from(participants)
        .where(
          and(
            eq(participants.id, fromParam),
            eq(participants.tripId, tripId),
            inArray(participants.status, ['active', 'pending', 'left']),
          ),
        )
        .get();
      if (!fromParticipant || fromParticipant.id === toId) {
        throw new ApiError('NOT_FOUND', 404);
      }
      payerId = fromParticipant.id;
    }

    const isBill = c.req.query('bill') === '1';
    const snapshot = await getSnapshot(db, actor.trip);

    const expenseIdParam = c.req.query('expense');
    if (expenseIdParam) {
      const exp = snapshot.expenses.find((e) => e.id === expenseIdParam || e.rootId === expenseIdParam);
      if (exp && isPlanningExpense(exp)) {
        throw new ApiError('NOT_FOUND', 404, 'Planning session cannot be paid yet');
      }
    }

    const suggestion = snapshot.suggestions.find(
      (s) => s.fromId === payerId && s.toId === toId,
    );

    // A "says paid" payment removes the debt from the suggestions, but the payer still needs this screen
    // (and the receiver's details) while it waits for confirmation.
    const waiting = snapshot.payments.some((p) => p.status === 'says_paid' && p.fromId === payerId && p.toId === toId);
    // A fund-paid expense names the admin who recorded it, but nobody owes them for it.
    const isExpensePayer = isBill && snapshot.expenses.some(
      (e) => e.payerId === toId && (e.status === 'approved' || e.status === 'pending') && !isFundPaid(e) && !isPlanningExpense(e),
    );
    ensure(actor, 'view_bank', { owesTo: self || suggestion !== undefined || waiting, isExpensePayer });

    const amount = self && !forPayer ? 0 : (suggestion?.amount ?? 0);
    const info = await buildPayInfo(db, actor.trip, {
      payerId,
      toId,
      amount,
      snapshot,
      forPayer,
      bill: isBill ? { expenseId: expenseIdParam } : undefined,
    });

    return c.json<PayInfo>(info);
  });

  return app;
}

export async function buildPayInfo(
  db: Db,
  trip: TripRow,
  opts: {
    payerId: string | null;
    toId: string;
    amount: number;
    snapshot: TripSnapshot;
    forPayer?: boolean;
    bill?: { expenseId?: string };
    /** Why the money moves; defaults to SETTLE (the bill QR uses the expense name). */
    purpose?: string;
    /** The person paying, when someone else pays on their behalf (they become the note's "for"). */
    senderId?: string | null;
  },
): Promise<PayInfo> {
  const { payerId, toId, snapshot, forPayer, bill } = opts;
  let amount = opts.amount;

  const toParticipant = await db
    .select()
    .from(participants)
    .where(
      and(
        eq(participants.id, toId),
        eq(participants.tripId, trip.id),
        inArray(participants.status, ['active', 'pending', 'left']),
      ),
    )
    .get();

  if (!toParticipant) {
    throw new ApiError('NOT_FOUND', 404);
  }

  let approvedRow: typeof bankDetails.$inferSelect | undefined;
  let guestHasPending = false;

  if (toParticipant.userId !== null) {
    approvedRow = await db
      .select()
      .from(bankDetails)
      .where(
        and(
          eq(bankDetails.userId, toParticipant.userId),
          eq(bankDetails.status, 'approved'),
        ),
      )
      .get();
  } else {
    approvedRow = await db
      .select()
      .from(bankDetails)
      .where(
        and(
          eq(bankDetails.participantId, toParticipant.id),
          eq(bankDetails.status, 'approved'),
        ),
      )
      .get();

    if (!approvedRow) {
      const pendingRow = await db
        .select({ id: bankDetails.id })
        .from(bankDetails)
        .where(
          and(
            eq(bankDetails.participantId, toParticipant.id),
            eq(bankDetails.status, 'pending'),
          ),
        )
        .get();
      guestHasPending = pendingRow !== undefined;
    }
  }

  const bankState: PayInfo['bankState'] = approvedRow
    ? 'ok'
    : (guestHasPending ? 'pending' : 'none');

  const bank: PayInfo['bank'] = approvedRow
    ? {
        bin: approvedRow.bin,
        bankName: findBank(approvedRow.bin)?.shortName ?? approvedRow.bin,
        accountNumber: approvedRow.accountNumber,
        accountNumberMasked: maskAccountNumber(approvedRow.accountNumber),
        holderName: approvedRow.holderName,
      }
    : null;

  const nameOf = (id: string | null | undefined) => (id ? snapshot.people.find((p) => p.id === id)?.name ?? null : null);
  const billExpenseName = bill?.expenseId
    ? snapshot.expenses.find((e) => e.id === bill.expenseId || e.rootId === bill.expenseId)?.description
    : undefined;
  const senderId = opts.senderId && opts.senderId !== payerId ? opts.senderId : payerId;
  // The transfer note: who sends, who it is for, the group and why (shown as "refCode" in the API).
  const refCode = payerId && payerId !== toId
    ? buildTransferNote({
        sender: nameOf(senderId),
        forName: senderId !== payerId ? nameOf(payerId) : null,
        group: trip.name,
        purpose: opts.purpose ?? billExpenseName ?? (bill ? null : SETTLE_PURPOSE),
      })
    : '';

  const self = payerId === toId;
  // The payer's screen keeps its QR while a payment waits for confirmation (amount 0); the receiver's
  // QR only exists while something is owed.
  let payload: string | null = null;
  if (bill) {
    // The bill of one expense this person paid asks for the share when everyone owes the same.
    const expenseId = bill.expenseId;
    if (expenseId) {
      const exp = snapshot.expenses.find((e) => e.id === expenseId || e.rootId === expenseId);
      if (exp && isPlanningExpense(exp)) {
        throw new ApiError('NOT_FOUND', 404, 'Planning session cannot be paid yet');
      }
    }
    const billExpense = expenseId
      ? snapshot.expenses.find(
          (e) =>
            (e.id === expenseId || e.rootId === expenseId) &&
            e.payerId === toId &&
            (e.status === 'approved' || e.status === 'pending') &&
            !isFundPaid(e) &&
            !isPlanningExpense(e),
        )
      : undefined;
    let billAmount = billExpense ? (equalBillShare(billExpense) ?? 0) : 0;
    if (trip.roundTransfers === 1 && billAmount > 0) {
      billAmount = snapResidual(billAmount);
    }
    amount = billAmount;
    if (bankState === 'ok' && approvedRow) {
      const billNote = refCode || buildTransferNote({ group: trip.name, purpose: billExpenseName });
      payload = buildVietQrPayload({
        bin: approvedRow.bin,
        accountNumber: approvedRow.accountNumber,
        amount: billAmount,
        note: billNote,
      });
    }
  } else {
    payload =
      bankState === 'ok' && approvedRow && (forPayer ? amount > 0 : !self)
        ? buildVietQrPayload({
            bin: approvedRow.bin,
            accountNumber: approvedRow.accountNumber,
            amount,
            note: refCode,
          })
        : null;
  }

  const inFlight = snapshot.payments.filter(
    (p) =>
      p.status === 'says_paid' &&
      p.fromId === payerId &&
      p.toId === toId,
  );

  return {
    to: {
      id: toParticipant.id,
      name: toParticipant.name,
    },
    amount,
    bankState,
    bank,
    refCode,
    payload,
    inFlight,
  };
}
