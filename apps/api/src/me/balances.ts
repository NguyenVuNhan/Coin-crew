import { Hono } from 'hono';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { pairItems, type MergePlace, type TripPairInput } from '@cc/api-domain';
import { type PeopleSummaryResponse, type PersonSummary } from '@cc/core-groups';
import { type PersonItem, type PersonKey, type Transfer } from '@cc/core';
import type { AppBindings } from '@cc/api-db/env';
import { getDb, type Db } from '@cc/api-db/client';
import { nicknames, participants, personLinks, tripBalanceCache, trips, tripViews } from '@cc/api-db/schema';
import { getSessionUser, requireUser } from '@cc/api-auth/session';
import { getSnapshot, loadLedgerSourcesBatch, settleLedger, type TripSnapshot } from '../trips/snapshot';
import { buildTripBalanceCachePayload, upsertTripBalanceCacheBatch, type TripBalanceCachePayload, type WaitingPaymentItem } from '../trips/balanceCache';
import type { TripRow } from '@cc/api-auth/actor';
import { ApiError } from '@cc/api-util/errors';
import { nowIso } from '@cc/api-util/ids';

/** A participant in one of the caller's trips, with its account's identity when signed in. */
export interface OtherRow {
  id: string;
  trip_id: string;
  name: string;
  user_id: string | null;
  status: 'active' | 'pending' | 'merged' | 'left';
  user_name: string | null;
  user_email: string | null;
  user_google_sub: string | null;
  user_zalo_sub: string | null;
  user_zalo_name: string | null;
  user_avatar_url: string | null;
}

interface WaitingPart {
  paymentId: string;
  key: PersonKey;
  /** > 0: the person pays the caller. */
  signed: number;
  toMe: boolean;
}

interface Person {
  summary: PersonSummary;
  inputs: TripPairInput[];
  waiting: boolean;
}

/**
 * Cold rebuilds allowed per request. A rebuild costs about 8 queries (measured 8–9 with the
 * cache read, which is skipped here), and a Worker gets 50 D1 queries per invocation:
 * 4 fixed queries + 4 rebuilds stays well under 45. Each request warms more caches, so a
 * client that asks again while `incomplete` is true converges.
 */
export const MAX_COLD_REBUILDS = 4;

/** The cached view when it is current, else null. */
function cachedSnapshot(trip: TripRow, viewVersion: number | null, viewJson: string | null): TripSnapshot | null {
  if (viewJson === null || viewVersion !== trip.version) return null;
  try {
    const cached = JSON.parse(viewJson) as TripSnapshot;
    // Same rule as getSnapshot: views from before the fund or ratings get rebuilt.
    return 'fund' in cached && 'ratings' in cached ? cached : null;
  } catch {
    return null;
  }
}

/** createdAt of the oldest approved expense that involves both people. */
function oldestShared(snapshot: TripSnapshot, a: string, b: string): string | null {
  let oldest: string | null = null;
  for (const e of snapshot.expenses) {
    if (e.status !== 'approved' || !e.createdAt) continue;
    const ids = new Set([e.payerId, ...e.shares.map((s) => s.participantId)]);
    if (ids.has(a) && ids.has(b) && (oldest === null || e.createdAt < oldest)) oldest = e.createdAt;
  }
  return oldest;
}

/** One of the caller's active participations, with the trip and its cached balance summary. */
export interface MyTripRow {
  trip: TripRow;
  myPid: string;
  myIsAdmin: number;
  cacheVersion: number | null;
  suggestionsJson: string | null;
  waitingJson: string | null;
  oldestSharedJson: string | null;
}

/** A place of a person, with the participant's own name and account there. */
export interface PeoplePlace extends MergePlace {
  name: string;
  userId: string | null;
}

/** Who a participant stands for in the caller's lists. */
export interface ResolvedPerson {
  key: PersonKey;
  name: string;
  userId: string | null;
  /** The group of an unlinked group guest (null for accounts, linked guests and the caller's ledger). */
  groupLabel: string | null;
}

export interface PeopleIndex {
  /** Everyone the caller shares a trip with (merged participants left out), by canonical key. */
  people: Map<PersonKey, { name: string; userId: string | null; places: PeoplePlace[] }>;
  /** Trips where the caller may merge or rename: admin, organiser, and the caller's own ledger. */
  adminTripIds: Set<string>;
  /** Participant id -> the key it is shown under (only for participants in `people`). */
  keyOfPid: Map<string, PersonKey>;
  mine: MyTripRow[];
  byPid: Map<string, OtherRow>;
  links: { participantId: string; personPid: string; kind: 'import' | 'merge' }[];
  nicknameOf: Map<PersonKey, string>;
  /** The person `pid` stands for in `trip`, or null when the caller doesn't see it as someone else. */
  resolve(pid: string, trip: TripRow): ResolvedPerson | null;
}

/**
 * Everyone the caller shares a group or ledger with, grouped the way the people list shows them:
 * accounts by user, guests by the ledger person they are linked to. Four fixed queries (one when the
 * caller is in no trip), each binding only the caller's id.
 */
export async function loadPeopleIndex(db: Db, userId: string): Promise<PeopleIndex> {
  const mine: MyTripRow[] = await db
    .select({
      trip: trips,
      myPid: participants.id,
      myIsAdmin: participants.isAdmin,
      cacheVersion: tripBalanceCache.tripVersion,
      suggestionsJson: tripBalanceCache.suggestionsJson,
      waitingJson: tripBalanceCache.waitingJson,
      oldestSharedJson: tripBalanceCache.oldestSharedJson,
    })
    .from(participants)
    .innerJoin(trips, eq(trips.id, participants.tripId))
    .leftJoin(tripBalanceCache, eq(tripBalanceCache.tripId, trips.id))
    .where(and(eq(participants.userId, userId), eq(participants.status, 'active')));

  const [others, links, nicks] = mine.length === 0
    ? [[], [], []]
    : await Promise.all([
      db.all<OtherRow>(sql`
        SELECT p.id AS id, p.trip_id AS trip_id, p.name AS name, p.user_id AS user_id, p.status AS status, u.name AS user_name,
          u.email AS user_email, u.google_sub AS user_google_sub, u.zalo_sub AS user_zalo_sub, u.zalo_name AS user_zalo_name,
          u.avatar_url AS user_avatar_url
        FROM participants p LEFT JOIN users u ON u.id = p.user_id
        WHERE p.trip_id IN (SELECT m.trip_id FROM participants m WHERE m.user_id = ${userId} AND m.status = 'active')
      `),
      db.select({ participantId: personLinks.participantId, personPid: personLinks.personPid, kind: personLinks.kind }).from(personLinks).where(eq(personLinks.ownerUserId, userId)),
      db.select({ personKey: nicknames.personKey, nickname: nicknames.nickname }).from(nicknames).where(eq(nicknames.ownerUserId, userId)),
    ]);

  const byPid = new Map(others.map((o) => [o.id, o]));
  const linkOf = new Map(links.map((l) => [l.participantId, l.personPid]));
  const nicknameOf = new Map(nicks.map((n) => [n.personKey as PersonKey, n.nickname]));

  const resolve = (pid: string, trip: TripRow): ResolvedPerson | null => {
    const other = byPid.get(pid);
    if (!other || other.user_id === userId) return null;
    const isDirect = trip.preset === 'direct';
    const ownLedger = isDirect && trip.organiserUserId === userId;
    // In someone else's ledger the caller has a pair with its owner only, never with the owner's contacts.
    if (isDirect && !ownLedger && other.user_id !== trip.organiserUserId) return null;

    if (other.user_id) return { key: `u:${other.user_id}`, name: other.user_name ?? other.name, userId: other.user_id, groupLabel: null };
    const linked = linkOf.get(pid);
    const linkTarget = linked ? byPid.get(linked) : undefined;
    // A guest merged into an account nets under that account.
    if (linked && linkTarget?.user_id) {
      return { key: `u:${linkTarget.user_id}`, name: linkTarget.user_name ?? linkTarget.name, userId: linkTarget.user_id, groupLabel: null };
    }
    if (linked) return { key: `p:${linked}`, name: linkTarget?.name ?? other.name, userId: null, groupLabel: null };
    return { key: `p:${pid}`, name: other.name, userId: null, groupLabel: ownLedger ? null : trip.name };
  };

  const adminTripIds = new Set<string>();
  const people: PeopleIndex['people'] = new Map();
  const keyOfPid = new Map<string, PersonKey>();
  const tripOf = new Map(mine.map((r) => [r.trip.id, r.trip]));
  // The caller's own ledger is always theirs to change (they organise it).
  for (const r of mine) {
    if (r.myIsAdmin === 1 || r.trip.organiserUserId === userId) adminTripIds.add(r.trip.id);
  }
  for (const o of others) {
    if (o.status === 'merged') continue;
    const trip = tripOf.get(o.trip_id);
    const person = trip ? resolve(o.id, trip) : null;
    if (!trip || !person) continue;
    keyOfPid.set(o.id, person.key);
    let entry = people.get(person.key);
    if (!entry) {
      entry = { name: person.name, userId: person.userId, places: [] };
      people.set(person.key, entry);
    }
    entry.places.push({
      tripId: trip.id,
      tripName: trip.name,
      kind: trip.preset === 'direct' ? 'direct' : 'group',
      participantId: o.id,
      // Nothing can be merged or requested in an archived group, nor for someone who left it.
      archived: trip.archivedAt !== null || o.status === 'left',
      name: o.name,
      userId: o.user_id,
    });
  }

  return { people, adminTripIds, keyOfPid, mine, byPid, links, nicknameOf, resolve };
}

interface WarmTripCache {
  row: MyTripRow;
  suggestions: Transfer[];
  waiting: WaitingPaymentItem[];
  oldestShared: Record<string, string>;
}

function hasNothingOpen(suggestions: Transfer[], waiting: WaitingPaymentItem[], me: string): boolean {
  return (
    !suggestions.some((s) => s.fromId === me || s.toId === me) &&
    !waiting.some((p) => p.fromId === me || p.toId === me)
  );
}

/**
 * Everyone the caller has money open with, across their groups (archived ones too) and
 * their personal ledger. Four fixed queries, one more only when a payment waits on the caller
 * (to find its settlement), plus 3 batch queries + batch cache upsert when any trips are stale.
 * Every query binds only the caller's id (D1 allows 100 bound parameters).
 */
export async function loadPeopleSummary(db: Db, userId: string): Promise<PeopleSummaryResponse> {
  const index = await loadPeopleIndex(db, userId);
  const { mine, byPid, links, nicknameOf } = index;
  if (mine.length === 0) return { people: [], incomplete: false };
  const people = new Map<PersonKey, Person>();

  const warm: WarmTripCache[] = [];
  const cold: MyTripRow[] = [];
  for (const row of mine) {
    if (
      row.cacheVersion === row.trip.version &&
      row.suggestionsJson !== null &&
      row.waitingJson !== null &&
      row.oldestSharedJson !== null
    ) {
      try {
        const suggestions = JSON.parse(row.suggestionsJson) as Transfer[];
        const waiting = JSON.parse(row.waitingJson) as WaitingPaymentItem[];
        const oldest = JSON.parse(row.oldestSharedJson) as Record<string, string>;
        if (row.trip.archivedAt === null || !hasNothingOpen(suggestions, waiting, row.myPid)) {
          warm.push({ row, suggestions, waiting, oldestShared: oldest });
        }
        continue;
      } catch {
        // Recomputed below like any other stale cache.
      }
    }
    cold.push(row);
  }

  const incomplete = cold.length > MAX_COLD_REBUILDS;
  if (cold.length > 0) {
    // Rebuild the caller's ledger first, then open groups, newest first; archived ones last.
    const rank = (r: MyTripRow) =>
      r.trip.preset === 'direct' && r.trip.organiserUserId === userId ? 0 : r.trip.archivedAt === null ? 1 : 2;
    cold.sort((a, b) => rank(a) - rank(b) || b.trip.createdAt.localeCompare(a.trip.createdAt));
    const toRebuild = cold.slice(0, MAX_COLD_REBUILDS);
    const rebuildIds = toRebuild.map((r) => r.trip.id);

    const staleTripIds = db
      .select({ id: trips.id })
      .from(trips)
      .where(inArray(trips.id, rebuildIds));
    const sources = await loadLedgerSourcesBatch(db, staleTripIds);
    const payloads: TripBalanceCachePayload[] = [];

    for (const row of toRebuild) {
      let previous: Transfer[] | undefined;
      if (row.suggestionsJson !== null) {
        try {
          previous = JSON.parse(row.suggestionsJson) as Transfer[];
        } catch {
          previous = undefined;
        }
      }
      const source = sources.get(row.trip.id);
      let payload: TripBalanceCachePayload;
      if (source && source.people.length > 0) {
        const settled = settleLedger(row.trip, source, previous);
        payload = buildTripBalanceCachePayload(row.trip, source, settled);
        payloads.push(payload);
      } else {
        const snap = await getSnapshot(db, row.trip);
        payload = buildTripBalanceCachePayload(
          row.trip,
          { people: snap.people, expenses: snap.expenses, payments: snap.payments },
          { balances: snap.balances, suggestions: snap.suggestions },
        );
      }
      if (row.trip.archivedAt === null || !hasNothingOpen(payload.suggestions, payload.waiting, row.myPid)) {
        warm.push({
          row,
          suggestions: payload.suggestions,
          waiting: payload.waiting,
          oldestShared: payload.oldestShared,
        });
      }
    }

    await upsertTripBalanceCacheBatch(db, payloads, nowIso());
  }

  const waitingParts: WaitingPart[] = [];

  for (const { row, suggestions, waiting, oldestShared: oldestMap } of warm) {
    const trip = row.trip;
    const me = row.myPid;
    const isDirect = trip.preset === 'direct';

    const otherPids = new Set<string>();
    for (const s of suggestions) {
      if (s.fromId === me) otherPids.add(s.toId);
      else if (s.toId === me) otherPids.add(s.fromId);
    }
    const waitingWith = new Map<string, WaitingPaymentItem[]>();
    for (const p of waiting) {
      const other = p.fromId === me ? p.toId : p.toId === me ? p.fromId : null;
      if (other) {
        otherPids.add(other);
        const list = waitingWith.get(other) ?? [];
        list.push(p);
        waitingWith.set(other, list);
      }
    }

    for (const pid of otherPids) {
      const resolved = index.resolve(pid, trip);
      if (!resolved) continue;
      const { key, name, userId: personUserId, groupLabel } = resolved;

      let person = people.get(key);
      if (!person) {
        person = {
          summary: { key, name, nickname: nicknameOf.get(key) ?? null, userId: personUserId, groupLabel, total: 0, items: [], waiting: [], linked: [] },
          inputs: [],
          waiting: false,
        };
        people.set(key, person);
      }
      const waitingPayments = waitingWith.get(pid);
      if (waitingPayments) {
        person.waiting = true;
        for (const p of waitingPayments) {
          const toMe = p.toId === me;
          waitingParts.push({ paymentId: p.id, key, signed: toMe ? p.amountClaimed : -p.amountClaimed, toMe });
        }
      }
      const pairKey = me < pid ? `${me}~${pid}` : `${pid}~${me}`;
      person.inputs.push({
        tripId: trip.id,
        tripName: trip.name,
        kind: isDirect ? 'direct' : 'group',
        ownerPid: me,
        otherPid: pid,
        suggestions,
        oldestOpenAt: oldestMap[pairKey] ?? trip.createdAt,
        writable: true,
      });
    }
  }

  const waitingOf = await waitingSettlements(db, userId, waitingParts);

  // Everyone the owner merged into a shown person, from the link rows already loaded. A person's
  // own source (the guest their ledger row was made from) is not a merge and is left out.
  const tripOf = new Map(mine.map((r) => [r.trip.id, r.trip]));
  for (const l of links) {
    if (l.kind !== 'merge') continue;
    const target = byPid.get(l.personPid);
    const entry = byPid.get(l.participantId);
    const trip = entry ? tripOf.get(entry.trip_id) : undefined;
    if (!target || !entry || !trip || entry.user_id) continue;
    const person = people.get(target.user_id ? `u:${target.user_id}` : `p:${target.id}`);
    person?.summary.linked.push({
      participantId: entry.id,
      name: entry.name,
      tripName: trip.name,
      kind: trip.preset === 'direct' ? 'direct' : 'group',
    });
  }

  const out: PersonSummary[] = [];
  for (const person of people.values()) {
    const items: PersonItem[] = [];
    for (const input of person.inputs) {
      const [item] = pairItems([input]);
      if (item) items.push({ ...item, ownerPid: input.ownerPid, otherPid: input.otherPid });
    }
    items.sort((a, b) => a.oldestOpenAt.localeCompare(b.oldestOpenAt));
    const total = items.reduce((sum, i) => sum + i.amount, 0);
    if (total === 0 && !person.waiting) continue;
    const linked = [...person.summary.linked].sort((a, b) => a.tripName.localeCompare(b.tripName) || a.name.localeCompare(b.name) || a.participantId.localeCompare(b.participantId));
    out.push({ ...person.summary, items, total, waiting: waitingOf.get(person.summary.key) ?? [], linked });
  }
  out.sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.name.localeCompare(b.name));
  return { people: out, incomplete };
}

/**
 * Groups the caller's waiting payments into settlements (payments tagged `{"settlementId"}`),
 * per person, keeping only those the caller can confirm: the parts sum toward the caller.
 * One query, and only when something is waiting; it binds only the caller's id.
 */
async function waitingSettlements(db: Db, userId: string, parts: WaitingPart[]): Promise<Map<PersonKey, PersonSummary['waiting']>> {
  const out = new Map<PersonKey, PersonSummary['waiting']>();
  if (parts.length === 0) return out;

  const rows = await db.all<{ id: string; meta_json: string }>(sql`
    SELECT t.id AS id, t.meta_json AS meta_json
    FROM transactions t
    WHERE t.type = 'payment' AND t.is_latest = 1 AND t.status = 'says_paid' AND t.meta_json LIKE '%settlementId%'
      AND t.trip_id IN (SELECT m.trip_id FROM participants m WHERE m.user_id = ${userId} AND m.status = 'active')
  `);
  const settlementOf = new Map<string, string>();
  for (const row of rows) {
    try {
      const meta = JSON.parse(row.meta_json) as { settlementId?: unknown };
      if (typeof meta.settlementId === 'string') settlementOf.set(row.id, meta.settlementId);
    } catch {
      // Not a settlement part.
    }
  }

  const sums = new Map<string, { key: PersonKey; net: number; toMe: boolean }>();
  for (const part of parts) {
    const settlementId = settlementOf.get(part.paymentId);
    if (!settlementId) continue;
    const sum = sums.get(settlementId) ?? { key: part.key, net: 0, toMe: false };
    sum.net += part.signed;
    sum.toMe ||= part.toMe;
    sums.set(settlementId, sum);
  }
  for (const [settlementId, sum] of sums) {
    // Only the receiver of the real money answers a settlement (not the one who recorded it).
    if (!sum.toMe || sum.net <= 0) continue;
    const list = out.get(sum.key) ?? [];
    list.push({ settlementId, amount: Math.abs(sum.net), direction: sum.net >= 0 ? 'toOwner' : 'fromOwner' });
    out.set(sum.key, list);
  }
  return out;
}

/** One open item with the person, with the two participants that stand for owner and person there. */
export interface PersonTripItem extends PersonItem {
  writable: boolean;
  ownerPid: string;
  personPid: string;
}

export interface PersonItems {
  /** Canonical key: a guest linked to a ledger person is that ledger person. */
  key: PersonKey;
  name: string;
  userId: string | null;
  /** Every open item, from every group (archived ones too) where the person has a participant. */
  items: PersonTripItem[];
  /** The owner's ledger, when the person has a row in it. */
  ledger: { tripId: string; ownerPid: string; personPid: string } | null;
  /** An unlinked group guest: the participant a new ledger row should be linked from. */
  guestPid: string | null;
  /** The snapshot of every trip in `items`' search (where the person has a participant), by trip id. */
  snapshots: Map<string, TripSnapshot>;
  /** The trip row of every trip in `snapshots`, by trip id. */
  trips: Map<string, TripRow>;
  /** D1 statements this load prepared (counts toward the 50-per-invocation budget). */
  queries: number;
  /** Snapshot rebuilds this load did. */
  rebuilt: number;
}

/**
 * Cold rebuilds allowed per settlement. A rebuild costs up to 9 statements; 3 fixed queries plus
 * 3 rebuilds leaves about 20 of the 50 for the writes. More cold groups than this: TRY_AGAIN
 * (the rebuilds done here warm the cache, so a retry converges).
 */
export const MAX_SETTLE_REBUILDS = 3;
export const REBUILD_COST = 9;

interface PersonRow {
  id: string;
  trip_id: string;
  name: string;
  user_id: string | null;
}

/**
 * Everything open between the owner and one person, for a settlement. Unlike loadPeopleSummary it
 * never answers with a partial picture: it looks only at trips where the person has a participant,
 * rebuilds those snapshots, and throws 409 TRY_AGAIN when more than maxRebuilds are cold.
 * Returns null when the key is not someone the owner shares a group or ledger with.
 */
export async function loadPersonItems(db: Db, userId: string, key: PersonKey, maxRebuilds = MAX_SETTLE_REBUILDS): Promise<PersonItems | null> {
  let queries = 0;
  const myTrips = sql`SELECT m.trip_id FROM participants m WHERE m.user_id = ${userId} AND m.status = 'active'`;

  // An account, plus the guests the caller merged into that account's ledger row.
  const accountCond = (otherUser: string) => sql`(p.user_id = ${otherUser} OR (p.user_id IS NULL AND p.id IN (
    SELECT pl.participant_id FROM person_links pl JOIN participants lt ON lt.id = pl.person_pid
    WHERE pl.owner_user_id = ${userId} AND lt.user_id = ${otherUser})))`;

  let cond;
  let canonical: PersonKey = key;
  if (key.startsWith('u:')) {
    const otherUser = key.slice(2);
    if (otherUser === userId || otherUser === '') return null;
    cond = accountCond(otherUser);
  } else {
    let target = key.slice(2);
    if (target === '') return null;
    const link = await db
      .select({ personPid: personLinks.personPid, status: participants.status, mergedInto: participants.mergedInto, userId: participants.userId })
      .from(personLinks)
      .leftJoin(participants, eq(participants.id, personLinks.personPid))
      .where(and(eq(personLinks.ownerUserId, userId), eq(personLinks.participantId, target)))
      .get();
    queries += 1;
    if (link?.userId) {
      // A guest merged into an account is that account.
      if (link.userId === userId) return null;
      canonical = `u:${link.userId}`;
      cond = accountCond(link.userId);
    } else {
      // A link left on a merged ledger row means its survivor.
      if (link) target = link.status === 'merged' && link.mergedInto ? link.mergedInto : link.personPid;
      canonical = `p:${target}`;
      cond = sql`p.user_id IS NULL AND (p.id = ${target} OR p.id IN (SELECT pl.participant_id FROM person_links pl WHERE pl.owner_user_id = ${userId} AND pl.person_pid = ${target}))`;
    }
  }
  const accountId = canonical.startsWith('u:') ? canonical.slice(2) : null;
  /** The row that is the person itself (not one folded in by a link). */
  const isCanonical = (r: PersonRow) => (accountId ? r.user_id === accountId : r.id === canonical.slice(2));

  // Someone else's ledger holds a pair with its owner only (not with the owner's other contacts).
  const visible = sql`p.trip_id NOT IN (SELECT d.id FROM trips d WHERE d.preset = 'direct' AND d.organiser_user_id <> ${userId} AND (p.user_id IS NULL OR p.user_id <> d.organiser_user_id))`;
  const rows = await db.all<PersonRow>(sql`
    SELECT p.id AS id, p.trip_id AS trip_id, p.name AS name, p.user_id AS user_id
    FROM participants p
    WHERE (${cond}) AND p.status <> 'merged' AND (${visible}) AND p.trip_id IN (${myTrips})
  `);
  queries += 1;
  if (rows.length === 0) return null;

  const mine = await db
    .select({ trip: trips, myPid: participants.id, viewVersion: tripViews.version, viewJson: tripViews.json })
    .from(participants)
    .innerJoin(trips, eq(trips.id, participants.tripId))
    .leftJoin(tripViews, eq(tripViews.tripId, trips.id))
    .where(and(
      eq(participants.userId, userId),
      eq(participants.status, 'active'),
      sql`${trips.id} IN (SELECT p.trip_id FROM participants p WHERE (${cond}) AND p.status <> 'merged' AND (${visible}))`,
    ));
  queries += 1;

  const cold = mine.filter((r) => !cachedSnapshot(r.trip, r.viewVersion, r.viewJson));
  if (cold.length > maxRebuilds) {
    // Warm what fits so a retry gets further, then refuse: never settle on a partial picture.
    for (const row of cold.slice(0, maxRebuilds)) {
      const cache = row.viewJson !== null && row.viewVersion !== null ? { version: row.viewVersion, json: row.viewJson } : null;
      await getSnapshot(db, row.trip, cache);
    }
    throw new ApiError('TRY_AGAIN', 409, 'Still adding things up. Try again.');
  }

  let rebuilt = 0;
  const items: PersonTripItem[] = [];
  let ledger: PersonItems['ledger'] = null;
  const snapshots = new Map<string, TripSnapshot>();
  const tripsById = new Map<string, TripRow>();
  for (const row of mine) {
    const trip = row.trip;
    let snapshot = cachedSnapshot(trip, row.viewVersion, row.viewJson);
    if (!snapshot) {
      const cache = row.viewJson !== null && row.viewVersion !== null ? { version: row.viewVersion, json: row.viewJson } : null;
      snapshot = await getSnapshot(db, trip, cache);
      rebuilt += 1;
    }
    snapshots.set(trip.id, snapshot);
    tripsById.set(trip.id, trip);
    const isDirect = trip.preset === 'direct';
    const ownLedger = isDirect && trip.organiserUserId === userId;
    for (const person of rows) {
      if (person.trip_id !== trip.id) continue;
      // The person's own ledger row; ledger guests merged into it keep their own items.
      if (ownLedger && ledger === null && isCanonical(person)) ledger = { tripId: trip.id, ownerPid: row.myPid, personPid: person.id };
      const [item] = pairItems([{
        tripId: trip.id,
        tripName: trip.name,
        kind: isDirect ? 'direct' : 'group',
        ownerPid: row.myPid,
        otherPid: person.id,
        suggestions: snapshot.suggestions,
        oldestOpenAt: oldestShared(snapshot, row.myPid, person.id) ?? trip.createdAt,
        writable: true,
      }]);
      if (item) items.push({ ...item, writable: true, ownerPid: row.myPid, otherPid: person.id, personPid: person.id });
    }
  }
  queries += rebuilt * REBUILD_COST;

  const named = rows.find(isCanonical) ?? rows[0]!;
  items.sort((a, b) => a.oldestOpenAt.localeCompare(b.oldestOpenAt));
  return {
    key: canonical,
    name: named.name,
    userId: accountId,
    items,
    ledger,
    guestPid: canonical.startsWith('p:') && ledger === null ? canonical.slice(2) : null,
    snapshots,
    trips: tripsById,
    queries,
    rebuilt,
  };
}

export function balanceRoutes(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.get('/me/people/summary', requireUser, async (c) => {
    const user = (await getSessionUser(c))!;
    return c.json(await loadPeopleSummary(getDb(c.env), user.id));
  });

  return app;
}
