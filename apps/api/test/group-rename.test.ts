import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { ActivityItem, TripView } from '@cc/core';
import { call, guestHeaders, json, linkMember, memberSid, PID, seedTrip, T, U } from './helpers';
import { archive, makeAdmin } from './fund-helpers';

async function sql(query: string, ...binds: unknown[]) {
  await env.DB.prepare(query).bind(...binds).run();
}

describe('PATCH /api/trips/:id name', () => {
  let minh: Record<string, string>;
  let an: Record<string, string>;

  const view = (headers: Record<string, string>) =>
    json<TripView>(call(`/api/trips/${T.tripId}`, { headers }));
  const patchTrip = (headers: Record<string, string>, body: unknown) =>
    call(`/api/trips/${T.tripId}`, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  beforeEach(async () => {
    await seedTrip();
    minh = { Cookie: `sid=${await memberSid(U.minh, 'Minh')}` };
    an = { Cookie: `sid=${await linkMember(PID.A, U.an, 'An')}` };
  });

  it('an admin renames the group and Activity records from and to', async () => {
    const originalName = (await view(minh)).trip.name;
    await makeAdmin(PID.A, true);

    const res = await patchTrip(an, { name: '  Đà Lạt 2026 ' });
    expect(res.status).toBe(204);

    const v = await view(minh);
    expect(v.trip.name).toBe('Đà Lạt 2026');
    expect(v.trip.version).toBe(1);

    const acts = await json<ActivityItem[]>(call(`/api/trips/${T.tripId}/activity`, { headers: minh }));
    expect(acts[0]).toMatchObject({
      action: 'group_renamed',
      details: { from: originalName, to: 'Đà Lạt 2026' },
    });
  });

  it('the same name is a no-op', async () => {
    const before = await view(minh);
    const res = await patchTrip(minh, { name: `  ${before.trip.name}  ` });
    expect(res.status).toBe(204);

    const after = await view(minh);
    expect(after.trip.version).toBe(before.trip.version);

    const acts = await json<ActivityItem[]>(call(`/api/trips/${T.tripId}/activity`, { headers: minh }));
    expect(acts[0]?.action).not.toBe('group_renamed');
  });

  it('stores a name typed with separate Vietnamese marks in composed form, and treats it as the same name', async () => {
    const decomposed = 'Đà Lạt 2026'.normalize('NFD');
    expect(decomposed).not.toBe('Đà Lạt 2026');
    expect((await patchTrip(minh, { name: decomposed })).status).toBe(204);
    const renamed = await view(minh);
    expect(renamed.trip.name).toBe('Đà Lạt 2026');

    expect((await patchTrip(minh, { name: decomposed })).status).toBe(204);
    expect((await view(minh)).trip.version).toBe(renamed.trip.version);
  });

  it('a plain member gets 403', async () => {
    const res = await patchTrip(an, { name: 'Đà Lạt 2026' });
    expect(res.status).toBe(403);
  });

  it('a guest gets 403', async () => {
    const guest = await guestHeaders(PID.B);
    const res = await patchTrip(guest, { name: 'Đà Lạt 2026' });
    expect(res.status).toBe(403);
  });

  it('archived groups refuse a rename', async () => {
    await archive();
    const res = await patchTrip(minh, { name: 'Đà Lạt 2026' });
    expect(res.status).toBe(409);
    expect((await json<{ error: { code: string } }>(res)).error.code).toBe('TRIP_ARCHIVED');
  });

  it('a direct ledger refuses a rename', async () => {
    await sql("UPDATE trips SET preset = 'direct' WHERE id = ?", T.tripId);
    const res = await patchTrip(minh, { name: 'Đà Lạt 2026' });
    expect(res.status).toBe(422);
  });

  it('invalid names are 422', async () => {
    for (const invalid of ['', '   ', 'a'.repeat(61), 'Đà\nLạt', 'Đà\tLạt', 3, null]) {
      const res = await patchTrip(minh, { name: invalid });
      expect(res.status).toBe(422);
      if (invalid === '   ') {
        expect((await json<{ error: { reason?: string } }>(res)).error.reason).toBe('groupNameLength');
      }
    }
  });

  it('60 characters after trimming is accepted', async () => {
    const name60 = 'a'.repeat(60);
    const res = await patchTrip(minh, { name: `  ${name60} ` });
    expect(res.status).toBe(204);
    expect((await view(minh)).trip.name).toBe(name60);
  });

  it('name with another field is 422', async () => {
    const withTheme = await patchTrip(minh, { name: 'X', theme: 'sky' });
    expect(withTheme.status).toBe(422);

    const withFewest = await patchTrip(minh, { name: 'X', fewestTransfers: true });
    expect(withFewest.status).toBe(422);
  });
});
