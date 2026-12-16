import { describe, it, expect, beforeEach } from 'vitest';
import { env } from 'cloudflare:test';
import type { TripView } from '@cc/core';
import { requestToday, vietnamToday } from '@cc/api-util/today';
import { call, json, seedTrip, seedExpenses, guestHeaders, T, PID } from './helpers';

describe('vietnamToday', () => {
  it('is already tomorrow between 00:00 and 07:00 in Vietnam', () => {
    expect(vietnamToday(new Date('2026-12-15T17:30:00Z'))).toBe('2026-12-16');
    expect(vietnamToday(new Date('2026-12-15T16:59:59Z'))).toBe('2026-12-15');
  });
});

describe('requestToday', () => {
  const now = new Date('2026-12-15T18:00:00Z'); // 01:00 on the 16th in Vietnam

  it("takes the phone's day when it is within a day of UTC's", () => {
    expect(requestToday('2026-12-16', now)).toBe('2026-12-16');
    expect(requestToday('2026-12-15', now)).toBe('2026-12-15');
    expect(requestToday('2026-12-14', now)).toBe('2026-12-14');
  });

  it("falls back to Vietnam's day when the header is missing, malformed, unreal or far off", () => {
    for (const h of [undefined, null, '', 'yesterday', '2026-12-16T01:00', '2026-02-30', '2026-12-18', '2025-12-16']) {
      expect(requestToday(h, now)).toBe('2026-12-16');
    }
  });
});

describe('a recorded payment is dated by the payer\'s day', () => {
  beforeEach(async () => { await seedTrip(); await seedExpenses(); });

  const record = async (extra: Record<string, string>) => {
    const headers = { ...(await guestHeaders(PID.C)), 'Content-Type': 'application/json', ...extra };
    const res = await call(`/api/trips/${T.tripId}/payments`, { method: 'POST', headers, body: JSON.stringify({ fromId: PID.C, toId: PID.M, amount: 1000 }) });
    expect(res.status).toBe(201);
    const { paymentId } = await json<{ paymentId: string }>(res);
    const view = await json<TripView>(call(`/api/trips/${T.tripId}`, { headers: await guestHeaders(PID.C) }));
    return view.payments.find((p) => p.id === paymentId)!;
  };

  it('uses the X-Client-Date day', async () => {
    const utcDay = new Date().toISOString().slice(0, 10);
    const d = new Date(`${utcDay}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    const tomorrowUtc = d.toISOString().slice(0, 10);
    expect((await record({ 'X-Client-Date': tomorrowUtc })).spentOn).toBe(tomorrowUtc);
  });

  it("uses Vietnam's day without the header", async () => {
    expect((await record({})).spentOn).toBe(vietnamToday());
  });
});

describe('migration 0050: old payments move to the Vietnam day', () => {
  beforeEach(async () => { await seedTrip(); });

  const insert = (id: string, rootId: string, type: string, spentOn: string, createdAt: string) =>
    env.DB.prepare(
      `INSERT INTO transactions (id, root_id, trip_id, type, description, amount, spent_on, payer_id, to_id, status, created_by_participant_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, '', 1000, ?, ?, ?, 'confirmed', ?, ?, ?)`,
    ).bind(id, rootId, T.tripId, type, spentOn, PID.C, PID.M, PID.C, createdAt, createdAt).run();
  const dayOf = async (id: string) =>
    (await env.DB.prepare('SELECT spent_on FROM transactions WHERE id = ?').bind(id).first<{ spent_on: string }>())!.spent_on;

  it('re-dates early-morning payments (every version, by its root) and leaves the rest', async () => {
    await insert('p-early', 'p-early', 'payment', '2026-12-15', '2026-12-15T18:30:00.000Z');
    await insert('p-early-v2', 'p-early', 'payment', '2026-12-15', '2026-12-16T03:00:00.000Z');
    await insert('p-noon', 'p-noon', 'payment', '2026-12-15', '2026-12-15T05:00:00.000Z');
    await insert('p-fixed', 'p-fixed', 'payment', '2026-12-16', '2026-12-15T18:30:00.000Z');
    await insert('e-early', 'e-early', 'expense', '2026-12-15', '2026-12-15T18:30:00.000Z');

    const migration = env.TEST_MIGRATIONS!.find((m) => m.name.startsWith('0050_'))!;
    for (const q of migration.queries) await env.DB.prepare(q).run();

    expect(await dayOf('p-early')).toBe('2026-12-16');
    expect(await dayOf('p-early-v2')).toBe('2026-12-16');
    expect(await dayOf('p-noon')).toBe('2026-12-15');
    expect(await dayOf('p-fixed')).toBe('2026-12-16');
    expect(await dayOf('e-early')).toBe('2026-12-15');
  });
});
