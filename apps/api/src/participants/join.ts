import type { Context } from 'hono';
import { Hono } from 'hono';
import { and, eq, max, or, sql } from 'drizzle-orm';
import type { JoinResponse } from '@cc/api-domain';
import { normalizeName } from '@cc/core';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  deviceParticipants,
  membershipRequests,
  participants,
} from '@cc/api-db/schema';
import { getSessionUser } from '@cc/api-auth/session';
import { assertWritable, resolveActor } from '@cc/api-auth/actor';
import { commitTripWrite, guardedTripWrite } from '@cc/api-db/commit';
import { ApiError, isDbError, validationError } from '@cc/api-util/errors';
import { newId, nowIso } from '@cc/api-util/ids';

async function parseJson<T>(c: Context): Promise<T> {
  try {
    const text = await c.req.text();
    if (!text || text.trim() === '') {
      return {} as T;
    }
    const val = JSON.parse(text);
    if (!val || typeof val !== 'object' || Array.isArray(val)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    return val as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
}

export function joinRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // POST /trips/:id/join
  app.post('/trips/:id/join', async (c) => {
    const user = await getSessionUser(c);
    if (!user) {
      throw new ApiError('UNAUTHENTICATED', 401);
    }

    const alreadyInGroup = () => new ApiError('ALREADY_HANDLED', 409, 'You are already in this group.');

    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    if (actor.kind === 'member') {
      throw alreadyInGroup();
    }
    if (actor.kind === 'viewer') {
      throw new ApiError('FORBIDDEN', 403);
    }

    assertWritable(actor.trip);

    const body = await parseJson<{ name?: unknown; gender?: unknown; confirmNew?: unknown }>(c);

    const db = getDb(c.env);
    const rejectClaims = db
      .update(membershipRequests)
      .set({ status: 'rejected' })
      .where(
        and(
          eq(membershipRequests.userId, user.id),
          eq(membershipRequests.tripId, tripId),
          eq(membershipRequests.status, 'pending'),
        ),
      );

    const left = await db
      .select()
      .from(participants)
      .where(
        and(
          eq(participants.tripId, tripId),
          eq(participants.userId, user.id),
          eq(participants.status, 'left'),
        ),
      )
      .get();

    if (left) {
      const rejoinGuard = db
        .update(participants)
        .set({ status: 'active' })
        .where(
          and(
            eq(participants.id, left.id),
            eq(participants.status, 'left'),
            sql`NOT EXISTS (SELECT 1 FROM participants WHERE trip_id = ${tripId} AND user_id = ${user.id} AND status = 'active')`,
          ),
        );
      await guardedTripWrite(
        db,
        tripId,
        rejoinGuard,
        [rejectClaims],
        {
          action: 'member_rejoined',
          actorParticipantId: left.id,
          actorUserId: user.id,
          actorDevice: actor.deviceHash,
          details: { name: left.name },
        },
        alreadyInGroup,
      );
      return c.json({ participantId: left.id, rejoined: true } satisfies JoinResponse, 201);
    }

    const rawName = typeof body.name === 'string' ? body.name : user.name;
    const name = rawName.trim();
    if (name.length < 1 || name.length > 40) {
      throw validationError('nameLength', 'Invalid name');
    }

    let gender: 'M' | 'F' | null = null;
    if (body.gender === 'M' || body.gender === 'F') {
      gender = body.gender;
    } else if (body.gender !== undefined && body.gender !== null) {
      throw new ApiError('VALIDATION', 422, 'Invalid gender');
    } else {
      gender = user.gender === 'M' || user.gender === 'F' ? user.gender : null;
    }

    if (actor.trip.preset === 'sport' && gender === null) {
      throw validationError('genderRequired', 'Gender required');
    }

    // A look-alike name never blocks joining: the person already chose "No, add me" (WhoAreYou asks first), and
    // confirmNew stays accepted for older clients.

    const maxOrderRow = await db
      .select({ maxOrder: max(participants.sortOrder) })
      .from(participants)
      .where(eq(participants.tripId, tripId))
      .get();
    const sortOrder = (maxOrderRow?.maxOrder ?? -1) + 1;

    const participantId = newId();
    const now = nowIso();

    const insertParticipant = db.insert(participants).values({
      id: participantId,
      tripId: sql<string>`CASE WHEN EXISTS (SELECT 1 FROM participants WHERE trip_id = ${tripId} AND user_id = ${user.id} AND status = 'active') THEN NULL ELSE ${tripId} END`,
      name,
      normalizedName: normalizeName(name),
      gender,
      userId: user.id,
      status: 'active',
      sortOrder,
      createdByDevice: actor.deviceHash,
      createdAt: now,
    });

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

    try {
      await commitTripWrite(
        db,
        tripId,
        [insertParticipant, upsertDevice, rejectClaims],
        {
          action: 'member_joined',
          actorParticipantId: participantId,
          actorUserId: user.id,
          actorDevice: actor.deviceHash,
          details: { name },
        },
      );
    } catch (err) {
      if (isDbError(err, 'NOT NULL constraint failed: participants.trip_id')) {
        throw alreadyInGroup();
      }
      throw err;
    }

    return c.json({ participantId, rejoined: false } satisfies JoinResponse, 201);
  });

  return app;
}
