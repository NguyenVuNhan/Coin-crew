import type { Context } from 'hono';
import { Hono } from 'hono';
import { and, desc, eq, inArray, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { ActivityAction, ActivityItem } from '@cc/core';
import type { CreateTripInput } from '@cc/core-groups';
import { findBank, isThemeId, normalizeName } from '@cc/core';
import { toTransferNote } from '@cc/core-groups';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import {
  activity as activityTable,
  bankDetails,
  participants,
  pushReminders,
  trips,
  users,
} from '@cc/api-db/schema';
import { getSessionUser, requireUser } from '@cc/api-auth/session';
import { assertWritable, resolveActor } from '@cc/api-auth/actor';
import { ensure } from '@cc/api-auth/guard';
import { commitTripWrite, guardedTripWrite } from '@cc/api-db/commit';
import { ApiError, validationError } from '@cc/api-util/errors';
import { newId, newToken, nowIso } from '@cc/api-util/ids';
import { loadRecentPeople } from '../me/people';
import { actorName as actorNameOf, loadActivityNames } from '@cc/api-db/activityNames';
import { getSnapshot, loadTripListFiltered, type ArchivedFilter } from './snapshot';
import { toTripView } from './view';

const DELETE_GRACE_DAYS = 30;
const MS_PER_DAY = 86_400_000;

class GuardMissError extends Error {}

async function parseJson<T>(c: Context): Promise<T> {
  try {
    return await c.req.json<T>();
  } catch {
    throw new ApiError('VALIDATION', 422, 'Invalid request');
  }
}

export function tripRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // POST /trips
  app.post('/trips', requireUser, async (c) => {
    const user = (await getSessionUser(c))!;
    if (!user.consentAt) {
      throw new ApiError('FORBIDDEN', 403, 'Accept the privacy notice first.');
    }

    const body = await parseJson<CreateTripInput>(c);
    if (!body || typeof body !== 'object') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    if (
      typeof body.name !== 'string' ||
      (body.myName !== undefined && body.myName !== null && typeof body.myName !== 'string')
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    // 'direct' is the personal ledger, created only by GET /me/ledger.
    const preset = body.preset ?? 'trip';
    if (preset !== 'trip' && preset !== 'sport') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    if (body.multiCurrency !== undefined && typeof body.multiCurrency !== 'boolean') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    if (body.multiCurrency === true && preset !== 'trip') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    if (body.myGender !== undefined && body.myGender !== null && body.myGender !== 'M' && body.myGender !== 'F') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    if (body.defaultLang !== undefined && body.defaultLang !== null && body.defaultLang !== 'en' && body.defaultLang !== 'vi') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    const defaultLang = body.defaultLang === 'en' ? 'en' : 'vi';

    const name = body.name.trim();
    if (name.length < 1 || name.length > 60) {
      throw validationError('groupNameLength', 'Invalid request');
    }

    const myName = (
      body.myName !== undefined && body.myName !== null
        ? body.myName.trim()
        : user.name
    ) || user.name;
    if (myName.length < 1 || myName.length > 40) {
      throw validationError('nameLength', 'Invalid request');
    }

    if (!Array.isArray(body.people)) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    // Each entry is a plain name (older clients) or { name, userId?, gender? } for someone with an account/gender.
    const people: { name: string; userId: string | null; gender: 'M' | 'F' | null; zaloSub: string | null }[] = [];
    for (const p of body.people as unknown[]) {
      let rawName: unknown;
      let userId: string | null = null;
      let gender: 'M' | 'F' | null = null;
      let zaloSub: string | null = null;
      if (typeof p === 'string') {
        rawName = p;
      } else if (p && typeof p === 'object' && !Array.isArray(p)) {
        const entry = p as { name?: unknown; userId?: unknown; gender?: unknown; zaloSub?: unknown };
        rawName = entry.name;
        if (entry.userId !== undefined) {
          if (typeof entry.userId !== 'string' || entry.userId.length < 1) {
            throw new ApiError('VALIDATION', 422, 'Invalid request');
          }
          userId = entry.userId;
        }
        if (entry.gender !== undefined && entry.gender !== null) {
          if (entry.gender !== 'M' && entry.gender !== 'F') {
            throw new ApiError('VALIDATION', 422, 'Invalid request');
          }
          gender = entry.gender;
        }
        // A Zalo friend the creator (organiser, so an admin) ties to this person.
        if (entry.zaloSub !== undefined) {
          if (typeof entry.zaloSub !== 'string' || entry.zaloSub.length < 1 || entry.zaloSub.length > 64) {
            throw new ApiError('VALIDATION', 422, 'Invalid request');
          }
          zaloSub = entry.zaloSub;
        }
      }
      if (typeof rawName !== 'string') {
        throw new ApiError('VALIDATION', 422, 'Invalid request');
      }
      const trimmed = rawName.trim();
      if (trimmed.length < 1 || trimmed.length > 40) {
        throw validationError('nameLength', 'Invalid request');
      }
      people.push({ name: trimmed, userId, gender, zaloSub });
    }

    const organizerNorm = normalizeName(myName);
    const nonOrganizerPeople = people.filter(
      (p) => !(p.userId && p.userId === user.id) && normalizeName(p.name) !== organizerNorm,
    );

    const zaloSubs = nonOrganizerPeople.flatMap((p) => (p.zaloSub ? [p.zaloSub] : []));
    if (new Set(zaloSubs).size !== zaloSubs.length) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    // Only people the caller already shares a trip with can be added by account, each once.
    const db = getDb(c.env);
    const accountIds = nonOrganizerPeople.flatMap((p) => (p.userId ? [p.userId] : []));
    if (accountIds.length > 0) {
      if (new Set(accountIds).size !== accountIds.length) {
        throw new ApiError('VALIDATION', 422, 'Invalid request');
      }
      const recent = new Set((await loadRecentPeople(db, user.id)).map((r) => r.userId));
      if (!accountIds.every((id) => recent.has(id))) {
        throw new ApiError('VALIDATION', 422, 'Invalid request');
      }
    }

    const seenPlainNormalized = new Set<string>();
    const uniquePeople: typeof people = [];
    for (const p of nonOrganizerPeople) {
      const norm = normalizeName(p.name);
      if (!p.userId && seenPlainNormalized.has(norm)) {
        continue;
      }
      if (!p.userId) {
        seenPlainNormalized.add(norm);
      }
      uniquePeople.push(p);
    }

    let normalizedHolderName: string | null = null;
    if (body.myBank !== undefined && body.myBank !== null) {
      if (typeof body.myBank !== 'object') {
        throw new ApiError('VALIDATION', 422, 'Invalid request');
      }
      const { bin, accountNumber, holderName } = body.myBank;
      if (
        typeof bin !== 'string' ||
        typeof accountNumber !== 'string' ||
        typeof holderName !== 'string'
      ) {
        throw new ApiError('VALIDATION', 422, 'Invalid request');
      }
      if (!findBank(bin)) {
        throw new ApiError('VALIDATION', 422, 'Invalid request');
      }
      if (!/^\d{6,19}$/.test(accountNumber)) {
        throw validationError('bankAccountNumber', 'Invalid request');
      }
      normalizedHolderName = toTransferNote(holderName, 50);
      if (!normalizedHolderName) {
        throw validationError('bankHolderName', 'Invalid request');
      }
    }

    const tripId = newId();
    const organiserParticipantId = newId();
    const now = nowIso();

    const tripInsert = db.insert(trips).values({
      id: tripId,
      name,
      preset,
      currency: 'VND',
      multiCurrency: body.multiCurrency ? 1 : 0,
      fewestTransfers: 0,
      // New groups round transfers to 1.000₫; existing groups keep their setting (rewrite spec §4.7).
      roundTransfers: 1,
      defaultLang,
      organiserUserId: user.id,
      groupToken: newToken(),
      viewToken: newToken(),
      version: 0,
      createdAt: now,
    });

    const organiserGender =
      body.myGender !== undefined && body.myGender !== null
        ? body.myGender
        : ((user.gender as 'M' | 'F' | null) ?? null);

    const organiserInsert = db.insert(participants).values({
      id: organiserParticipantId,
      tripId,
      name: myName,
      normalizedName: normalizeName(myName),
      gender: organiserGender,
      userId: user.id,
      isAdmin: 1,
      status: 'active',
      sortOrder: 0,
      createdAt: now,
    });

    const otherParticipantInserts = uniquePeople.map((p, index) =>
      db.insert(participants).values({
        id: newId(),
        tripId,
        name: p.name,
        normalizedName: normalizeName(p.name),
        gender: p.gender ?? null,
        userId: p.userId,
        zaloSub: p.zaloSub,
        status: 'active',
        sortOrder: index + 1,
        createdAt: now,
      }),
    );

    const queries: BatchItem<'sqlite'>[] = [
      tripInsert,
      organiserInsert,
      ...otherParticipantInserts,
    ];

    const userSync: Partial<typeof users.$inferInsert> = {};
    if (!user.gender && body.myGender) {
      userSync.gender = body.myGender;
      user.gender = body.myGender;
    }
    if (user.customProfile === 0 && myName !== user.name) {
      userSync.name = myName;
      user.name = myName;
    }
    if (Object.keys(userSync).length > 0) {
      queries.push(db.update(users).set(userSync).where(eq(users.id, user.id)));
    }

    if (body.myBank && normalizedHolderName) {
      const updateBank = db
        .update(bankDetails)
        .set({ status: 'replaced' })
        .where(
          and(
            eq(bankDetails.userId, user.id),
            inArray(bankDetails.status, ['approved', 'pending']),
          ),
        );

      const insertBank = db.insert(bankDetails).values({
        id: newId(),
        userId: user.id,
        participantId: null,
        bin: body.myBank.bin,
        accountNumber: body.myBank.accountNumber,
        holderName: normalizedHolderName,
        status: 'approved',
        approvedByUserId: user.id,
        consentAt: now,
        createdAt: now,
      });

      queries.push(updateBank, insertBank);
    }

    await commitTripWrite(db, tripId, queries, {
      action: 'trip_created',
      actorUserId: user.id,
      actorParticipantId: organiserParticipantId,
      actorDevice: c.get('deviceHash'),
      details: { name, addedAccounts: uniquePeople.filter((p) => p.userId).map((p) => p.name) },
    });

    if (body.myBank) {
      const otherParticipations = await db
        .select({ tripId: participants.tripId, participantId: participants.id })
        .from(participants)
        .where(
          and(
            eq(participants.userId, user.id),
            eq(participants.status, 'active'),
            ne(participants.tripId, tripId),
          ),
        );
      const tripMap = new Map<string, string>();
      for (const p of otherParticipations) {
        if (!tripMap.has(p.tripId)) {
          tripMap.set(p.tripId, p.participantId);
        }
      }
      for (const [otherTripId, participantId] of tripMap) {
        await commitTripWrite(db, otherTripId, [], {
          action: 'bank_submitted',
          actorUserId: user.id,
          actorParticipantId: participantId,
          actorDevice: c.get('deviceHash'),
          details: { member: true },
        });
      }
    }

    return c.json({ tripId }, 201);
  });

  // GET /trips
  app.get('/trips', requireUser, async (c) => {
    const archivedParam = c.req.query('archived');
    if (archivedParam !== undefined && archivedParam !== 'exclude' && archivedParam !== 'only') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }
    const archivedFilter: ArchivedFilter = archivedParam ?? 'all';
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const { items, archivedCount } = await loadTripListFiltered(db, user.id, archivedFilter);
    if (archivedFilter === 'exclude') {
      c.header('X-Archived-Count', String(archivedCount));
    }
    return c.json(items);
  });

  // GET /trips/:id/version
  app.get('/trips/:id/version', async (c) => {
    const tripId = c.req.param('id');
    const db = getDb(c.env);
    const token = c.req.header('X-Link-Token');

    if (!token) {
      const user = await getSessionUser(c);
      if (user) {
        const row = await db
          .select({
            preset: trips.preset,
            organiserUserId: trips.organiserUserId,
            version: trips.version,
            participantId: participants.id,
          })
          .from(trips)
          .leftJoin(
            participants,
            and(
              eq(participants.tripId, trips.id),
              eq(participants.userId, user.id),
              eq(participants.status, 'active'),
            ),
          )
          .where(eq(trips.id, tripId))
          .get();

        if (!row) {
          throw new ApiError('NOT_FOUND', 404);
        }
        if (row.preset === 'direct' && user.id !== row.organiserUserId) {
          throw new ApiError('FORBIDDEN', 403);
        }
        if (row.participantId) {
          return c.json({ version: row.version });
        }
        throw new ApiError('FORBIDDEN', 403);
      }

      const trip = await db
        .select({ id: trips.id })
        .from(trips)
        .where(eq(trips.id, tripId))
        .get();
      if (!trip) {
        throw new ApiError('NOT_FOUND', 404);
      }
      throw new ApiError('FORBIDDEN', 403);
    }

    const trip = await db
      .select({
        preset: trips.preset,
        organiserUserId: trips.organiserUserId,
        groupToken: trips.groupToken,
        viewToken: trips.viewToken,
        version: trips.version,
      })
      .from(trips)
      .where(eq(trips.id, tripId))
      .get();

    if (!trip) {
      throw new ApiError('NOT_FOUND', 404);
    }

    const tokenMatches = token === trip.groupToken || token === trip.viewToken;
    if (trip.preset !== 'direct' && tokenMatches) {
      return c.json({ version: trip.version });
    }

    const user = await getSessionUser(c);
    if (trip.preset === 'direct' && (!user || user.id !== trip.organiserUserId)) {
      throw new ApiError('FORBIDDEN', 403);
    }

    if (tokenMatches) {
      return c.json({ version: trip.version });
    }

    if (user) {
      const member = await db
        .select({ id: participants.id })
        .from(participants)
        .where(
          and(
            eq(participants.tripId, tripId),
            eq(participants.userId, user.id),
            eq(participants.status, 'active'),
          ),
        )
        .get();
      if (member) {
        return c.json({ version: trip.version });
      }
    }

    throw new ApiError('LINK_DEAD', 410, 'This link no longer works. Ask the organiser for a new one.');
  });

  // GET /trips/:id/activity
  app.get('/trips/:id/activity', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    if (actor.kind === 'viewer') {
      throw new ApiError('FORBIDDEN', 403);
    }

    const before = c.req.query('before');
    const db = getDb(c.env);

    const conditions = [eq(activityTable.tripId, tripId)];
    if (before) {
      // `<createdAt>~<id>` pages past rows sharing a timestamp; a bare `<createdAt>` (older clients) still works.
      const i = before.indexOf('~');
      if (i === 0 || i === before.length - 1) throw new ApiError('VALIDATION', 422, 'Invalid cursor');
      if (i > 0) {
        const createdAt = before.slice(0, i);
        const id = before.slice(i + 1);
        conditions.push(
          or(
            lt(activityTable.createdAt, createdAt),
            and(eq(activityTable.createdAt, createdAt), lt(activityTable.id, id)),
          )!,
        );
      } else {
        conditions.push(lt(activityTable.createdAt, before));
      }
    }

    const rows = await db
      .select()
      .from(activityTable)
      .where(and(...conditions))
      .orderBy(desc(activityTable.createdAt), desc(activityTable.id))
      .limit(50);

    const names = await loadActivityNames(
      db,
      rows.flatMap((r) => (r.actorParticipantId ? [r.actorParticipantId] : [])),
      rows.flatMap((r) => (r.actorUserId ? [r.actorUserId] : [])),
    );

    const items: ActivityItem[] = rows.map((r) => {
      const actorName = actorNameOf(names, r);

      return {
        id: r.id,
        action: r.action as ActivityAction,
        actorName,
        deviceShort: r.actorDevice ? r.actorDevice.slice(0, 6) : null,
        details: JSON.parse(r.detailsJson),
        createdAt: r.createdAt,
      };
    });

    return c.json(items);
  });

  // POST /trips/:id/links/regenerate
  app.post('/trips/:id/links/regenerate', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'regenerate_links');

    const body = await parseJson<{ which?: unknown }>(c);
    if (body?.which !== 'group' && body?.which !== 'view') {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    const token = newToken();
    const group = body.which === 'group' ? token : actor.trip.groupToken;
    const view = body.which === 'view' ? token : actor.trip.viewToken;
    const db = getDb(c.env);

    const updateQuery = db
      .update(trips)
      .set(body.which === 'group' ? { groupToken: token } : { viewToken: token })
      .where(eq(trips.id, tripId));

    await commitTripWrite(db, tripId, [updateQuery], {
      action: 'links_regenerated',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: { which: body.which },
    });

    return c.json({ group, view });
  });

  // POST /trips/:id/archive
  app.post('/trips/:id/archive', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    assertWritable(actor.trip);
    ensure(actor, 'archive');

    const now = nowIso();
    const db = getDb(c.env);
    const updateQuery = db
      .update(trips)
      .set({ archivedAt: now })
      .where(eq(trips.id, tripId));
    const clearReminders = db
      .delete(pushReminders)
      .where(and(eq(pushReminders.tripId, tripId), isNull(pushReminders.sentAt)));

    await commitTripWrite(db, tripId, [updateQuery, clearReminders], {
      action: 'trip_archived',
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details: {},
    });

    return c.body(null, 204);
  });

  // POST /trips/:id/unarchive: the one write an archived trip accepts, so no assertWritable.
  app.post('/trips/:id/unarchive', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    ensure(actor, 'unarchive');
    if (!actor.trip.archivedAt) return c.body(null, 204);
    if (actor.trip.deleteAfter) {
      throw new ApiError('CONFLICT', 409, 'Cancel deletion before unarchiving this group.');
    }

    const db = getDb(c.env);
    const guard = db
      .update(trips)
      .set({ archivedAt: null })
      .where(and(eq(trips.id, tripId), isNotNull(trips.archivedAt), isNull(trips.deleteAfter)));

    try {
      await guardedTripWrite(
        db,
        tripId,
        guard,
        [],
        {
          action: 'trip_unarchived',
          actorParticipantId: actor.participantId,
          actorUserId: actor.userId,
          actorDevice: actor.deviceHash,
          details: {},
        },
        () => new GuardMissError(),
      );
    } catch (err) {
      if (!(err instanceof GuardMissError)) throw err;
      const latest = await db
        .select({ archivedAt: trips.archivedAt, deleteAfter: trips.deleteAfter })
        .from(trips)
        .where(eq(trips.id, tripId))
        .get();
      if (latest && latest.deleteAfter === null && latest.archivedAt === null) {
        return c.body(null, 204);
      }
      throw new ApiError('CONFLICT', 409, 'Cancel deletion before unarchiving this group.');
    }

    return c.body(null, 204);
  });

  // POST /trips/:id/delete: schedule 30-day delayed permanent deletion of an archived group.
  app.post('/trips/:id/delete', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    if (actor.trip.preset === 'direct') {
      throw new ApiError('FORBIDDEN', 403);
    }
    ensure(actor, 'delete_group');
    if (!actor.trip.archivedAt) {
      throw new ApiError('CONFLICT', 409, 'Archive the group before deleting it.');
    }
    if (actor.trip.deleteAfter) {
      return c.json({ deleteAfter: actor.trip.deleteAfter }, 200);
    }

    const deleteAfter = new Date(Date.now() + DELETE_GRACE_DAYS * MS_PER_DAY).toISOString();
    const db = getDb(c.env);
    const guard = db
      .update(trips)
      .set({ deleteAfter })
      .where(
        and(
          eq(trips.id, tripId),
          isNotNull(trips.archivedAt),
          isNull(trips.deleteAfter),
          ne(trips.preset, 'direct'),
        ),
      );
    const clearReminders = db
      .delete(pushReminders)
      .where(and(eq(pushReminders.tripId, tripId), isNull(pushReminders.sentAt)));

    try {
      await guardedTripWrite(
        db,
        tripId,
        guard,
        [clearReminders],
        {
          action: 'trip_delete_scheduled',
          actorParticipantId: actor.participantId,
          actorUserId: actor.userId,
          actorDevice: actor.deviceHash,
          details: { deleteAfter },
        },
        () => new GuardMissError(),
      );
    } catch (err) {
      if (!(err instanceof GuardMissError)) throw err;
      const latest = await db
        .select({ deleteAfter: trips.deleteAfter })
        .from(trips)
        .where(eq(trips.id, tripId))
        .get();
      if (latest?.deleteAfter) {
        return c.json({ deleteAfter: latest.deleteAfter }, 200);
      }
      throw new ApiError('CONFLICT', 409, 'Archive the group before deleting it.');
    }

    return c.json({ deleteAfter }, 200);
  });

  // POST /trips/:id/cancel-delete: restore a pending-delete group back to archived.
  app.post('/trips/:id/cancel-delete', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    if (actor.trip.preset === 'direct') {
      throw new ApiError('FORBIDDEN', 403);
    }
    ensure(actor, 'cancel_delete_group');
    if (!actor.trip.deleteAfter) {
      return c.body(null, 204);
    }

    const db = getDb(c.env);
    const guard = db
      .update(trips)
      .set({ deleteAfter: null })
      .where(and(eq(trips.id, tripId), isNotNull(trips.deleteAfter)));

    try {
      await guardedTripWrite(
        db,
        tripId,
        guard,
        [],
        {
          action: 'trip_delete_cancelled',
          actorParticipantId: actor.participantId,
          actorUserId: actor.userId,
          actorDevice: actor.deviceHash,
          details: {},
        },
        () => new GuardMissError(),
      );
    } catch (err) {
      if (!(err instanceof GuardMissError)) throw err;
      return c.body(null, 204);
    }

    return c.body(null, 204);
  });

  // PATCH /trips/:id
  app.patch('/trips/:id', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    assertWritable(actor.trip);

    const body = await parseJson<{
      fewestTransfers?: unknown;
      roundTransfers?: unknown;
      ratingsEnabled?: unknown;
      multiCurrency?: unknown;
      theme?: unknown;
      name?: unknown;
    }>(c);
    const hasFewest = body?.fewestTransfers !== undefined;
    const hasRound = body?.roundTransfers !== undefined;
    const hasRatings = body?.ratingsEnabled !== undefined;
    const hasMultiCurrency = body?.multiCurrency !== undefined;
    const hasTheme = body?.theme !== undefined;
    const hasName = body?.name !== undefined;

    if (
      !body ||
      typeof body !== 'object' ||
      (!hasFewest && !hasRatings && !hasRound && !hasMultiCurrency && !hasTheme && !hasName) ||
      (hasFewest && typeof body.fewestTransfers !== 'boolean') ||
      (hasRatings && typeof body.ratingsEnabled !== 'boolean') ||
      (hasRound && typeof body.roundTransfers !== 'boolean') ||
      (hasMultiCurrency && typeof body.multiCurrency !== 'boolean') ||
      (hasTheme && body.theme !== null && !isThemeId(body.theme)) ||
      (hasTheme && (hasFewest || hasRound || hasRatings || hasMultiCurrency || hasName || Object.keys(body).length > 1)) ||
      (hasName && (typeof body.name !== 'string' || hasFewest || hasRound || hasRatings || hasMultiCurrency || hasTheme || Object.keys(body).length > 1))
    ) {
      throw new ApiError('VALIDATION', 422, 'Invalid request');
    }

    if (hasRatings) {
      if (actor.trip.preset !== 'sport') {
        throw new ApiError('FORBIDDEN', 403, 'Player ratings are only for sport groups.');
      }
      ensure(actor, 'manage_ratings');
    }
    if (hasFewest || hasRound) {
      ensure(actor, 'set_fewest');
    }
    if (hasMultiCurrency) {
      if (actor.trip.preset !== 'trip') {
        throw new ApiError('FORBIDDEN', 403, 'Multi-currency is only for travel groups.');
      }
      ensure(actor, 'set_fewest');
    }
    if (hasTheme) {
      if (actor.trip.preset === 'direct') {
        throw new ApiError('VALIDATION', 422, 'Group colours are only for groups.');
      }
      ensure(actor, 'set_theme');
    }
    let trimmedName: string | undefined;
    if (hasName) {
      // Composed form, so a name typed with separate Vietnamese marks counts and compares like the stored one.
      trimmedName = (body.name as string).normalize('NFC').trim();
      // eslint-disable-next-line no-control-regex
      if (trimmedName.length < 1 || trimmedName.length > 60 || /[\u0000-\u001f\u007f]/.test(trimmedName)) {
        throw validationError('groupNameLength', 'Invalid request');
      }
      if (actor.trip.preset === 'direct') {
        throw new ApiError('VALIDATION', 422, 'Only groups have a name to change.');
      }
      ensure(actor, 'rename_group');
      if (trimmedName === actor.trip.name.normalize('NFC')) {
        return c.body(null, 204);
      }
    }

    const db = getDb(c.env);
    const patchSet: Partial<typeof trips.$inferInsert> = {};
    if (hasFewest) patchSet.fewestTransfers = body.fewestTransfers ? 1 : 0;
    if (hasRound) patchSet.roundTransfers = body.roundTransfers ? 1 : 0;
    if (hasRatings) patchSet.ratingsEnabled = body.ratingsEnabled ? 1 : 0;
    if (hasMultiCurrency) patchSet.multiCurrency = body.multiCurrency ? 1 : 0;
    if (hasTheme) patchSet.theme = body.theme as string | null;
    if (trimmedName !== undefined) patchSet.name = trimmedName;

    const updateQuery = db
      .update(trips)
      .set(patchSet)
      .where(eq(trips.id, tripId));

    const action = trimmedName !== undefined
      ? 'group_renamed'
      : hasTheme
        ? 'theme_changed'
        : hasRound && !hasFewest && !hasRatings && !hasMultiCurrency
          ? 'round_transfers_changed'
          : hasRatings && !hasFewest && !hasRound && !hasMultiCurrency
            ? 'ratings_changed'
            : hasMultiCurrency && !hasFewest && !hasRound && !hasRatings
              ? 'multi_currency_changed'
              : 'fewest_changed';
    const details: Record<string, unknown> = {};
    if (hasRatings) details.ratingsEnabled = body.ratingsEnabled as boolean;
    if (hasFewest) details.fewestTransfers = body.fewestTransfers as boolean;
    if (hasRound) details.roundTransfers = body.roundTransfers as boolean;
    if (hasMultiCurrency) details.multiCurrency = body.multiCurrency as boolean;
    if (hasTheme) details.theme = body.theme as string | null;
    if (trimmedName !== undefined) {
      details.from = actor.trip.name;
      details.to = trimmedName;
    }

    await commitTripWrite(db, tripId, [updateQuery], {
      action,
      actorParticipantId: actor.participantId,
      actorUserId: actor.userId,
      actorDevice: actor.deviceHash,
      details,
    });

    return c.body(null, 204);
  });

  // GET /trips/:id
  app.get('/trips/:id', async (c) => {
    const tripId = c.req.param('id');
    const actor = await resolveActor(c, tripId);
    const db = getDb(c.env);
    const snapshot = await getSnapshot(db, actor.trip);
    const view = await toTripView(db, snapshot, actor, c.env);
    return c.json(view);
  });

  return app;
}
