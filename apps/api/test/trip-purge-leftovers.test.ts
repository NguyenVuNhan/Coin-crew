import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import type { Env } from '@cc/api-db/env';
import { purgeDeletedGroups } from '../src/trips/purge';
import { seedUser, U } from './helpers';

async function execSql(query: string, ...binds: unknown[]): Promise<void> {
  await env.DB.prepare(query).bind(...binds).run();
}

async function countRows(table: string, column: string, value: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT count(*) AS cnt FROM "${table}" WHERE "${column}" = ?`)
    .bind(value)
    .first<{ cnt: number }>();
  return row?.cnt ?? 0;
}

describe('purgeDeletedGroups (GR-9 leftovers)', () => {
  beforeEach(async () => {
    await seedUser(U.minh, 'Minh');
  });

  it('deletes trip_balance_cache, personal_event_groups, and personal_event_share_marks for purged groups only', async () => {
    const nowStr = '2026-11-10T00:00:00.000Z';
    const purgeNow = new Date('2026-12-22T00:30:00.000Z');
    const dueTripId = 'trip-purge-gr9-due';
    const keepTripId = 'trip-purge-gr9-keep';
    const eventId = 'evt-gr9-1';
    const dueRootId = 'root-gr9-due';
    const keepRootId = 'root-gr9-keep';

    await execSql(
      `INSERT INTO trips (id, name, preset, currency, organiser_user_id, group_token, view_token, version, created_at, archived_at, delete_after)
       VALUES (?, 'Due Trip', 'trip', 'VND', ?, 'gt-due', 'vt-due', 1, ?, ?, ?),
              (?, 'Keep Trip', 'trip', 'VND', ?, 'gt-keep', 'vt-keep', 1, ?, NULL, NULL)`,
      dueTripId,
      U.minh,
      nowStr,
      '2026-11-15T00:00:00.000Z',
      '2026-12-22T00:30:00.000Z',
      keepTripId,
      U.minh,
      nowStr,
    );

    await execSql(
      `INSERT INTO participants (id, trip_id, name, normalized_name, user_id, is_admin, status, sort_order, created_at)
       VALUES ('p-due', ?, 'Minh', 'minh', ?, 1, 'active', 0, ?),
              ('p-keep', ?, 'Minh', 'minh', ?, 1, 'active', 0, ?)`,
      dueTripId,
      U.minh,
      nowStr,
      keepTripId,
      U.minh,
      nowStr,
    );

    await execSql(
      `INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, created_at, updated_at)
       VALUES ('tx-due-v2', ?, 'tx-due-v1', 1, ?, 'expense', 'Dinner', 100000, 'VND', '2026-11-10', 'p-due', 'equal', 'approved', 'p-due', ?, ?),
              ('tx-keep-v1', ?, NULL, 1, ?, 'expense', 'Lunch', 50000, 'VND', '2026-11-10', 'p-keep', 'equal', 'approved', 'p-keep', ?, ?)`,
      dueRootId,
      dueTripId,
      nowStr,
      nowStr,
      keepRootId,
      keepTripId,
      nowStr,
      nowStr,
    );

    await execSql(
      `INSERT INTO trip_balance_cache (trip_id, trip_version, balances_json, rounded_balances_json, suggestions_json, waiting_json, oldest_shared_json, updated_at)
       VALUES (?, 1, '{}', '{}', '[]', '{}', 'null', ?),
              (?, 1, '{}', '{}', '[]', '{}', 'null', ?)`,
      dueTripId,
      nowStr,
      keepTripId,
      nowStr,
    );

    await execSql(
      `INSERT INTO personal_events (id, user_id, name, start_date, counts_from, created_at, updated_at)
       VALUES (?, ?, 'Event 1', '2026-11-01', '2026-11-01', ?, ?)`,
      eventId,
      U.minh,
      nowStr,
      nowStr,
    );

    await execSql(
      `INSERT INTO personal_event_groups (event_id, trip_id)
       VALUES (?, ?), (?, ?)`,
      eventId,
      dueTripId,
      eventId,
      keepTripId,
    );

    await execSql(
      `INSERT INTO personal_event_share_marks (user_id, root_id, event_id, state)
       VALUES (?, ?, ?, 'tagged'), (?, ?, ?, 'skipped')`,
      U.minh,
      dueRootId,
      eventId,
      U.minh,
      keepRootId,
      eventId,
    );

    await purgeDeletedGroups(env as unknown as Env, purgeNow);

    expect(await countRows('trips', 'id', dueTripId)).toBe(0);
    expect(await countRows('trip_balance_cache', 'trip_id', dueTripId)).toBe(0);
    expect(await countRows('personal_event_groups', 'trip_id', dueTripId)).toBe(0);
    expect(await countRows('personal_event_share_marks', 'root_id', dueRootId)).toBe(0);

    expect(await countRows('trips', 'id', keepTripId)).toBe(1);
    expect(await countRows('trip_balance_cache', 'trip_id', keepTripId)).toBe(1);
    expect(await countRows('personal_event_groups', 'trip_id', keepTripId)).toBe(1);
    expect(await countRows('personal_event_share_marks', 'root_id', keepRootId)).toBe(1);
  });
});
