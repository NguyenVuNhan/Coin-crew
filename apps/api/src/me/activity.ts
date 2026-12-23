import { Hono } from 'hono';
import { and, desc, eq, inArray, lt, ne, or } from 'drizzle-orm';
import type {
  ActivityAction,
  ActivityFilter,
  BookActivityItem,
  GroupActivityItem,
  MyActivityItem,
  MyActivityPage,
  PersonalActivityAction,
  PersonalActivityDetails,
  PersonalActivityOrigin,
} from '@cc/core';
import type { AppBindings } from '@cc/api-db/env';
import { getDb } from '@cc/api-db/client';
import { activity, participants, personalActivity, personalTransactions, trips } from '@cc/api-db/schema';
import { getSessionUser, requireUser } from '@cc/api-auth/session';
import { isPersonalAreaOn } from '@cc/api-auth/personal';
import { ApiError } from '@cc/api-util/errors';
import { actorName, loadActivityNames } from '@cc/api-db/activityNames';

const PAGE_SIZE = 50;
const VALID_FILTERS = new Set<ActivityFilter>(['all', 'book', 'group', 'mine']);
/** Keys in `details` that hold participant ids. */
const NAME_KEYS = ['fromId', 'toId', 'participantId'] as const;

function parseFilter(raw: string | undefined): ActivityFilter {
  if (raw === undefined) return 'all';
  if (VALID_FILTERS.has(raw as ActivityFilter)) return raw as ActivityFilter;
  throw new ApiError('VALIDATION', 422, 'Invalid filter');
}

function parseCursor(raw: string): { createdAt: string; id: string } {
  const i = raw.indexOf('~');
  if (i <= 0 || i === raw.length - 1) throw new ApiError('VALIDATION', 422, 'Invalid cursor');
  return { createdAt: raw.slice(0, i), id: raw.slice(i + 1) };
}

function compareDesc(a: { createdAt: string; id: string }, b: { createdAt: string; id: string }): number {
  if (a.createdAt !== b.createdAt) return a.createdAt > b.createdAt ? -1 : 1;
  if (a.id !== b.id) return a.id > b.id ? -1 : 1;
  return 0;
}

function detailIds(details: Record<string, unknown>): string[] {
  return NAME_KEYS.map((k) => details[k]).filter((v): v is string => typeof v === 'string' && v !== '');
}

export function myActivityRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  // GET /me/activity?filter=all|book|group|mine&before=<createdAt>~<id>
  // Merges group activity (every trip where I'm an active participant, plus my own ledger) with
  // owner-only Book activity (when the personal area is on). Fixed query budget per page:
  // isPersonalAreaOn (1) + group page (0-1) + book page (0-1) + existing name lookups (0-4) +
  // book transaction existence check (0-1). No per-row queries.
  app.get('/me/activity', requireUser, async (c) => {
    const user = (await getSessionUser(c))!;
    const db = getDb(c.env);
    const filter = parseFilter(c.req.query('filter'));
    const before = c.req.query('before');
    const cursor = before ? parseCursor(before) : null;

    // 1. Check whether the Book (personal area) is on for this user.
    const bookOn = await isPersonalAreaOn(db, user.id);
    if (filter === 'book' && !bookOn) {
      const empty: MyActivityPage = { items: [], next: null };
      return c.json(empty);
    }

    // 2. Group activity page (skip when filter === 'book').
    type GroupRow = {
      row: typeof activity.$inferSelect;
      tripName: string;
      preset: 'trip' | 'sport' | 'direct';
    };
    let groupRows: GroupRow[] = [];
    if (filter !== 'book') {
      const myTrips = db
        .select({ id: participants.tripId })
        .from(participants)
        .where(and(eq(participants.userId, user.id), eq(participants.status, 'active')));

      const conditions = [
        inArray(activity.tripId, myTrips),
        or(ne(trips.preset, 'direct'), eq(trips.organiserUserId, user.id)),
      ];
      if (filter === 'mine') {
        const myParticipants = db
          .select({ id: participants.id })
          .from(participants)
          .where(and(eq(participants.userId, user.id), eq(participants.status, 'active')));
        conditions.push(
          or(eq(activity.actorUserId, user.id), inArray(activity.actorParticipantId, myParticipants)),
        );
      }
      if (cursor) {
        conditions.push(
          or(
            lt(activity.createdAt, cursor.createdAt),
            and(eq(activity.createdAt, cursor.createdAt), lt(activity.id, cursor.id)),
          ),
        );
      }

      groupRows = await db
        .select({ row: activity, tripName: trips.name, preset: trips.preset })
        .from(activity)
        .innerJoin(trips, eq(trips.id, activity.tripId))
        .where(and(...conditions))
        .orderBy(desc(activity.createdAt), desc(activity.id))
        .limit(PAGE_SIZE + 1);
    }

    // 3. Book activity page (skip when filter === 'group' or !bookOn).
    type BookRow = typeof personalActivity.$inferSelect;
    let bookRows: BookRow[] = [];
    if (bookOn && filter !== 'group') {
      const bookWhere = cursor
        ? and(
            eq(personalActivity.userId, user.id),
            or(
              lt(personalActivity.createdAt, cursor.createdAt),
              and(eq(personalActivity.createdAt, cursor.createdAt), lt(personalActivity.id, cursor.id)),
            ),
          )
        : eq(personalActivity.userId, user.id);

      bookRows = await db
        .select()
        .from(personalActivity)
        .where(bookWhere)
        .orderBy(desc(personalActivity.createdAt), desc(personalActivity.id))
        .limit(PAGE_SIZE + 1);
    }

    // 4. Merge both lists by (createdAt desc, id desc) and take PAGE_SIZE.
    type MergedEntry =
      | { kind: 'group'; createdAt: string; id: string; data: GroupRow }
      | { kind: 'book'; createdAt: string; id: string; data: BookRow };

    const merged: MergedEntry[] = [
      ...groupRows.map((data): MergedEntry => ({
        kind: 'group',
        createdAt: data.row.createdAt,
        id: data.row.id,
        data,
      })),
      ...bookRows.map((data): MergedEntry => ({
        kind: 'book',
        createdAt: data.createdAt,
        id: data.id,
        data,
      })),
    ];
    merged.sort(compareDesc);

    const hasMore = merged.length > PAGE_SIZE;
    const taken = merged.slice(0, PAGE_SIZE);

    const takenGroup = taken
      .filter((e): e is Extract<MergedEntry, { kind: 'group' }> => e.kind === 'group')
      .map((e) => ({
        ...e.data,
        details: JSON.parse(e.data.row.detailsJson) as Record<string, unknown>,
      }));
    const groupDetailsById = new Map(takenGroup.map((g) => [g.row.id, g.details]));

    const names =
      takenGroup.length > 0
        ? await loadActivityNames(
            db,
            takenGroup.flatMap((r) => [
              ...(r.row.actorParticipantId ? [r.row.actorParticipantId] : []),
              ...detailIds(r.details),
            ]),
            takenGroup.flatMap((r) => (r.row.actorUserId ? [r.row.actorUserId] : [])),
          )
        : { participants: new Map<string, string>(), users: new Map<string, string>() };

    // 5. Existence lookup for Book rows in this page (single IN query; skipped when empty).
    const bookTxIds = [
      ...new Set(
        taken
          .filter((e): e is Extract<MergedEntry, { kind: 'book' }> => e.kind === 'book')
          .map((e) => e.data.transactionId)
          .filter((id): id is string => id !== null && id !== ''),
      ),
    ];

    const existingTxIds = new Set<string>();
    if (bookTxIds.length > 0) {
      const found = await db
        .select({ id: personalTransactions.id })
        .from(personalTransactions)
        .where(and(eq(personalTransactions.userId, user.id), inArray(personalTransactions.id, bookTxIds)));
      for (const r of found) existingTxIds.add(r.id);
    }

    const items: MyActivityItem[] = taken.map((entry): MyActivityItem => {
      if (entry.kind === 'book') {
        const row = entry.data;
        const item: BookActivityItem = {
          id: row.id,
          kind: 'book',
          action: row.action as PersonalActivityAction,
          origin: row.origin as PersonalActivityOrigin,
          transactionId: row.transactionId,
          batchRef: row.batchRef,
          details: JSON.parse(row.detailsJson) as PersonalActivityDetails,
          deviceShort: row.actorDevice ? row.actorDevice.slice(0, 6) : null,
          createdAt: row.createdAt,
          exists: row.transactionId !== null && existingTxIds.has(row.transactionId),
        };
        return item;
      }

      const { row, tripName, preset } = entry.data;
      const details = groupDetailsById.get(row.id)!;
      const lineNames: Record<string, string> = {};
      for (const id of detailIds(details)) {
        const name = names.participants.get(id);
        if (name !== undefined) lineNames[id] = name;
      }
      const item: GroupActivityItem = {
        id: row.id,
        action: row.action as ActivityAction,
        actorName: actorName(names, row),
        deviceShort: row.actorDevice ? row.actorDevice.slice(0, 6) : null,
        details,
        createdAt: row.createdAt,
        tripId: row.tripId,
        tripName,
        kind: preset === 'direct' ? 'direct' : 'group',
        names: lineNames,
      };
      return item;
    });

    const last = items[items.length - 1];
    const page: MyActivityPage = {
      items,
      next: hasMore && last ? `${last.createdAt}~${last.id}` : null,
    };
    return c.json(page);
  });

  return app;
}
