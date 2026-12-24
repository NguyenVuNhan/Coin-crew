import type { Context } from 'hono';
import { Hono } from 'hono';
import { and, asc, eq, isNull, max, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { PickerView } from '@cc/core';
import { expenseShareOf, findSimilarNames, rowSlots } from '@cc/core-groups';
import { isFundPaid, isThemeId, normalizeName } from '@cc/core';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import {
  deviceExpenseGrants,
  deviceParticipants,
  membershipRequests,
  mergeProposals,
  participants,
  trips,
  users,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { deviceZaloSub } from '@cc/api-auth/zaloSlots';
import type { ResolvedActor } from '@cc/api-auth/actor';
import { assertWritable, resolveActor } from '@cc/api-auth/actor';
import { ensure } from '@cc/api-auth/guard';
import { commitTripWrite, guardedTripWrite } from '@cc/api-db/commit';
import { ApiError, isDbError, validationError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';
import { pendingProposalFor } from '../proposals/store';
import { getSnapshot } from '../trips/snapshot';
import { mergeParticipants } from './merge';
import { takeOutOfTrip } from './remove';

async function parseJson<T>(c: Context): Promise<T> {
  try {
    return await c.req.json<T>();
  } catch {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
}

async function parseOptionalJson<T>(c: Context): Promise<T | null> {
  try {
    const text = await c.req.text();
    if (!text || text.trim() === '') return null;
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
}

/** A Zalo account id an admin ties a slot to: 1–64 characters. */
function parseZaloSub(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 64) {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
  return value;
}

/** Whoever holds a slot's zalo_sub becomes its member on sign-in, so only group admins set it. */
function ensureMayTieZalo(actor: ResolvedActor): void {
  if (actor.kind !== 'member' || !(Boolean(actor.isAdmin) || actor.isOrganiser)) {
    throw new ApiError('FORBIDDEN', 403);
  }
}

function isZaloSubConflict(err: unknown): boolean {
  return isDbError(err, 'participants.zalo_sub') || isDbError(err, 'participants_trip_zalo_sub_unique');
}

async function zaloSubTaken(db: Db, tripId: string, zaloSub: string): Promise<boolean> {
  const row = await db
    .select({ id: participants.id })
    .from(participants)
    .where(and(eq(participants.tripId, tripId), eq(participants.zaloSub, zaloSub)))
    .get();
  return Boolean(row);
}

async function getActor(c: Context<AppBindings>, tripId: string): Promise<ResolvedActor> {
  const actor = await resolveActor(c, tripId);
  if (actor.kind === 'viewer') {
    throw new ApiError('FORBIDDEN', 403);
  }
  return actor;
}

/** Bind a device's current pick in a trip and conditionally tie its Zalo sub to the slot. */
async function bindDevicePick(
  db: Db,
  deviceHash: string,
  tripId: string,
  participantId: string,
): Promise<void> {
  const now = nowIso();
  await db
    .insert(deviceParticipants)
    .values({
      deviceHash,
      tripId,
      participantId,
      lastUsedAt: now,
    })
    .onConflictDoUpdate({
      target: [deviceParticipants.deviceHash, deviceParticipants.tripId],
      set: {
        participantId,
        lastUsedAt: now,
      },
    })
    .run();

  // Tie the slot to this device's Zalo account, so the person is recognised on any Zalo device.
  // Never overwrite; if another slot in the group already holds this Zalo account, leave it.
  const zaloSub = await deviceZaloSub(db, deviceHash);
  if (zaloSub) {
    try {
      await db
        .update(participants)
        .set({ zaloSub })
        .where(and(eq(participants.id, participantId), isNull(participants.zaloSub)))
        .run();
    } catch (err) {
      if (!isDbError(err, 'UNIQUE constraint failed')) throw err;
    }
  }
}

/**
 * Add a plain name to a trip as `actor` (POST /trips/:id/people, and the personal ledger).
 * Validates the body and the guest pending limit, and commits (look-alikes are added, never refused).
 */
export async function addPersonToTrip(db: Db, actor: ResolvedActor, input: unknown): Promise<string> {
  const tripId = actor.trip.id;
  assertWritable(actor.trip);
  ensure(actor, 'add_person');

  const body = input as { name?: unknown; confirmNew?: unknown; gender?: unknown; zaloSub?: unknown } | null;
  if (typeof body?.name !== 'string') {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }

  let zaloSub: string | null = null;
  if (body.zaloSub !== undefined) {
    ensureMayTieZalo(actor);
    zaloSub = parseZaloSub(body.zaloSub);
  }

  let gender: 'M' | 'F' | null = null;
  if (body.gender !== undefined && body.gender !== null) {
    if (body.gender !== 'M' && body.gender !== 'F') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    gender = body.gender;
  }

  const name = body.name.trim();
  if (name.length < 1 || name.length > 40) {
    throw validationError('nameLength', 'Invalid request');
  }

  // Any status counts: the unique index covers left people too. (Look-alikes are added, never refused.)
  if (zaloSub && (await zaloSubTaken(db, tripId, zaloSub))) {
    throw new ApiError('CONFLICT', 409, 'This Zalo friend is already in this group.');
  }

  // Look-alike names are added, never refused: the screens suggest a merge instead. confirmNew stays accepted.

  if (actor.kind === 'guest') {
    const pendingCount = await db
      .select({ count: sql<number>`count(*)` })
      .from(participants)
      .where(
        and(
          eq(participants.tripId, tripId),
          eq(participants.createdByDevice, actor.deviceHash),
          eq(participants.status, 'pending'),
        ),
      )
      .get();

    if ((pendingCount?.count ?? 0) >= 3) {
      throw new ApiError('RATE_LIMITED', 429);
    }
  }

  const maxOrderRow = await db
    .select({ maxOrder: max(participants.sortOrder) })
    .from(participants)
    .where(eq(participants.tripId, tripId))
    .get();
  const sortOrder = (maxOrderRow?.maxOrder ?? -1) + 1;

  const participantId = newId();
  const now = nowIso();
  const status = actor.kind === 'guest' ? 'pending' : 'active';

  const insertParticipant = db.insert(participants).values({
    id: participantId,
    tripId,
    name,
    normalizedName: normalizeName(name),
    gender,
    userId: null,
    zaloSub,
    status,
    sortOrder,
    createdByDevice: actor.deviceHash,
    createdAt: now,
  });

  const queries: BatchItem<'sqlite'>[] = [insertParticipant];

  if (actor.kind === 'guest') {
    const upsertDevice = db
      .insert(deviceParticipants)
      .values({
        deviceHash: actor.deviceHash,
        tripId,
        participantId,
        lastUsedAt: now,
      })
      .onConflictDoUpdate({
        target: [deviceParticipants.deviceHash, deviceParticipants.tripId],
        set: {
          participantId,
          lastUsedAt: now,
        },
      });
    queries.push(upsertDevice);
  }

  try {
    await commitTripWrite(db, tripId, queries, {
      action: 'name_added',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { name },
    });
  } catch (err) {
    if (zaloSub && isZaloSubConflict(err)) {
      throw new ApiError('CONFLICT', 409, 'This Zalo friend is already in this group.');
    }
    throw err;
  }

  return participantId;
}

export function participantRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // GET /trips/:id/people/picker
  app.get('/trips/:id/people/picker', async (c) => {
    const tripId = c.req.param('id');
    const actor = await getActor(c, tripId);
    const db = getDb(c.env);

    const expenseId = c.req.query('expense');
    const expense = expenseId
      ? (await getSnapshot(db, actor.trip)).expenses.find(
          (e) =>
            (e.id === expenseId || e.rootId === expenseId) &&
            (e.status === 'approved' || e.status === 'pending') &&
            !isFundPaid(e),
        )
      : undefined;
    if (expenseId && !expense) {
      throw new ApiError('NOT_FOUND', 404);
    }

    const participantList = await db
      .select()
      .from(participants)
      .where(
        and(
          eq(participants.tripId, tripId),
          or(eq(participants.status, 'active'), eq(participants.status, 'pending')),
        ),
      )
      .orderBy(asc(participants.sortOrder));

    const dpRows = await db
      .select()
      .from(deviceParticipants)
      .where(eq(deviceParticipants.tripId, tripId));

    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const filteredParticipants = expense
      ? participantList.filter((p) => p.id !== expense.payerId && expenseShareOf(expense, p.id) > 0)
      : participantList;

    const people = filteredParticipants.map((p) => {
      const lastUsedHere = dpRows.some(
        (dp) => dp.deviceHash === actor.deviceHash && dp.participantId === p.id,
      );

      const otherRecent = dpRows
        .filter(
          (dp) =>
            dp.participantId === p.id &&
            dp.deviceHash !== actor.deviceHash &&
            dp.lastUsedAt >= cutoff,
        )
        .map((dp) => dp.lastUsedAt);

      const activeElsewhere =
        otherRecent.length > 0 ? otherRecent.reduce((a, b) => (a > b ? a : b)) : null;

      return {
        id: p.id,
        name: p.name,
        status: p.status as 'active' | 'pending',
        isMember: p.userId !== null,
        zaloLinked: p.zaloSub !== null,
        lastUsedHere,
        activeElsewhere,
        ...(expense ? { slots: rowSlots(expense, p.id) } : {}),
      };
    });

    const user = await getSessionUser(c);
    const account =
      user && actor.kind !== 'member'
        ? {
            name: user.name,
            needsGender:
              actor.trip.preset === 'sport' &&
              user.gender !== 'M' &&
              user.gender !== 'F',
          }
        : null;

    let myLeftName: { id: string; name: string } | null = null;
    if (account) {
      const left = await db
        .select({ id: participants.id, name: participants.name })
        .from(participants)
        .where(
          and(
            eq(participants.tripId, tripId),
            eq(participants.userId, user!.id),
            eq(participants.status, 'left'),
          ),
        )
        .get();

      if (left) {
        myLeftName = { id: left.id, name: left.name };
      }
    }

    const view: PickerView = {
      people,
      myPick: actor.participantId,
      account,
      myLeftName,
      tripTheme: isThemeId(actor.trip.theme) ? actor.trip.theme : null,
      ...(expense ? { expense: { id: expense.rootId ?? expense.id, payerId: expense.payerId } } : {}),
    };

    return c.json(view);
  });

  // POST /trips/:id/people/pick
  app.post('/trips/:id/people/pick', async (c) => {
    const tripId = c.req.param('id');
    const actor = await getActor(c, tripId);
    if (actor.kind !== 'guest') {
      throw new ApiError('FORBIDDEN', 403);
    }

    const body = await parseJson<{ participantId?: unknown }>(c);
    if (typeof body?.participantId !== 'string') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const target = await db
      .select()
      .from(participants)
      .where(
        and(
          eq(participants.id, body.participantId),
          eq(participants.tripId, tripId),
          or(eq(participants.status, 'active'), eq(participants.status, 'pending')),
        ),
      )
      .get();

    if (!target) {
      throw new ApiError('NOT_FOUND', 404);
    }

    if (target.userId !== null) {
      throw new ApiError('FORBIDDEN', 403, `Sign in to continue as ${target.name}`);
    }

    await bindDevicePick(db, actor.deviceHash, tripId, target.id);

    return c.body(null, 204);
  });

  // POST /trips/:id/expenses/:eid/friend
  app.post('/trips/:id/expenses/:eid/friend', async (c) => {
    const tripId = c.req.param('id');
    const expenseId = c.req.param('eid');
    const actor = await getActor(c, tripId);
    if (actor.kind !== 'guest') {
      throw new ApiError('FORBIDDEN', 403);
    }

    const body = await parseJson<{ participantId?: unknown }>(c);
    if (typeof body?.participantId !== 'string') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const snapshot = await getSnapshot(db, actor.trip);
    const expense = snapshot.expenses.find(
      (e) =>
        (e.id === expenseId || e.rootId === expenseId) &&
        (e.status === 'approved' || e.status === 'pending') &&
        !isFundPaid(e),
    );
    if (!expense) {
      throw new ApiError('NOT_FOUND', 404);
    }

    const target = await db
      .select()
      .from(participants)
      .where(
        and(
          eq(participants.id, body.participantId),
          eq(participants.tripId, tripId),
          or(eq(participants.status, 'active'), eq(participants.status, 'pending')),
        ),
      )
      .get();

    if (
      !target ||
      target.userId === null ||
      target.id === expense.payerId ||
      rowSlots(expense, target.id) < 2
    ) {
      throw new ApiError('FORBIDDEN', 403);
    }

    const expenseRootId = expense.rootId ?? expense.id;
    const now = nowIso();
    await db
      .insert(deviceExpenseGrants)
      .values({
        deviceHash: actor.deviceHash,
        tripId,
        expenseRootId,
        participantId: target.id,
        createdAt: now,
      })
      .onConflictDoUpdate({
        target: [deviceExpenseGrants.deviceHash, deviceExpenseGrants.expenseRootId],
        set: {
          tripId,
          participantId: target.id,
          createdAt: now,
        },
      })
      .run();

    return c.body(null, 204);
  });

  // POST /trips/:id/people/check-name
  app.post('/trips/:id/people/check-name', async (c) => {
    const tripId = c.req.param('id');
    await getActor(c, tripId);

    const body = await parseJson<{ name?: unknown }>(c);
    if (typeof body?.name !== 'string') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const rows = await db
      .select({ id: participants.id, name: participants.name })
      .from(participants)
      .where(
        and(
          eq(participants.tripId, tripId),
          isNull(participants.userId),
          or(eq(participants.status, 'active'), eq(participants.status, 'pending')),
        ),
      );

    const matches = findSimilarNames(body.name, rows);
    return c.json({ matches });
  });

  // POST /trips/:id/people
  app.post('/trips/:id/people', async (c) => {
    const tripId = c.req.param('id');
    const actor = await getActor(c, tripId);
    // Checked again inside addPersonToTrip; here so they still win over a bad body.
    assertWritable(actor.trip);
    ensure(actor, 'add_person');
    const body = await parseJson<unknown>(c);
    const participantId = await addPersonToTrip(getDb(c.env), actor, body);
    return c.json({ participantId }, 201);
  });

  // PATCH /trips/:id/people/:pid
  app.patch('/trips/:id/people/:pid', async (c) => {
    const tripId = c.req.param('id');
    const pid = c.req.param('pid');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);

    const isGroupAdmin = Boolean(actor.isAdmin) || actor.isOrganiser;

    // Members only: admins change anyone, other members only themselves. Guests change nothing, not even their
    // own gender (spec 2026-11-05 §5.3).
    if (actor.kind !== 'member') {
      throw new ApiError('FORBIDDEN', 403);
    }
    if (!isGroupAdmin && actor.participantId !== pid) {
      throw new ApiError('FORBIDDEN', 403);
    }

    const body = await parseJson<{ name?: unknown; gender?: unknown; zaloSub?: unknown }>(c);
    if (!body || typeof body !== 'object') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    let zaloSub: string | null = null;
    if ('zaloSub' in body) {
      // Checked before anything is written: only admins tie a person to a Zalo account.
      ensureMayTieZalo(actor);
      zaloSub = parseZaloSub(body.zaloSub);
    }

    const updates: { name?: string; normalizedName?: string; gender?: 'M' | 'F' | null } = {};

    if ('name' in body) {
      if (typeof body.name !== 'string') {
        throw new ApiError('VALIDATION', 422, 'Invalid name');
      }
      const trimmed = body.name.trim();
      if (trimmed.length < 1 || trimmed.length > 40) {
        throw validationError('nameLength', 'Invalid name');
      }
      updates.name = trimmed;
      updates.normalizedName = normalizeName(trimmed);
    }

    if ('gender' in body) {
      if (body.gender !== 'M' && body.gender !== 'F' && body.gender !== null) {
        throw new ApiError('VALIDATION', 422, 'Invalid gender');
      }
      updates.gender = body.gender;
    }

    if (Object.keys(updates).length === 0 && zaloSub === null) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    const participant = await db
      .select({ id: participants.id, userId: participants.userId, zaloSub: participants.zaloSub })
      .from(participants)
      .where(and(eq(participants.id, pid), eq(participants.tripId, tripId)))
      .get();

    if (!participant) {
      throw new ApiError('NOT_FOUND', 404, 'Participant not found');
    }

    if (zaloSub !== null) {
      // Never overwrite a Zalo tie, and never tie someone who already has an account.
      if (participant.zaloSub !== null || participant.userId !== null) {
        throw new ApiError('CONFLICT', 409, 'This person is already linked.');
      }
      if (await zaloSubTaken(db, tripId, zaloSub)) {
        throw new ApiError('CONFLICT', 409, 'This Zalo friend is already in this group.');
      }

      // The same conditions sit in the UPDATE, so a concurrent link or claim can't be overwritten.
      let linked: { id: string }[];
      try {
        [linked] = await db.batch([
          db
            .update(participants)
            .set({ ...updates, zaloSub })
            .where(and(eq(participants.id, pid), isNull(participants.zaloSub), isNull(participants.userId)))
            .returning({ id: participants.id }),
          db
            .update(trips)
            .set({ version: sql`${trips.version} + 1` })
            .where(eq(trips.id, tripId)),
        ]);
      } catch (err) {
        if (isZaloSubConflict(err)) {
          throw new ApiError('CONFLICT', 409, 'This Zalo friend is already in this group.');
        }
        throw err;
      }
      if (linked.length === 0) {
        throw new ApiError('CONFLICT', 409, 'This person is already linked.');
      }
      return c.body(null, 204);
    }

    await db.batch([
      db
        .update(participants)
        .set(updates)
        .where(eq(participants.id, pid)),
      db
        .update(trips)
        .set({ version: sql`${trips.version} + 1` })
        .where(eq(trips.id, tripId)),
    ]);

    return c.body(null, 204);
  });

  // POST /trips/:id/people/:pid/admin
  app.post('/trips/:id/people/:pid/admin', async (c) => {
    const tripId = c.req.param('id');
    const pid = c.req.param('pid');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'promote_admin');

    const db = getDb(c.env);
    const target = await db
      .select()
      .from(participants)
      .where(and(eq(participants.id, pid), eq(participants.tripId, tripId)))
      .get();

    if (!target) {
      throw new ApiError('NOT_FOUND', 404, 'Participant not found');
    }

    if (target.status !== 'active' || target.userId === null) {
      throw new ApiError('VALIDATION', 422, 'Only active members can be promoted to admin');
    }

    const updateAdmin = db
      .update(participants)
      .set({ isAdmin: 1 })
      .where(eq(participants.id, pid));

    await commitTripWrite(db, tripId, [updateAdmin], {
      action: 'admin_promoted',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { participantId: pid, name: target.name },
    });

    return c.body(null, 204);
  });

  // DELETE /trips/:id/people/:pid/admin
  app.delete('/trips/:id/people/:pid/admin', async (c) => {
    const tripId = c.req.param('id');
    const pid = c.req.param('pid');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'demote_admin');

    const db = getDb(c.env);
    const target = await db
      .select()
      .from(participants)
      .where(and(eq(participants.id, pid), eq(participants.tripId, tripId)))
      .get();

    if (!target) {
      throw new ApiError('NOT_FOUND', 404, 'Participant not found');
    }

    if (target.userId === actor.trip.organiserUserId || target.isAdmin !== 1) {
      throw new ApiError('VALIDATION', 422, 'Cannot demote this participant');
    }

    const updateAdmin = db
      .update(participants)
      .set({ isAdmin: 0 })
      .where(eq(participants.id, pid));

    await commitTripWrite(db, tripId, [updateAdmin], {
      action: 'admin_demoted',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { participantId: pid, name: target.name },
    });

    return c.body(null, 204);
  });

  // POST /trips/:id/people/:pid/approve
  app.post('/trips/:id/people/:pid/approve', async (c) => {
    const tripId = c.req.param('id');
    const pid = c.req.param('pid');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'approve');

    const body = await parseOptionalJson<{ sameAs?: unknown }>(c);
    const sameAs = typeof body?.sameAs === 'string' ? body.sameAs : undefined;
    const db = getDb(c.env);

    if (sameAs) {
      const target = await db
        .select()
        .from(participants)
        .where(and(eq(participants.id, pid), eq(participants.tripId, tripId)))
        .get();

      if (!target || target.status !== 'pending') {
        throw new ApiError('ALREADY_HANDLED', 409, 'Someone already handled this.');
      }

      const sameAsParticipant = await db
        .select()
        .from(participants)
        .where(and(eq(participants.id, sameAs), eq(participants.tripId, tripId)))
        .get();

      if (!sameAsParticipant || sameAsParticipant.status !== 'active') {
        throw new ApiError('VALIDATION', 422);
      }

      await mergeParticipants(db, tripId, pid, sameAs, actor);
      return c.body(null, 204);
    } else {
      const target = await db
        .select()
        .from(participants)
        .where(and(eq(participants.id, pid), eq(participants.tripId, tripId)))
        .get();

      if (!target) {
        throw new ApiError('NOT_FOUND', 404);
      }

      await guardedTripWrite(
        db,
        tripId,
        db
          .update(participants)
          .set({ status: 'active' })
          .where(and(eq(participants.id, pid), eq(participants.status, 'pending'))),
        [],
        {
          action: 'name_approved',
          actorParticipantId: actor.participantId,
          actorUserId: actor.userId,
          actorDevice: actor.deviceHash,
          details: { name: target.name },
        },
      );

      return c.body(null, 204);
    }
  });

  // POST /trips/:id/people/merge
  app.post('/trips/:id/people/merge', async (c) => {
    const tripId = c.req.param('id');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'merge');

    const body = await parseJson<{ fromId?: unknown; intoId?: unknown }>(c);
    if (typeof body?.fromId !== 'string' || typeof body?.intoId !== 'string') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    await mergeParticipants(db, tripId, body.fromId, body.intoId, actor);
    return c.body(null, 204);
  });

  // DELETE /trips/:id/people/:pid
  app.delete('/trips/:id/people/:pid', async (c) => {
    const tripId = c.req.param('id');
    const pid = c.req.param('pid');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);

    const db = getDb(c.env);
    const target = await db
      .select()
      .from(participants)
      .where(
        and(
          eq(participants.id, pid),
          eq(participants.tripId, tripId),
          or(eq(participants.status, 'active'), eq(participants.status, 'pending')),
        ),
      )
      .get();

    if (!target) {
      throw new ApiError('NOT_FOUND', 404);
    }

    ensure(actor, 'remove_person', { targetIsAdmin: target.isAdmin === 1 });

    if (target.userId !== null && target.userId === actor.trip.organiserUserId) {
      throw new ApiError('FORBIDDEN', 403);
    }
    if (pid === actor.participantId) {
      throw new ApiError('FORBIDDEN', 403);
    }

    const { queries } = await takeOutOfTrip(db, tripId, pid);
    await commitTripWrite(db, tripId, queries, {
      action: 'person_removed',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { name: target.name },
    });

    return c.body(null, 204);
  });

  // POST /trips/:id/leave
  app.post('/trips/:id/leave', async (c) => {
    const tripId = c.req.param('id');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'leave');

    const db = getDb(c.env);
    const participant = await db
      .select({ name: participants.name })
      .from(participants)
      .where(
        and(
          eq(participants.id, actor.participantId!),
          eq(participants.tripId, tripId),
        ),
      )
      .get();

    const name = participant?.name ?? '';
    const { queries } = await takeOutOfTrip(db, tripId, actor.participantId!);
    await commitTripWrite(db, tripId, queries, {
      action: 'person_left',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { name },
    });

    return c.body(null, 204);
  });

  // POST /trips/:id/people/:pid/restore
  app.post('/trips/:id/people/:pid/restore', async (c) => {
    const tripId = c.req.param('id');
    const pid = c.req.param('pid');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'restore_person');

    const db = getDb(c.env);
    const target = await db
      .select()
      .from(participants)
      .where(
        and(
          eq(participants.id, pid),
          eq(participants.tripId, tripId),
          eq(participants.status, 'left'),
        ),
      )
      .get();

    if (!target) {
      throw new ApiError('NOT_FOUND', 404);
    }

    // The same account may have claimed another name while away: one user keeps one name per group.
    if (target.userId !== null) {
      const otherName = await db
        .select({ id: participants.id })
        .from(participants)
        .where(
          and(
            eq(participants.tripId, tripId),
            eq(participants.userId, target.userId),
            eq(participants.status, 'active'),
          ),
        )
        .get();
      if (otherName) {
        throw new ApiError('ALREADY_HANDLED', 409, 'This person is already in the group under another name.');
      }
    }

    await commitTripWrite(
      db,
      tripId,
      [db.update(participants).set({ status: 'active' }).where(eq(participants.id, pid))],
      {
        action: 'person_restored',
        actorParticipantId: actor.participantId,
        actorUserId: actor.userId,
        actorDevice: actor.deviceHash,
        details: { name: target.name },
      },
    );

    return c.body(null, 204);
  });

  // POST /trips/:id/membership
  app.post('/trips/:id/membership', async (c) => {
    const tripId = c.req.param('id');
    const user = await getSessionUser(c);
    if (!user) {
      throw new ApiError('UNAUTHENTICATED', 401);
    }

    const actor = await getActor(c, tripId);
    const body = await parseJson<{ participantId?: unknown; name?: unknown; gender?: unknown }>(c);
    if (typeof body?.participantId !== 'string') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const db = getDb(c.env);
    // A merged name forwards to the person it was merged into.
    let target = await db
      .select()
      .from(participants)
      .where(and(eq(participants.id, body.participantId), eq(participants.tripId, tripId)))
      .get();
    for (let hops = 0; target?.status === 'merged' && target.mergedInto && hops < 10; hops++) {
      target = await db
        .select()
        .from(participants)
        .where(and(eq(participants.id, target.mergedInto), eq(participants.tripId, tripId)))
        .get();
    }

    if (!target || actor.kind !== 'guest' || target.userId !== null) {
      throw new ApiError('FORBIDDEN', 403);
    }
    const participantId = target.id;

    assertWritable(actor.trip);

    if (body.name !== undefined && body.name !== null) {
      if (typeof body.name !== 'string') {
        throw new ApiError('VALIDATION', 422, 'Invalid name');
      }
      const trimmed = body.name.trim();
      if (trimmed.length < 1 || trimmed.length > 40) {
        throw validationError('nameLength', 'Invalid name');
      }
      await db.update(users).set({ name: trimmed }).where(eq(users.id, user.id));
    }

    if (body.gender !== undefined && body.gender !== null) {
      if (body.gender !== 'M' && body.gender !== 'F') {
        throw new ApiError('VALIDATION', 422, 'Invalid gender');
      }
      try {
        await db.run(sql`UPDATE users SET gender = ${body.gender} WHERE id = ${user.id}`);
      } catch {}
    }

    const existingOnPerson = await db
      .select({ id: membershipRequests.id, userId: membershipRequests.userId })
      .from(membershipRequests)
      .where(
        and(
          eq(membershipRequests.tripId, tripId),
          eq(membershipRequests.participantId, participantId),
          eq(membershipRequests.status, 'pending'),
        ),
      )
      .get();

    if (existingOnPerson) {
      if (existingOnPerson.userId === user.id) {
        await bindDevicePick(db, actor.deviceHash, tripId, participantId);
        return c.json({ requestId: existingOnPerson.id }, 200);
      }
      throw new ApiError('ALREADY_CLAIMED', 409, 'Someone already claimed this person, ask the owner');
    }

    const proposal = await pendingProposalFor(db, participantId);
    if (proposal?.targetUserId === user.id) {
      // Someone already said this guest is the caller: accepting that proposal is their claim.
      const by = await db.select({ name: users.name }).from(users).where(eq(users.id, proposal.requestedByUserId)).get();
      throw new ApiError('PROPOSAL_PENDING', 409, 'Someone already said this is you.', {
        proposalId: proposal.id,
        requestedByName: by?.name ?? '',
      });
    }
    if (proposal) {
      throw new ApiError('ALREADY_CLAIMED', 409, 'Someone already claimed this person, ask the owner');
    }

    // A user may only have one pending claim in the trip at a time; claiming a different person supersedes prior claims.
    // Supersede and insert run in one batch (one transaction): the supersede must come first (the partial unique
    // index membership_requests_one_pending_user allows one pending claim per user in a trip), and it only fires
    // when the name is still claimable, so a claim that can't be made never cancels the user's earlier one. A
    // UNIQUE failure on the insert rolls the supersede back too.
    // ?1 participant, ?2 trip, ?3 user, ?4 request id, ?5 created at.
    const claimable = `EXISTS (
          SELECT 1 FROM participants
          WHERE id = ?1 AND trip_id = ?2 AND status IN ('active', 'pending') AND user_id IS NULL
        ) AND NOT EXISTS (
          SELECT 1 FROM merge_proposals WHERE guest_pid = ?1 AND status = 'pending'
        )`;
    const requestId = newId();
    let inserted: number;
    try {
      // Only for a name that is still active or pending and unlinked; the partial unique index
      // membership_requests_one_pending refuses a second pending claim on the same name, and a
      // pending merge proposal on the name blocks a claim (one pending claim or proposal per guest).
      // Raw D1 statements: drizzle's db.run(sql) can't be put in db.batch.
      const [, r] = await c.env.DB.batch([
        c.env.DB.prepare(
          `UPDATE membership_requests SET status = 'rejected'
          WHERE trip_id = ?2 AND user_id = ?3 AND status = 'pending'
            AND ${claimable}
            AND NOT EXISTS (
              SELECT 1 FROM membership_requests WHERE participant_id = ?1 AND status = 'pending'
            )`,
        ).bind(participantId, tripId, user.id),
        c.env.DB.prepare(
          `INSERT INTO membership_requests (id, trip_id, participant_id, user_id, status, created_at)
          SELECT ?4, ?2, ?1, ?3, 'pending', ?5
          WHERE ${claimable}`,
        ).bind(participantId, tripId, user.id, requestId, nowIso()),
      ]);
      inserted = r!.meta.changes;
    } catch (err) {
      if (isDbError(err, 'UNIQUE constraint failed')) {
        // Keyed on the participant alone, like membership_requests_one_pending: any pending claim on this name
        // means that index clashed; none means the clash was membership_requests_one_pending_user.
        const existing = await db
          .select({ id: membershipRequests.id, userId: membershipRequests.userId })
          .from(membershipRequests)
          .where(and(eq(membershipRequests.participantId, participantId), eq(membershipRequests.status, 'pending')))
          .get();
        if (existing?.userId === user.id) {
          await bindDevicePick(db, actor.deviceHash, tripId, participantId);
          return c.json({ requestId: existing.id }, 200);
        }
        if (existing) {
          throw new ApiError('ALREADY_CLAIMED', 409, 'Someone already claimed this person, ask the owner');
        }
        // Nobody holds this name, so the clash was membership_requests_one_pending_user: another claim by the
        // same user landed between the supersede and the insert (two claims sent at once).
        throw new ApiError(
          'ALREADY_HAVE_PENDING_CLAIM',
          409,
          'You already asked to be someone in this group, wait for it to be handled',
        );
      }
      throw err;
    }
    if (inserted === 0) {
      throw new ApiError('ALREADY_HANDLED', 409, 'Someone already handled this.');
    }

    await bindDevicePick(db, actor.deviceHash, tripId, participantId);

    await commitTripWrite(db, tripId, [], {
      action: 'membership_requested',
      actorParticipantId: participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: {},
    });

    return c.json({ requestId }, 201);
  });

  // POST /trips/:id/membership/:rid/approve
  app.post('/trips/:id/membership/:rid/approve', async (c) => {
    const tripId = c.req.param('id');
    const rid = c.req.param('rid');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'approve');

    const db = getDb(c.env);
    const req = await db
      .select()
      .from(membershipRequests)
      .where(
        and(
          eq(membershipRequests.id, rid),
          eq(membershipRequests.tripId, tripId),
        ),
      )
      .get();

    if (!req) {
      throw new ApiError('NOT_FOUND', 404);
    }

    const existingActive = await db
      .select({ id: participants.id })
      .from(participants)
      .where(
        and(
          eq(participants.tripId, tripId),
          eq(participants.userId, req.userId),
          eq(participants.status, 'active'),
        ),
      )
      .get();

    // One name per user: a claimer who is already a member can't claim a second name — unless they
    // became a member through a merge proposal while this claim waited (both go ahead; see the
    // person-merge-picker spec, claim case 3).
    const viaProposal = existingActive
      ? await db
          .select({ id: mergeProposals.id })
          .from(mergeProposals)
          .where(
            and(
              eq(mergeProposals.tripId, tripId),
              eq(mergeProposals.targetUserId, req.userId),
              eq(mergeProposals.status, 'approved'),
            ),
          )
          .get()
      : undefined;
    if (existingActive && !viaProposal) {
      throw new ApiError('ALREADY_HANDLED', 409, 'Someone already handled this.');
    }
    if (existingActive) {
      // The claimed guest merges into their participant. Approve first, so a second approve can't
      // merge twice; the request waits again if the merge throws.
      const approved = await db
        .update(membershipRequests)
        .set({ status: 'approved' })
        .where(and(eq(membershipRequests.id, rid), eq(membershipRequests.tripId, tripId), eq(membershipRequests.status, 'pending')))
        .run();
      if (approved.meta.changes === 0) {
        throw new ApiError('ALREADY_HANDLED', 409, 'Someone already handled this.');
      }
      const guest = await db
        .select({ status: participants.status, userId: participants.userId })
        .from(participants)
        .where(and(eq(participants.id, req.participantId), eq(participants.tripId, tripId)))
        .get();
      if (!guest || guest.userId !== null || (guest.status !== 'active' && guest.status !== 'pending')) {
        await db.update(membershipRequests).set({ status: 'rejected' }).where(eq(membershipRequests.id, rid));
        throw new ApiError('ALREADY_HANDLED', 409, 'Someone already handled this.');
      }
      try {
        await mergeParticipants(db, tripId, req.participantId, existingActive.id, actor);
      } catch (err) {
        await db.update(membershipRequests).set({ status: 'pending' }).where(eq(membershipRequests.id, rid));
        throw err;
      }
      await commitTripWrite(db, tripId, [], {
        action: 'membership_approved',
        actorParticipantId: actor.participantId,
        actorUserId: actor.userId,
        actorDevice: actor.deviceHash,
        details: {},
      });
      return c.body(null, 204);
    }

    const r = await db
      .update(membershipRequests)
      .set({ status: 'approved' })
      .where(
        and(
          eq(membershipRequests.id, rid),
          eq(membershipRequests.tripId, tripId),
          eq(membershipRequests.status, 'pending'),
        ),
      )
      .run();

    if (r.meta.changes === 0) {
      throw new ApiError('ALREADY_HANDLED', 409, 'Someone already handled this.');
    }

    const claimingUser = await db
      .select()
      .from(users)
      .where(eq(users.id, req.userId))
      .get();

    const updates: { userId: string; name?: string; normalizedName?: string; gender?: 'M' | 'F' | null } = {
      userId: req.userId,
    };
    if (claimingUser?.name) {
      updates.name = claimingUser.name;
      updates.normalizedName = normalizeName(claimingUser.name);
    }
    if ((claimingUser as Record<string, unknown>)?.gender) {
      updates.gender = (claimingUser as Record<string, unknown>).gender as 'M' | 'F';
    }

    // Link only a name that is still active or pending and unlinked; otherwise the claim is void.
    // The link, version bump and activity row land in one batch; a miss voids the claim.
    try {
      await guardedTripWrite(
        db,
        tripId,
        db
          .update(participants)
          .set(updates)
          .where(
            and(
              eq(participants.id, req.participantId),
              eq(participants.tripId, tripId),
              isNull(participants.userId),
              or(eq(participants.status, 'active'), eq(participants.status, 'pending')),
            ),
          ),
        [],
        {
          action: 'membership_approved',
          actorParticipantId: actor.participantId,
          actorUserId: actor.userId,
          actorDevice: actor.deviceHash,
          details: {},
        },
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_HANDLED') {
        await db
          .update(membershipRequests)
          .set({ status: 'rejected' })
          .where(eq(membershipRequests.id, rid));
      }
      throw err;
    }

    return c.body(null, 204);
  });

  // POST /trips/:id/membership/:rid/reject
  app.post('/trips/:id/membership/:rid/reject', async (c) => {
    const tripId = c.req.param('id');
    const rid = c.req.param('rid');
    const actor = await getActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'approve');

    const db = getDb(c.env);
    await guardedTripWrite(
      db,
      tripId,
      db
        .update(membershipRequests)
        .set({ status: 'rejected' })
        .where(
          and(
            eq(membershipRequests.id, rid),
            eq(membershipRequests.tripId, tripId),
            eq(membershipRequests.status, 'pending'),
          ),
        ),
      [],
      {
        action: 'membership_rejected',
        actorParticipantId: actor.participantId,
        actorUserId: actor.userId,
        actorDevice: actor.deviceHash,
        details: {},
      },
    );

    return c.body(null, 204);
  });

  return app;
}
