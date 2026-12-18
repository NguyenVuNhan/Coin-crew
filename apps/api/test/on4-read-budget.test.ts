import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import type { MeResponse } from '@cc/core';
import { sha256Hex } from '@cc/api-util/ids';
import { app, call, json, linkMember, memberSid, seedTrip, seedUser, T, U, PID } from './helpers';

const CREATED = '2026-10-12T00:00:00.000Z';

async function sql(query: string, ...binds: unknown[]): Promise<void> {
  await env.DB.prepare(query).bind(...binds).run();
}

function countingEnv() {
  const counter = { queries: 0, sql: [] as string[] };
  const DB = new Proxy(env.DB, {
    get(target, prop) {
      if (prop === 'prepare') {
        return (q: string) => {
          counter.queries += 1;
          counter.sql.push(q);
          return target.prepare(q);
        };
      }
      const value = Reflect.get(target, prop) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  });
  return { env: { ...env, DB }, counter };
}

function writeSql(queries: string[]): string[] {
  return queries.filter((q) => /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(q));
}

describe('ON-4 (a): getSessionUser single-query join', () => {
  it('rejects an expired session and accepts a valid session in one query', async () => {
    await seedUser('u-sess', 'Session User');
    const expiredSid = 'sid-expired-on4';
    const validSid = 'sid-valid-on4';
    const past = new Date(Date.now() - 60_000).toISOString();
    const future = new Date(Date.now() + 86_400_000).toISOString();

    await sql(
      'INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)',
      await sha256Hex(expiredSid),
      'u-sess',
      past,
    );
    await sql(
      'INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)',
      await sha256Hex(validSid),
      'u-sess',
      future,
    );

    // Expired session is rejected on a requireUser route and treated as signed-out on /api/me.
    const expiredTrips = await call('/api/trips', { headers: { Cookie: `sid=${expiredSid}` } });
    expect(expiredTrips.status).toBe(401);

    const { env: envExpired, counter: expiredCounter } = countingEnv();
    const expiredMe = await Promise.resolve(
      app.request('/api/me', { headers: { Cookie: `sid=${expiredSid}` } }, envExpired),
    );
    expect(expiredMe.status).toBe(200);
    expect((await json<MeResponse>(expiredMe)).user).toBeNull();
    expect(expiredCounter.queries).toBe(1);

    // Valid session resolves user in 1 query (sessions JOIN users), plus 2 queries in buildMeResponse.
    const { env: envValid, counter: validCounter } = countingEnv();
    const validMe = await Promise.resolve(
      app.request('/api/me', { headers: { Cookie: `sid=${validSid}` } }, envValid),
    );
    expect(validMe.status).toBe(200);
    const body = await json<MeResponse>(validMe);
    expect(body.user?.id).toBe('u-sess');
    expect(body.user?.name).toBe('Session User');
    expect(validCounter.queries).toBe(3);
  });
});

describe('ON-4 (b): buildMeResponse single account_merge_requests query', () => {
  it('returns unchanged incoming, outgoing, joining, and claim lists including hasPersonalData', async () => {
    const now = Date.now();
    const t1 = new Date(now - 30_000).toISOString();
    const t2 = new Date(now - 20_000).toISOString();
    const t3 = new Date(now - 10_000).toISOString();
    const in7Days = new Date(now + 7 * 86_400_000).toISOString();
    const past = new Date(now - 86_400_000).toISOString();

    // Target user u-hub has both google and zalo, plus a personal wallet (so hasPersonalData = true).
    const sidHub = await memberSid('u-hub', 'Hub');
    await sql(
      "UPDATE users SET email = 'hub@x.com', zalo_sub = 'z-hub', zalo_name = 'Hub Zalo' WHERE id = 'u-hub'",
    );
    await sql(
      'INSERT INTO personal_wallets (id, user_id, name, currency, start_amount, start_date, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      'pw-hub',
      'u-hub',
      'Cash',
      'VND',
      50_000,
      '2026-10-12',
      1,
      CREATED,
      CREATED,
    );

    // Other users:
    // u-surv: survivor initiating incoming merge into u-hub
    await seedUser('u-surv', 'Survivor');
    await sql("UPDATE users SET email = 'surv@x.com', avatar_url = 'https://img/surv.png' WHERE id = 'u-surv'");

    // u-out: merged target for outgoing merge from u-hub
    await seedUser('u-out', 'OutTarget');
    await sql("UPDATE users SET google_sub = NULL, zalo_sub = 'z-out', email = NULL WHERE id = 'u-out'");

    // u-join: Zalo user joining into u-hub (initiated_by = 'merged')
    await seedUser('u-join', 'JoinRaw');
    await sql(
      "UPDATE users SET google_sub = NULL, zalo_sub = 'z-join', zalo_name = 'Join Zalo', email = NULL, avatar_url = 'https://img/join.png' WHERE id = 'u-join'",
    );

    // u-claim-surv: survivor for u-hub's pending claim (initiated_by = 'merged')
    await seedUser('u-claim-surv', 'ClaimOwner');

    // Trips & participants for group counts, collapsing, and claim participant name
    await sql(
      "INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at) VALUES ('tr-shared', 'Shared Trip', 'VND', 1, 'u-hub', 'gt-s', 'vt-s', 0, ?)",
      CREATED,
    );
    await sql(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES ('p-hub-s', 'tr-shared', 'Hub In Shared', 'hub in shared', 'u-hub', 'active', 0, ?)",
      CREATED,
    );
    await sql(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES ('p-join-s', 'tr-shared', 'Join In Shared', 'join in shared', 'u-join', 'active', 1, ?)",
      CREATED,
    );
    await sql(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES ('p-guest-s', 'tr-shared', 'Guest Payee', 'guest payee', NULL, 'active', 2, ?)",
      CREATED,
    );

    await sql(
      "INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at) VALUES ('tr-surv', 'Surv Trip', 'VND', 1, 'u-surv', 'gt-sv', 'vt-sv', 0, ?)",
      CREATED,
    );
    await sql(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES ('p-surv-1', 'tr-surv', 'Survivor', 'survivor', 'u-surv', 'active', 0, ?)",
      CREATED,
    );

    await sql(
      "INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at) VALUES ('tr-claim', 'Claim Trip', 'VND', 1, 'u-claim-surv', 'gt-cl', 'vt-cl', 0, ?)",
      CREATED,
    );
    await sql(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES ('p-claim-target', 'tr-claim', 'Claimed Slot', 'claimed slot', 'u-claim-surv', 'active', 0, ?)",
      CREATED,
    );

    // 1. Incoming (survivor -> hub, initiated_by='survivor', pending)
    await sql(
      "INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, initiated_by, created_at, expires_at) VALUES ('mr-in', 'u-surv', 'u-hub', 'zalo', 'z-hub', 'pending', 'survivor', ?, ?)",
      t2,
      in7Days,
    );
    // Expired incoming (must be excluded)
    await sql(
      "INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, initiated_by, created_at, expires_at) VALUES ('mr-in-exp', 'u-surv', 'u-hub', 'zalo', 'z-hub', 'pending', 'survivor', ?, ?)",
      t3,
      past,
    );

    // 2. Outgoing (hub -> out, initiated_by='survivor'): newer pending beats older declined for same provider; dismissed excluded
    await sql(
      "INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, initiated_by, other_name, identity_label, created_at, expires_at) VALUES ('mr-out-old', 'u-hub', 'u-out', 'zalo', 'z-out', 'declined', 'survivor', 'Old Name', 'Zalo Old', ?, ?)",
      t1,
      in7Days,
    );
    await sql(
      "INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, initiated_by, other_name, identity_label, created_at, expires_at) VALUES ('mr-out-new', 'u-hub', 'u-out', 'zalo', 'z-out', 'pending', 'survivor', NULL, 'Zalo Out', ?, ?)",
      t3,
      in7Days,
    );
    await sql(
      "INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, initiated_by, dismissed_at, created_at, expires_at) VALUES ('mr-out-dismissed', 'u-hub', 'u-out', 'google', 'g-out', 'accepted', 'survivor', ?, ?, ?)",
      t3,
      t3,
      in7Days,
    );

    // 3. Joining (join -> hub, initiated_by='merged', pending) + an autoConfirm says_paid claim payment
    await sql(
      "INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, initiated_by, created_at, expires_at) VALUES ('mr-join', 'u-hub', 'u-join', 'zalo', 'z-join', 'pending', 'merged', ?, ?)",
      t2,
      in7Days,
    );
    await sql(
      "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, to_id, status, claim_request_id, created_by_participant_id, created_at, updated_at) VALUES ('tx-ac', 'tx-ac', NULL, 1, 'tr-shared', 'payment', '', 120000, 'VND', '2026-10-12', 'p-join-s', 'p-guest-s', 'says_paid', 'mr-join', 'p-join-s', ?, ?)",
      t2,
      t2,
    );

    // 4. Claim (hub -> claim-surv, initiated_by='merged', pending): two rows, newest wins
    await sql(
      "INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, initiated_by, claim_trip_id, claim_participant_id, created_at, expires_at) VALUES ('mr-claim-old', 'u-claim-surv', 'u-hub', 'zalo', 'z-hub', 'pending', 'merged', 'tr-claim', 'p-claim-target', ?, ?)",
      t1,
      in7Days,
    );
    await sql(
      "INSERT INTO account_merge_requests (id, survivor_user_id, merged_user_id, provider, provider_sub, status, initiated_by, claim_trip_id, claim_participant_id, created_at, expires_at) VALUES ('mr-claim-new', 'u-claim-surv', 'u-hub', 'zalo', 'z-hub', 'pending', 'merged', 'tr-claim', 'p-claim-target', ?, ?)",
      t3,
      in7Days,
    );

    const { env: counted, counter } = countingEnv();
    const res = await Promise.resolve(
      app.request('/api/me', { headers: { Cookie: `sid=${sidHub}` } }, counted),
    );
    expect(res.status).toBe(200);
    const body = await json<MeResponse>(res);

    // Only 1 query should hit account_merge_requests (down from 4).
    const mergeQueries = counter.sql.filter((q) => q.includes('account_merge_requests'));
    expect(mergeQueries).toHaveLength(1);

    expect(body.mergeRequests).toEqual({
      incoming: [
        {
          id: 'mr-in',
          provider: 'zalo',
          expiresAt: in7Days,
          survivor: {
            name: 'Survivor',
            avatarUrl: 'https://img/surv.png',
            email: 'surv@x.com',
            providers: ['google'],
          },
          groups: {
            survivor: 1,
            merged: 1,
          },
          released: [{ provider: 'google', email: 'hub@x.com' }],
          hasPersonalData: true,
        },
      ],
      outgoing: [
        {
          id: 'mr-out-new',
          provider: 'zalo',
          status: 'pending',
          expiresAt: in7Days,
          otherName: 'OutTarget',
          identityLabel: 'Zalo Out',
        },
      ],
      joining: [
        {
          id: 'mr-join',
          expiresAt: in7Days,
          zalo: {
            name: 'Join Zalo',
            avatarUrl: 'https://img/join.png',
          },
          groups: [{ tripId: 'tr-shared', name: 'Shared Trip' }],
          collapsing: [
            {
              tripId: 'tr-shared',
              name: 'Shared Trip',
              zaloPersonName: 'Join In Shared',
              yourPersonName: 'Hub In Shared',
            },
          ],
          autoConfirm: [
            {
              paymentId: 'tx-ac',
              tripName: 'Shared Trip',
              toName: 'Guest Payee',
              amount: 120000,
            },
          ],
        },
      ],
      claim: {
        id: 'mr-claim-new',
        tripId: 'tr-claim',
        participantId: 'p-claim-target',
        name: 'Claimed Slot',
        expiresAt: in7Days,
      },
    });
  });
});

describe('ON-4 (c): GET /api/trips/:id/version cheap read-only access check', () => {
  it('returns 200 for owner, member, link-token guest/viewer without writes, and 403/404/410 matching full GET', async () => {
    await seedTrip();
    await sql('UPDATE trips SET version = 7 WHERE id = ?', T.tripId);

    const sidOwner = await memberSid(U.minh, 'Minh');
    const sidMember = await linkMember(PID.A, U.an, 'An');
    const sidStranger = await memberSid('u-stranger', 'Stranger');

    // 1. Owner -> 200 { version: 7 }, 2 D1 statements, 0 writes
    {
      const { env: counted, counter } = countingEnv();
      const res = await Promise.resolve(
        app.request(`/api/trips/${T.tripId}/version`, { headers: { Cookie: `sid=${sidOwner}` } }, counted),
      );
      expect(res.status).toBe(200);
      expect(await json<{ version: number }>(res)).toEqual({ version: 7 });
      expect(counter.queries).toBe(2);
      expect(writeSql(counter.sql)).toEqual([]);
    }

    // 2. Non-owner member -> 200 { version: 7 }, 2 D1 statements, 0 writes
    {
      const { env: counted, counter } = countingEnv();
      const res = await Promise.resolve(
        app.request(`/api/trips/${T.tripId}/version`, { headers: { Cookie: `sid=${sidMember}` } }, counted),
      );
      expect(res.status).toBe(200);
      expect(await json<{ version: number }>(res)).toEqual({ version: 7 });
      expect(counter.queries).toBe(2);
      expect(writeSql(counter.sql)).toEqual([]);
    }

    // 3. Link-token guest with a Zalo-bound device & matching slot -> 200 { version: 7 }, 1 handler statement, 0 writes (no claimZaloSlot)
    {
      await sql("UPDATE participants SET zalo_sub = 'z-binh' WHERE id = ?", PID.B);
      const devId = 'dev-zalo-version-test';
      const devHash = await sha256Hex(devId);
      const nowStr = new Date().toISOString();
      await sql(
        'INSERT INTO devices (id_hash, zalo_sub, created_at, last_seen_at) VALUES (?, ?, ?, ?)',
        devHash,
        'z-binh',
        nowStr,
        nowStr,
      );

      const { env: counted, counter } = countingEnv();
      const res = await Promise.resolve(
        app.request(
          `/api/trips/${T.tripId}/version`,
          { headers: { Cookie: `did=${devId}`, 'X-Link-Token': T.groupToken } },
          counted,
        ),
      );
      expect(res.status).toBe(200);
      expect(await json<{ version: number }>(res)).toEqual({ version: 7 });
      // 1 deviceMiddleware read + 1 trips lookup = 2 total, 0 writes
      const handlerQueries = counter.sql.filter((q) => !q.includes('"devices"'));
      expect(handlerQueries).toHaveLength(1);
      expect(writeSql(counter.sql)).toEqual([]);

      const dp = await env.DB.prepare(
        'SELECT participant_id FROM device_participants WHERE device_hash = ? AND trip_id = ?',
      )
        .bind(devHash, T.tripId)
        .first();
      expect(dp).toBeNull();
    }

    // 4. Link-token viewer -> 200 { version: 7 }, 1 statement, 0 writes
    {
      const { env: counted, counter } = countingEnv();
      const res = await Promise.resolve(
        app.request(
          `/api/trips/${T.tripId}/version`,
          { headers: { 'X-Link-Token': T.viewToken } },
          counted,
        ),
      );
      expect(res.status).toBe(200);
      expect(await json<{ version: number }>(res)).toEqual({ version: 7 });
      expect(counter.queries).toBe(1);
      expect(writeSql(counter.sql)).toEqual([]);
    }

    // 5. Signed-in stranger (no token) -> 403 (matches full GET), 0 writes
    {
      const { env: counted, counter } = countingEnv();
      const res = await Promise.resolve(
        app.request(`/api/trips/${T.tripId}/version`, { headers: { Cookie: `sid=${sidStranger}` } }, counted),
      );
      const fullRes = await call(`/api/trips/${T.tripId}`, { headers: { Cookie: `sid=${sidStranger}` } });
      expect(res.status).toBe(403);
      expect(fullRes.status).toBe(403);
      expect(writeSql(counter.sql)).toEqual([]);
    }

    // 6. Signed-out stranger (no token) -> 403 (matches full GET), 0 writes
    {
      const { env: counted, counter } = countingEnv();
      const res = await Promise.resolve(app.request(`/api/trips/${T.tripId}/version`, {}, counted));
      const fullRes = await call(`/api/trips/${T.tripId}`);
      expect(res.status).toBe(403);
      expect(fullRes.status).toBe(403);
      expect(counter.queries).toBe(1);
      expect(writeSql(counter.sql)).toEqual([]);
    }

    // 7. Missing trip (signed-out, signed-in, and with link token) -> 404 (matches full GET), 0 writes
    for (const headers of [
      {},
      { Cookie: `sid=${sidOwner}` },
      { 'X-Link-Token': T.groupToken },
    ] as Record<string, string>[]) {
      const { env: counted, counter } = countingEnv();
      const res = await Promise.resolve(app.request('/api/trips/no-such-trip/version', { headers }, counted));
      const fullRes = await call('/api/trips/no-such-trip', { headers });
      expect(res.status).toBe(404);
      expect(fullRes.status).toBe(404);
      expect(writeSql(counter.sql)).toEqual([]);
    }

    // 8. Dead link token: stranger gets 410, member still gets 200 (matching full GET)
    {
      const strangerDead = await call(`/api/trips/${T.tripId}/version`, {
        headers: { 'X-Link-Token': 'dead-token' },
      });
      const strangerFull = await call(`/api/trips/${T.tripId}`, {
        headers: { 'X-Link-Token': 'dead-token' },
      });
      expect(strangerDead.status).toBe(410);
      expect(strangerFull.status).toBe(410);

      const memberDead = await call(`/api/trips/${T.tripId}/version`, {
        headers: { Cookie: `sid=${sidMember}`, 'X-Link-Token': 'dead-token' },
      });
      const memberFull = await call(`/api/trips/${T.tripId}`, {
        headers: { Cookie: `sid=${sidMember}`, 'X-Link-Token': 'dead-token' },
      });
      expect(memberDead.status).toBe(200);
      expect(memberFull.status).toBe(200);
      expect(await json<{ version: number }>(memberDead)).toEqual({ version: 7 });
    }

    // 9. Direct (personal ledger) trip: owner gets 200, stranger with groupToken gets 403
    {
      await sql(
        "INSERT INTO trips (id, name, preset, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at) VALUES ('t-direct', 'Direct', 'direct', 'VND', 1, ?, 'gt-dir', 'vt-dir', 3, ?)",
        U.minh,
        CREATED,
      );
      await sql(
        "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES ('p-dir-m', 't-direct', 'Minh', 'minh', ?, 'active', 0, ?)",
        U.minh,
        CREATED,
      );

      const ownerRes = await call('/api/trips/t-direct/version', { headers: { Cookie: `sid=${sidOwner}` } });
      expect(ownerRes.status).toBe(200);
      expect(await json<{ version: number }>(ownerRes)).toEqual({ version: 3 });

      const strangerRes = await call('/api/trips/t-direct/version', {
        headers: { Cookie: `sid=${sidStranger}`, 'X-Link-Token': 'gt-dir' },
      });
      const strangerFull = await call('/api/trips/t-direct', {
        headers: { Cookie: `sid=${sidStranger}`, 'X-Link-Token': 'gt-dir' },
      });
      expect(strangerRes.status).toBe(403);
      expect(strangerFull.status).toBe(403);
    }
  });
});
