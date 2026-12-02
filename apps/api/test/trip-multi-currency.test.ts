import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { ActivityItem, ExpenseFxMeta, TripView } from '@cc/core';
import { call, guestHeaders, json, linkMember, memberSid, PID, seedTrip, T, U } from './helpers';
import { archive, bumpVersion, makeAdmin, makeSport } from './fund-helpers';

const view = (headers: Record<string, string>, tripId: string = T.tripId) =>
  json<TripView>(call(`/api/trips/${tripId}`, { headers }));

const postTrip = (headers: Record<string, string>, body: unknown) =>
  call('/api/trips', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const patchTrip = (headers: Record<string, string>, body: unknown, tripId: string = T.tripId) =>
  call(`/api/trips/${tripId}`, {
    method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

async function sql(query: string, ...binds: unknown[]): Promise<void> {
  await env.DB.prepare(query).bind(...binds).run();
}

async function seedExpenseRow(opts: {
  id: string;
  rootId?: string;
  parentId?: string | null;
  isLatest?: 0 | 1;
  status?: 'approved' | 'pending' | 'rejected' | 'disabled' | 'superseded';
  createdById?: string;
  createdAt: string;
  amount?: number;
  fx?: ExpenseFxMeta;
}): Promise<void> {
  const amount = opts.amount ?? 500000;
  const metaJson = opts.fx ? JSON.stringify({ fx: opts.fx }) : null;
  await sql(
    "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, meta_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'expense', 'Test expense', ?, 'VND', '2026-10-12', ?, 'equal', ?, ?, ?, ?, ?)",
    opts.id,
    opts.rootId ?? opts.id,
    opts.parentId ?? null,
    opts.isLatest ?? 1,
    T.tripId,
    amount,
    PID.M,
    opts.status ?? 'approved',
    opts.createdById ?? PID.M,
    metaJson,
    opts.createdAt,
    opts.createdAt,
  );
  await sql(
    'INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES (?, ?, 1, ?)',
    opts.id,
    PID.M,
    amount,
  );
}

describe('POST /api/trips multiCurrency', () => {
  it('persists multiCurrency: true on a trip and initializes fxContext; defaults to false without fxContext', async () => {
    const headers = { Cookie: `sid=${await memberSid(U.minh, 'Minh')}` };

    const enabledRes = await postTrip(headers, {
      name: 'Tokyo 2026',
      myName: 'Minh',
      people: ['An'],
      multiCurrency: true,
    });
    expect(enabledRes.status).toBe(201);
    const { tripId: enabledTripId } = await json<{ tripId: string }>(enabledRes);
    const enabledView = await view(headers, enabledTripId);
    expect(enabledView.trip.multiCurrency).toBe(true);
    expect(enabledView.fxContext).toEqual({ lastCurrency: 'VND', rates: {} });

    const defaultRes = await postTrip(headers, {
      name: 'Đà Lạt 2026',
      myName: 'Minh',
      people: ['An'],
    });
    expect(defaultRes.status).toBe(201);
    const { tripId: defaultTripId } = await json<{ tripId: string }>(defaultRes);
    const defaultView = await view(headers, defaultTripId);
    expect(defaultView.trip.multiCurrency).toBe(false);
    expect(defaultView.fxContext).toBeUndefined();
  });

  it('rejects multiCurrency: true on a sport group and rejects non-boolean multiCurrency with 422', async () => {
    const headers = { Cookie: `sid=${await memberSid(U.minh, 'Minh')}` };

    const sportEnabledRes = await postTrip(headers, {
      name: 'Cầu lông tối thứ 5',
      preset: 'sport',
      myName: 'Minh',
      people: ['An'],
      multiCurrency: true,
    });
    expect(sportEnabledRes.status).toBe(422);

    for (const invalid of ['true', 1, 0, null, {}]) {
      const badRes = await postTrip(headers, {
        name: 'Invalid Flag',
        myName: 'Minh',
        people: ['An'],
        multiCurrency: invalid,
      });
      expect(badRes.status).toBe(422);
    }

    const sportDefaultRes = await postTrip(headers, {
      name: 'Cầu lông T7',
      preset: 'sport',
      myName: 'Minh',
      people: ['An'],
      multiCurrency: false,
    });
    expect(sportDefaultRes.status).toBe(201);
    const { tripId } = await json<{ tripId: string }>(sportDefaultRes);
    const sportView = await view(headers, tripId);
    expect(sportView.trip.multiCurrency).toBe(false);
    expect(sportView.fxContext).toBeUndefined();
  });
});

describe('PATCH /api/trips/:id multiCurrency', () => {
  let minh: Record<string, string>;
  let an: Record<string, string>;

  beforeEach(async () => {
    await seedTrip();
    minh = { Cookie: `sid=${await memberSid(U.minh, 'Minh')}` };
    an = { Cookie: `sid=${await linkMember(PID.A, U.an, 'An')}` };
  });

  it('allows an admin to toggle multiCurrency on and off, updates TripView, and logs multi_currency_changed', async () => {
    const enableRes = await patchTrip(minh, { multiCurrency: true });
    expect(enableRes.status).toBe(204);
    const enabledView = await view(minh);
    expect(enabledView.trip.multiCurrency).toBe(true);
    expect(enabledView.fxContext).toEqual({ lastCurrency: 'VND', rates: {} });

    await makeAdmin(PID.A, true);
    const disableRes = await patchTrip(an, { multiCurrency: false });
    expect(disableRes.status).toBe(204);
    const disabledView = await view(an);
    expect(disabledView.trip.multiCurrency).toBe(false);
    expect(disabledView.fxContext).toBeUndefined();

    const acts = await json<ActivityItem[]>(call(`/api/trips/${T.tripId}/activity`, { headers: minh }));
    expect(acts[0]).toMatchObject({
      action: 'multi_currency_changed',
      actorName: 'An',
      details: { multiCurrency: false },
    });
    expect(acts[1]).toMatchObject({
      action: 'multi_currency_changed',
      actorName: 'Minh',
      details: { multiCurrency: true },
    });
  });

  it('forbids non-admin members, guests, sport groups, and personal ledgers (403); rejects theme + multiCurrency and non-boolean (422)', async () => {
    expect((await patchTrip(an, { multiCurrency: true })).status).toBe(403);
    expect((await patchTrip(await guestHeaders(PID.B), { multiCurrency: true })).status).toBe(403);

    expect((await patchTrip(minh, { theme: 'sky', multiCurrency: true })).status).toBe(422);
    for (const invalid of ['true', 1, 0, null]) {
      expect((await patchTrip(minh, { multiCurrency: invalid })).status).toBe(422);
    }

    const ledgerRes = await call('/api/me/ledger', { headers: minh });
    const ledger = await json<{ tripId: string }>(ledgerRes);
    expect((await patchTrip(minh, { multiCurrency: true }, ledger.tripId)).status).toBe(403);

    await makeSport();
    expect((await patchTrip(minh, { multiCurrency: true })).status).toBe(403);
    expect((await patchTrip(minh, { multiCurrency: false })).status).toBe(403);
  });

  it('rejects multiCurrency changes on archived groups with 409', async () => {
    await archive();
    const res = await patchTrip(minh, { multiCurrency: true });
    expect(res.status).toBe(409);
  });
});

describe('snapshot fxContext & Review Focus #2 stale cache rebuild', () => {
  let minh: Record<string, string>;

  beforeEach(async () => {
    await seedTrip();
    minh = { Cookie: `sid=${await memberSid(U.minh, 'Minh')}` };
  });

  it('Review Focus #2: rebuilds legacy trip_views missing multiCurrency or fxContext at current version', async () => {
    // 1. Default travel group (multi_currency = 0) with legacy trip_views missing trip.multiCurrency
    await view(minh);
    const defaultCached = await env.DB.prepare('SELECT json FROM trip_views WHERE trip_id = ?')
      .bind(T.tripId)
      .first<{ json: string }>();
    const legacyDefault = JSON.parse(defaultCached!.json) as Record<string, unknown> & { trip: Record<string, unknown> };
    delete legacyDefault.trip.multiCurrency;
    await sql(
      'UPDATE trip_views SET json = ?, updated_at = ? WHERE trip_id = ?',
      JSON.stringify(legacyDefault),
      '2025-01-01T00:00:00.000Z',
      T.tripId,
    );
    const rebuiltDefault = await view(minh);
    expect(rebuiltDefault.trip.multiCurrency).toBe(false);
    expect(rebuiltDefault.fxContext).toBeUndefined();

    // 2. Multi-currency travel group with legacy trip_views missing multiCurrency and fxContext
    await sql('UPDATE trips SET multi_currency = 1 WHERE id = ?', T.tripId);
    await bumpVersion();
    const currentView = await view(minh);
    expect(currentView.trip.multiCurrency).toBe(true);
    expect(currentView.fxContext).toEqual({ lastCurrency: 'VND', rates: {} });

    const cachedRow = await env.DB.prepare('SELECT version, json FROM trip_views WHERE trip_id = ?')
      .bind(T.tripId)
      .first<{ version: number; json: string }>();
    const legacy = JSON.parse(cachedRow!.json) as Record<string, unknown> & { trip: Record<string, unknown> };
    delete legacy.trip.multiCurrency;
    delete legacy.fxContext;
    await sql(
      'UPDATE trip_views SET json = ?, updated_at = ? WHERE trip_id = ?',
      JSON.stringify(legacy),
      '2025-01-01T00:00:00.000Z',
      T.tripId,
    );

    const rebuilt = await view(minh);
    expect(rebuilt.trip.multiCurrency).toBe(true);
    expect(rebuilt.fxContext).toEqual({ lastCurrency: 'VND', rates: {} });

    // 3. Cached snapshot with trip.multiCurrency === true but missing fxContext also rebuilds
    const afterRebuildRow = await env.DB.prepare('SELECT json FROM trip_views WHERE trip_id = ?')
      .bind(T.tripId)
      .first<{ json: string }>();
    const missingFxOnly = JSON.parse(afterRebuildRow!.json) as Record<string, unknown>;
    delete missingFxOnly.fxContext;
    await sql(
      'UPDATE trip_views SET json = ?, updated_at = ? WHERE trip_id = ?',
      JSON.stringify(missingFxOnly),
      '2025-01-02T00:00:00.000Z',
      T.tripId,
    );
    const rebuiltFxOnly = await view(minh);
    expect(rebuiltFxOnly.fxContext).toEqual({ lastCurrency: 'VND', rates: {} });

    const afterFirst = await env.DB.prepare('SELECT updated_at FROM trip_views WHERE trip_id = ?')
      .bind(T.tripId)
      .first<{ updated_at: string }>();
    expect(afterFirst?.updated_at).not.toBe('2025-01-02T00:00:00.000Z');

    // Subsequent read hits the rebuilt cache without overwriting updated_at.
    await view(minh);
    const afterSecond = await env.DB.prepare('SELECT updated_at FROM trip_views WHERE trip_id = ?')
      .bind(T.tripId)
      .first<{ updated_at: string }>();
    expect(afterSecond?.updated_at).toBe(afterFirst?.updated_at);
  });

  it('derives fxContext from approved expenses ordered by originCreatedAt and ignores edits jumping ahead', async () => {
    await sql('UPDATE trips SET multi_currency = 1 WHERE id = ?', T.tripId);

    // Expense 1 (oldest original creation time T1) created in JPY by Minh, later edited at T3 (latest time)
    await seedExpenseRow({
      id: 'e-jpy-v1',
      rootId: 'e-jpy-v1',
      parentId: null,
      isLatest: 0,
      status: 'superseded',
      createdById: PID.M,
      createdAt: '2026-10-10T08:00:00.000Z',
      amount: 330000,
      fx: { currency: 'JPY', amount: 2000, rate: 165, rateMode: 'rate', shares: [{ participantId: PID.M, amount: 2000 }] },
    });
    await seedExpenseRow({
      id: 'e-jpy-v2',
      rootId: 'e-jpy-v1',
      parentId: 'e-jpy-v1',
      isLatest: 1,
      status: 'approved',
      createdById: PID.A,
      createdAt: '2026-10-12T12:00:00.000Z',
      amount: 340000,
      fx: { currency: 'JPY', amount: 2000, rate: 170, rateMode: 'rate', shares: [{ participantId: PID.M, amount: 2000 }] },
    });

    // Older USD expense should be superseded in rates by the newer USD expense below
    await seedExpenseRow({
      id: 'e-usd-0',
      createdById: PID.M,
      createdAt: '2026-10-09T09:00:00.000Z',
      amount: 500000,
      fx: { currency: 'USD', amount: 2000, rate: 25000, rateMode: 'rate', shares: [{ participantId: PID.M, amount: 2000 }] },
    });

    // Expense 2 (newer original creation time T2) created in USD by Bình
    await seedExpenseRow({
      id: 'e-usd-1',
      createdById: PID.B,
      createdAt: '2026-10-11T09:00:00.000Z',
      amount: 508000,
      fx: { currency: 'USD', amount: 2000, rate: 25400, rateMode: 'rate', shares: [{ participantId: PID.M, amount: 2000 }] },
    });

    // Pending EUR expense should be ignored by lastCurrency & rates
    await seedExpenseRow({
      id: 'e-eur-pending',
      status: 'pending',
      createdById: PID.C,
      createdAt: '2026-10-13T10:00:00.000Z',
      amount: 540000,
      fx: { currency: 'EUR', amount: 2000, rate: 27000, rateMode: 'rate', shares: [{ participantId: PID.M, amount: 2000 }] },
    });

    await bumpVersion();
    const v = await view(minh);
    expect(v.fxContext).toEqual({
      lastCurrency: 'USD',
      rates: {
        USD: {
          rate: 25400,
          updatedAt: '2026-10-11T09:00:00.000Z',
          updatedByName: 'Bình',
        },
        JPY: {
          rate: 170,
          updatedAt: '2026-10-12T12:00:00.000Z',
          updatedByName: 'An',
        },
      },
    });
  });

  it('keeps fxContext populated when multiCurrency is false if a foreign expense exists, and sets lastCurrency to VND when newest is VND', async () => {
    await seedExpenseRow({
      id: 'e-usd-old',
      createdById: PID.M,
      createdAt: '2026-10-10T08:00:00.000Z',
      amount: 254000,
      fx: { currency: 'USD', amount: 1000, rate: 25400, rateMode: 'rate', shares: [{ participantId: PID.M, amount: 1000 }] },
    });
    await seedExpenseRow({
      id: 'e-vnd-new',
      createdById: PID.M,
      createdAt: '2026-10-12T08:00:00.000Z',
      amount: 100000,
    });

    await bumpVersion();
    const v = await view(minh);
    expect(v.trip.multiCurrency).toBe(false);
    expect(v.fxContext).toEqual({
      lastCurrency: 'VND',
      rates: {
        USD: {
          rate: 25400,
          updatedAt: '2026-10-10T08:00:00.000Z',
          updatedByName: 'Minh',
        },
      },
    });

    // Sport group never populates fxContext even if a transaction row had fx metadata.
    await makeSport();
    await bumpVersion();
    const sportView = await view(minh);
    expect(sportView.fxContext).toBeUndefined();
  });
});
