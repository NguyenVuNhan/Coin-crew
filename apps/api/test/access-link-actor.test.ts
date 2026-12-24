import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import type { LinkResponse } from '@cc/core-groups';
import { call, seedTrip, memberSid, newDevice, pickAs, T, U, PID } from './helpers';

beforeEach(seedTrip);

describe('GET /api/links/:token actor status (ON-7)', () => {
  it('returns member actor status for a signed-in member on group and view links', async () => {
    const sid = await memberSid(U.minh, 'Minh');

    const groupRes = await call(`/api/links/${T.groupToken}`, {
      headers: { Cookie: `sid=${sid}` },
    });
    expect(groupRes.status).toBe(200);
    const groupBody = (await groupRes.json()) as LinkResponse;
    expect(groupBody).toEqual({
      tripId: T.tripId,
      tripName: 'Đà Lạt · Oct 2026',
      access: 'group',
      theme: null,
      archived: false,
      me: {
        kind: 'member',
        participantId: PID.M,
        participantPending: false,
      },
    });

    const viewRes = await call(`/api/links/${T.viewToken}`, {
      headers: { Cookie: `sid=${sid}` },
    });
    expect(viewRes.status).toBe(200);
    const viewBody = (await viewRes.json()) as LinkResponse;
    expect(viewBody).toMatchObject({
      tripId: T.tripId,
      access: 'view',
      archived: false,
      me: {
        kind: 'member',
        participantId: PID.M,
        participantPending: false,
      },
    });
  });

  it('returns guest actor with participantId when device already picked a name', async () => {
    const { deviceId, cookie } = await newDevice();
    await pickAs(deviceId, PID.C);

    const res = await call(`/api/links/${T.groupToken}`, {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as LinkResponse;
    expect(body).toEqual({
      tripId: T.tripId,
      tripName: 'Đà Lạt · Oct 2026',
      access: 'group',
      theme: null,
      archived: false,
      me: {
        kind: 'guest',
        participantId: PID.C,
        participantPending: false,
      },
    });
  });

  it('returns fresh guest actor with participantId null when device has not picked', async () => {
    const { cookie } = await newDevice();

    const res = await call(`/api/links/${T.groupToken}`, {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as LinkResponse;
    expect(body).toEqual({
      tripId: T.tripId,
      tripName: 'Đà Lạt · Oct 2026',
      access: 'group',
      theme: null,
      archived: false,
      me: {
        kind: 'guest',
        participantId: null,
        participantPending: false,
      },
    });
  });

  it('returns guest (unpicked) for a signed-in non-member on group link and viewer for a stranger on view link', async () => {
    const strangerSid = await memberSid(U.an, 'An');

    const groupRes = await call(`/api/links/${T.groupToken}`, {
      headers: { Cookie: `sid=${strangerSid}` },
    });
    expect(groupRes.status).toBe(200);
    expect(await groupRes.json()).toMatchObject({
      tripId: T.tripId,
      access: 'group',
      archived: false,
      me: {
        kind: 'guest',
        participantId: null,
        participantPending: false,
      },
    });

    const viewRes = await call(`/api/links/${T.viewToken}`);
    expect(viewRes.status).toBe(200);
    expect(await viewRes.json()).toMatchObject({
      tripId: T.tripId,
      access: 'view',
      archived: false,
      me: {
        kind: 'viewer',
        participantId: null,
        participantPending: false,
      },
    });
  });

  it('reports archived: true and keeps the pick exactly as resolveActor does when the picked person left', async () => {
    const { deviceId, cookie } = await newDevice();
    await pickAs(deviceId, PID.C);

    await env.DB.prepare("UPDATE trips SET archived_at = '2026-10-20T00:00:00.000Z' WHERE id = ?")
      .bind(T.tripId)
      .run();
    await env.DB.prepare("UPDATE participants SET status = 'left' WHERE id = ?")
      .bind(PID.C)
      .run();

    const res = await call(`/api/links/${T.groupToken}`, {
      headers: { Cookie: cookie },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      tripId: T.tripId,
      archived: true,
      me: {
        kind: 'guest',
        participantId: PID.C,
        participantPending: false,
      },
    });
    const view = (await (await call(`/api/trips/${T.tripId}`, { headers: { Cookie: cookie, 'X-Link-Token': T.groupToken } })).json()) as {
      me: { participantId: string | null };
    };
    expect(view.me.participantId).toBe(PID.C);
  });
});
