import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import type { MeResponse } from '@cc/core';
import type { Env } from '@cc/api-db/env';
import { purgeDeletedUsers } from '../src/auth/purgeUsers';
import { call, json, linkMember, memberSid, seedExpenses, seedMinhBank, seedTrip, seedUser, PID, T, U } from './helpers';

const TS = '2026-10-12T00:00:00.000Z';
const DAY = 86_400_000;

async function sql(query: string, ...binds: unknown[]): Promise<void> {
  await env.DB.prepare(query).bind(...binds).run();
}

async function count(table: string, where = '1 = 1', ...binds: unknown[]): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)
    .bind(...binds)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

const post = (path: string, sid: string) => call(path, { method: 'POST', headers: { Cookie: `sid=${sid}` } });

async function seedTripRow(id: string, organiser: string, preset: 'trip' | 'direct' = 'trip'): Promise<void> {
  await sql(
    'INSERT INTO trips (id, name, preset, currency, organiser_user_id, group_token, view_token, version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)',
    id, `Group ${id}`, preset, 'VND', organiser, `g-${id}`, `v-${id}`, TS,
  );
}

async function seedParticipant(id: string, tripId: string, name: string, userId: string | null, createdAt = TS, zaloSub: string | null = null): Promise<void> {
  await sql(
    "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, zalo_sub, status, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, 'active', 0, ?)",
    id, tripId, name, name.toLowerCase(), userId, zaloSub, createdAt,
  );
}

/** Minh with a bit of everything: groups organised and joined, a direct ledger, personal data. */
async function seedMinhEverything(): Promise<void> {
  // t-1: Minh organises; An is a signed-in member, Bình and Chi are guests. Money history is on it.
  await seedTrip();
  await seedExpenses();
  await seedMinhBank();
  await linkMember(PID.A, U.an, 'An');
  await sql("UPDATE users SET zalo_sub = 'z-minh' WHERE id = ?", U.minh);
  await sql("UPDATE participants SET zalo_sub = 'z-minh' WHERE id = ?", PID.M);

  // t-solo: Minh organises and is the only active member.
  await seedTripRow('t-solo', U.minh);
  await seedParticipant('p-solo-minh', 't-solo', 'Minh', U.minh);

  // t-guests: Minh organises with only guests besides him (nobody signed in to take over).
  await seedTripRow('t-guests', U.minh);
  await seedParticipant('p-guests-minh', 't-guests', 'Minh', U.minh);
  await seedParticipant('p-guests-binh', 't-guests', 'Bình', null);

  // t-an: An organises; Minh is a member there.
  await seedTripRow('t-an', U.an);
  await seedParticipant('p-an-an', 't-an', 'An', U.an);
  await seedParticipant('p-an-minh', 't-an', 'Minh', U.minh, TS, 'z-minh');

  // Minh's direct ledger, with a person and an expense in it.
  await seedTripRow('t-direct', U.minh, 'direct');
  await seedParticipant('p-direct-minh', 't-direct', 'Minh', U.minh);
  await seedParticipant('p-direct-lan', 't-direct', 'Lan', null);
  await sql(
    "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, created_at, updated_at) VALUES ('d-1', 'd-1', NULL, 1, 't-direct', 'expense', 'Lunch', 100000, 'VND', '2026-10-10', 'p-direct-minh', 'equal', 'approved', 'p-direct-minh', ?, ?)",
    TS, TS,
  );
  await sql("INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES ('d-1', 'p-direct-lan', 1, 100000)");

  // Personal data.
  await sql(
    "INSERT INTO personal_wallets (id, user_id, name, start_amount, start_date, created_at, updated_at) VALUES ('w-minh', ?, 'Cash', 0, '2026-10-01', ?, ?)",
    U.minh, TS, TS,
  );
  await sql(
    "INSERT INTO personal_transactions (id, user_id, wallet_id, type, amount, date, created_at, updated_at) VALUES ('pt-minh', ?, 'w-minh', 'expense', 5000, '2026-10-02', ?, ?)",
    U.minh, TS, TS,
  );
  await sql(
    "INSERT INTO personal_capture_keys (id, user_id, name, key_hash, last4, created_at) VALUES ('ck-minh', ?, 'Phone', 'hash-minh', '1234', ?)",
    U.minh, TS,
  );
  await sql("INSERT INTO personal_capture_counters (scope, window, count) VALUES ('key:ck-minh', 'd:2026-10-02', 3), (?, 'd:2026-10-02', 3)", `user:${U.minh}`);
  await sql('INSERT INTO user_personal_settings (user_id, enabled, updated_at) VALUES (?, 1, ?)', U.minh, TS);
  await sql('INSERT INTO user_notification_settings (user_id, updated_at) VALUES (?, ?)', U.minh, TS);
  await sql(
    "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at, updated_at) VALUES ('ps-minh', ?, 'https://push.example/minh', 'p', 'a', ?, ?)",
    U.minh, TS, TS,
  );
  await sql(
    "INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, created_at, expires_at) VALUES ('amr-1', ?, ?, 'google', 'g-x', 'pending', ?, '2099-01-01T00:00:00.000Z')",
    U.an, U.minh, TS,
  );
  await sql('INSERT INTO nicknames (owner_user_id, person_key, nickname, updated_at) VALUES (?, ?, ?, ?)', U.an, `u:${U.minh}`, 'Minh béo', TS);
  await sql('INSERT INTO nicknames (owner_user_id, person_key, nickname, updated_at) VALUES (?, ?, ?, ?)', U.minh, `u:${U.an}`, 'An', TS);
  await sql("INSERT INTO devices (id_hash, zalo_sub, created_at, last_seen_at) VALUES ('dev-minh', 'z-minh', ?, ?)", TS, TS);
  await sql("INSERT INTO device_participants (device_hash, trip_id, participant_id, last_used_at) VALUES ('dev-minh', 't-an', 'p-an-minh', ?)", TS);
  // An's own bank details and session survive.
  await sql(
    "INSERT INTO bank_details (id, user_id, bin, account_number, holder_name, status, consent_at, created_at) VALUES ('b-an', ?, '970407', '111', 'AN', 'approved', ?, ?)",
    U.an, TS, TS,
  );
}

async function scheduleMinh(): Promise<{ sid: string; deleteAfter: string }> {
  const sid = await memberSid(U.minh, 'Minh');
  const { deleteAfter } = await json<{ deleteAfter: string }>(post('/api/me/delete', sid));
  return { sid, deleteAfter };
}

describe('POST /api/me/delete and /api/me/delete/cancel', () => {
  it('needs a signed-in user', async () => {
    const res = await call('/api/me/delete', { method: 'POST' });
    expect(res.status).toBe(401);
  });

  it('schedules ~30 days ahead, is idempotent, shows on /api/me, and cancel clears it', async () => {
    const sid = await memberSid(U.minh, 'Minh');
    const before = Date.now();
    const res = await post('/api/me/delete', sid);
    expect(res.status).toBe(200);
    const { deleteAfter } = await json<{ deleteAfter: string }>(res);
    const ms = Date.parse(deleteAfter);
    expect(ms).toBeGreaterThanOrEqual(before + 30 * DAY - 1000);
    expect(ms).toBeLessThanOrEqual(Date.now() + 30 * DAY + 1000);

    const again = await json<{ deleteAfter: string }>(post('/api/me/delete', sid));
    expect(again.deleteAfter).toBe(deleteAfter);

    // The account keeps working while scheduled.
    const me = await json<MeResponse>(call('/api/me', { headers: { Cookie: `sid=${sid}` } }));
    expect(me.user?.deleteAfter).toBe(deleteAfter);

    const cancel = await post('/api/me/delete/cancel', sid);
    expect(cancel.status).toBe(204);
    const after = await json<MeResponse>(call('/api/me', { headers: { Cookie: `sid=${sid}` } }));
    expect(after.user?.deleteAfter).toBeNull();

    // Cancelling again is a no-op.
    expect((await post('/api/me/delete/cancel', sid)).status).toBe(204);
  });
});

describe('purgeDeletedUsers', () => {
  it('does nothing before the date', async () => {
    await seedMinhEverything();
    const { deleteAfter } = await scheduleMinh();
    await purgeDeletedUsers(env as unknown as Env, new Date(Date.parse(deleteAfter) - 1000));
    expect(await count('users', 'id = ?', U.minh)).toBe(1);
    expect(await count('trips', "id = 't-direct'")).toBe(1);
    expect(await count('personal_wallets', 'user_id = ?', U.minh)).toBe(1);
    expect(await count('participants', 'user_id = ?', U.minh)).toBe(5);
  });

  it('does nothing for an account that cancelled', async () => {
    await seedMinhEverything();
    const { sid, deleteAfter } = await scheduleMinh();
    await post('/api/me/delete/cancel', sid);
    await purgeDeletedUsers(env as unknown as Env, new Date(Date.parse(deleteAfter) + DAY));
    expect(await count('users', 'id = ?', U.minh)).toBe(1);
  });

  it('after the date removes personal data, detaches shared groups, hands over or schedules groups; twice is safe', async () => {
    await seedMinhEverything();
    const { deleteAfter } = await scheduleMinh();
    const now = new Date(Date.parse(deleteAfter) + 1000);

    await purgeDeletedUsers(env as unknown as Env, now);

    // Account, sessions, personal data, notifications, bank details, merge requests, devices.
    expect(await count('users', 'id = ?', U.minh)).toBe(0);
    expect(await count('sessions', 'user_id = ?', U.minh)).toBe(0);
    expect(await count('personal_wallets', 'user_id = ?', U.minh)).toBe(0);
    expect(await count('personal_transactions', 'user_id = ?', U.minh)).toBe(0);
    expect(await count('personal_capture_keys', 'user_id = ?', U.minh)).toBe(0);
    expect(await count('personal_capture_counters')).toBe(0);
    expect(await count('user_personal_settings', 'user_id = ?', U.minh)).toBe(0);
    expect(await count('user_notification_settings', 'user_id = ?', U.minh)).toBe(0);
    expect(await count('push_subscriptions', 'user_id = ?', U.minh)).toBe(0);
    expect(await count('bank_details', 'user_id = ?', U.minh)).toBe(0);
    expect(await count('account_merge_requests')).toBe(0);
    expect(await count('nicknames')).toBe(0);
    expect(await count('devices', "zalo_sub = 'z-minh'")).toBe(0);
    expect(await count('device_participants')).toBe(0);

    // Direct ledger and everything in it.
    expect(await count('trips', "id = 't-direct'")).toBe(0);
    expect(await count('participants', "trip_id = 't-direct'")).toBe(0);
    expect(await count('transactions', "trip_id = 't-direct'")).toBe(0);
    expect(await count('transaction_shares', "transaction_id = 'd-1'")).toBe(0);

    // Shared groups: Minh's rows stay with his name, unlinked; money history intact.
    expect(await count('participants', 'user_id = ? OR zalo_sub = ?', U.minh, 'z-minh')).toBe(0);
    const minhRow = await env.DB.prepare('SELECT name, user_id, status FROM participants WHERE id = ?')
      .bind(PID.M)
      .first<{ name: string; user_id: string | null; status: string }>();
    expect(minhRow).toEqual({ name: 'Minh', user_id: null, status: 'active' });
    expect(await count('participants', "id = 'p-an-minh' AND name = 'Minh' AND user_id IS NULL")).toBe(1);
    expect(await count('transactions', 'trip_id = ?', T.tripId)).toBe(4);
    expect(await count('transaction_shares', 'participant_id = ?', PID.M)).toBe(4);

    // t-1 goes to An (earliest-joined active signed-in member), who becomes an admin.
    const t1 = await env.DB.prepare('SELECT organiser_user_id, delete_after FROM trips WHERE id = ?')
      .bind(T.tripId)
      .first<{ organiser_user_id: string; delete_after: string | null }>();
    expect(t1).toEqual({ organiser_user_id: U.an, delete_after: null });
    expect(await count('participants', 'id = ? AND is_admin = 1', PID.A)).toBe(1);

    // t-solo: nobody else active, so it is scheduled for deletion 30 days out.
    const solo = await env.DB.prepare("SELECT delete_after FROM trips WHERE id = 't-solo'").first<{ delete_after: string }>();
    expect(Date.parse(solo!.delete_after)).toBe(now.getTime() + 30 * DAY);

    // t-guests: guests remain but nobody signed in; it is neither handed over nor scheduled.
    const guests = await env.DB.prepare("SELECT organiser_user_id, delete_after FROM trips WHERE id = 't-guests'")
      .first<{ organiser_user_id: string; delete_after: string | null }>();
    expect(guests).toEqual({ organiser_user_id: U.minh, delete_after: null });

    // An is untouched.
    expect(await count('users', 'id = ?', U.an)).toBe(1);
    expect(await count('sessions', 'user_id = ?', U.an)).toBe(1);
    expect(await count('bank_details', 'user_id = ?', U.an)).toBe(1);
    expect(await count('trips', "id = 't-an' AND organiser_user_id = ?", U.an)).toBe(1);

    // A second run changes nothing and does not throw.
    const snapshot = async () =>
      Promise.all(['users', 'trips', 'participants', 'transactions', 'transaction_shares'].map((t) => count(t)));
    const first = await snapshot();
    await purgeDeletedUsers(env as unknown as Env, new Date(now.getTime() + DAY));
    expect(await snapshot()).toEqual(first);
  });

  it('only touches accounts that are due', async () => {
    await seedUser('u-other', 'Other');
    await sql("UPDATE users SET delete_after = '2099-01-01T00:00:00.000Z' WHERE id = 'u-other'");
    await seedUser('u-due', 'Due');
    await sql("UPDATE users SET delete_after = '2026-01-01T00:00:00.000Z' WHERE id = 'u-due'");
    await purgeDeletedUsers(env as unknown as Env, new Date('2026-06-01T00:00:00.000Z'));
    expect(await count('users', "id = 'u-due'")).toBe(0);
    expect(await count('users', "id = 'u-other'")).toBe(1);
  });
});
