import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import type { JoinResponse } from '@cc/api-domain';
import { call, json, seedTrip, seedExpenses, memberSid, guestHeaders, linkMember, T, U, PID } from './helpers';

const base = `/api/trips/${T.tripId}`;
const post = (path: string, headers: Record<string, string>, body?: unknown) =>
  call(`${base}${path}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const signedInGuest = async (userId: string, name: string) => {
  const g = await guestHeaders();
  return { ...g, Cookie: `${g.Cookie}; sid=${await memberSid(userId, name)}` };
};

beforeEach(seedTrip);

describe('concurrent identity unlink (ON-6)', () => {
  it('two concurrent unlinks leave one identity (one 200, one 409 LAST_IDENTITY)', async () => {
    const sid = await memberSid('u-both', 'Both');
    await env.DB.prepare("UPDATE users SET zalo_sub = 'z-both', zalo_name = 'Both Zalo' WHERE id = 'u-both'").run();
    const headers = { Cookie: `sid=${sid}` };

    const results = await Promise.all([
      call('/api/me/identities/google', { method: 'DELETE', headers }),
      call('/api/me/identities/zalo', { method: 'DELETE', headers }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = results.find((r) => r.status === 409)!;
    expect(await json(loser)).toEqual({
      error: { code: 'LAST_IDENTITY', message: 'You need at least one sign-in method' },
    });

    const row = await env.DB.prepare('SELECT google_sub, zalo_sub FROM users WHERE id = ?')
      .bind('u-both')
      .first<{ google_sub: string | null; zalo_sub: string | null }>();
    expect(row).toBeTruthy();
    const remaining = [row!.google_sub, row!.zalo_sub].filter((v) => v !== null);
    expect(remaining).toHaveLength(1);
  });
});

describe('concurrent group join (ON-6)', () => {
  it('two concurrent joins create one active participant and the second gets 409 ALREADY_HANDLED', async () => {
    const h1 = await signedInGuest('u-race-join', 'Dũng');
    const h2 = await signedInGuest('u-race-join', 'Dũng');

    const results = await Promise.all([
      post('/join', h1, {}),
      post('/join', h2, {}),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = results.find((r) => r.status === 201)!;
    const loser = results.find((r) => r.status === 409)!;

    const winBody = await json<JoinResponse>(winner);
    expect(winBody.rejoined).toBe(false);
    expect(await json(loser)).toEqual({
      error: { code: 'ALREADY_HANDLED', message: 'You are already in this group.' },
    });

    const rows = await env.DB.prepare(
      "SELECT id, status FROM participants WHERE trip_id = ? AND user_id = 'u-race-join'",
    )
      .bind(T.tripId)
      .all<{ id: string; status: string }>();
    expect(rows.results).toEqual([{ id: winBody.participantId, status: 'active' }]);
  });

  it('two concurrent rejoins activate the participant once and the second gets 409 ALREADY_HANDLED', async () => {
    await seedExpenses();
    const anSid = await linkMember(PID.A, U.an, 'An');
    expect((await post('/leave', { Cookie: `sid=${anSid}` })).status).toBe(204);

    const g1 = await guestHeaders();
    const g2 = await guestHeaders();
    const h1 = { ...g1, Cookie: `${g1.Cookie}; sid=${anSid}` };
    const h2 = { ...g2, Cookie: `${g2.Cookie}; sid=${anSid}` };

    const results = await Promise.all([
      post('/join', h1, {}),
      post('/join', h2, {}),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const winner = results.find((r) => r.status === 201)!;
    const loser = results.find((r) => r.status === 409)!;

    expect(await json<JoinResponse>(winner)).toEqual({ participantId: PID.A, rejoined: true });
    expect(await json(loser)).toEqual({
      error: { code: 'ALREADY_HANDLED', message: 'You are already in this group.' },
    });

    const rows = await env.DB.prepare(
      "SELECT id, status FROM participants WHERE trip_id = ? AND user_id = ? AND status = 'active'",
    )
      .bind(T.tripId, U.an)
      .all<{ id: string; status: string }>();
    expect(rows.results).toEqual([{ id: PID.A, status: 'active' }]);
  });
});
