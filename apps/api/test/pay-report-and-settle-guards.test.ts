import { describe, it, expect, beforeEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { ConsoleEmailService } from '../src/notifications/emailService';
import {
  call,
  json,
  seedTrip,
  seedMinhBank,
  seedUser,
  guestHeaders,
  linkMember,
  memberSid,
  T,
  U,
  PID,
} from './helpers';

const base = `/api/trips/${T.tripId}`;
const post = (path: string, headers: Record<string, string>, body?: unknown) =>
  call(`${base}${path}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const errCode = async (res: Response) =>
  (await json<{ error: { code: string } }>(res)).error.code;

const KEY_1 = 'pay-report-key-0123456789abcdef';
const KEY_2 = 'pay-report-key-fedcba9876543210';

async function seedSportExpense(): Promise<void> {
  await linkMember(PID.A, U.an, 'An');
  await env.DB.prepare("UPDATE participants SET gender = 'F' WHERE id = ?").bind(PID.A).run();
  const metaJson = JSON.stringify({
    sport: {
      court: 120000,
      shuttlecocks: [{ qty: 1, unitPrice: 55000 }],
      extra: 0,
      rule: { mode: 'fixed_female', femalePrice: 40000 },
      entries: [
        { participantId: PID.M, maleSlots: 1, femaleSlots: 0 },
        { participantId: PID.A, maleSlots: 1, femaleSlots: 1 },
        { participantId: PID.B, maleSlots: 1, femaleSlots: 0 },
      ],
      maleSlotRate: 45000,
      femaleSlotRate: 40000,
    },
  });
  await env.DB.prepare(
    "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, meta_json, created_at, updated_at) VALUES ('e-sport', 'e-sport', NULL, 1, ?, 'expense', 'Sân cầu lông', 175000, 'VND', '2026-10-12', ?, 'amounts', 'approved', ?, ?, '2026-10-12T00:00:00.000Z', '2026-10-12T00:00:00.000Z')",
  )
    .bind(T.tripId, PID.M, PID.M, metaJson)
    .run();
  await env.DB.prepare(
    "INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES ('e-sport', ?, 45000, 45000), ('e-sport', ?, 85000, 85000), ('e-sport', ?, 45000, 45000)",
  )
    .bind(PID.M, PID.A, PID.B)
    .run();
}

async function countExpensePayments(fromId: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT count(*) AS n FROM transactions WHERE trip_id = ? AND type = 'payment' AND payer_id = ? AND json_extract(meta_json, '$.expenseId') = 'e-sport'",
  )
    .bind(T.tripId, fromId)
    .first<{ n: number }>();
  return row!.n;
}

describe('ST-13 & ST-14: POST /expenses/:eid/pay-report idempotency, guard, and notification', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await seedTrip();
    await seedMinhBank();
    await seedSportExpense();
  });

  it('repeat pay-report with the same idempotencyKey records once and notifies once', async () => {
    const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');
    const b = await guestHeaders(PID.B);
    const body = { amount: 45000, paidBy: 'self', idempotencyKey: KEY_1 };

    const first = await post('/expenses/e-sport/pay-report', b, body);
    expect(first.status).toBe(201);
    const a = await json<{ paymentId: string; status: string }>(first);
    expect(a.status).toBe('says_paid');

    const second = await post('/expenses/e-sport/pay-report', b, body);
    expect(second.status).toBe(200);
    const r = await json<{ paymentId: string; status: string }>(second);
    expect(r.paymentId).toBe(a.paymentId);
    expect(r.status).toBe('says_paid');

    expect(await countExpensePayments(PID.B)).toBe(1);
    const toMinh = sendSpy.mock.calls.filter((c) => c[0].to === `${U.minh}@example.com`);
    expect(toMinh).toHaveLength(1);
  });

  it('concurrent pay-report with the same idempotencyKey records once', async () => {
    const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');
    const b = await guestHeaders(PID.B);
    const body = { amount: 45000, paidBy: 'self', idempotencyKey: KEY_1 };

    const results = await Promise.all([
      post('/expenses/e-sport/pay-report', b, body),
      post('/expenses/e-sport/pay-report', b, body),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    const [a, second] = await Promise.all(
      results.map((r) => json<{ paymentId: string; status: string }>(r)),
    );
    expect(a!.paymentId).toBe(second!.paymentId);
    expect(await countExpensePayments(PID.B)).toBe(1);
    const toMinh = sendSpy.mock.calls.filter((c) => c[0].to === `${U.minh}@example.com`);
    expect(toMinh).toHaveLength(1);
  });

  it('concurrent pay-report with different keys exceeding remaining gets one 201 and one 409 ALREADY_HANDLED', async () => {
    const b = await guestHeaders(PID.B);

    const results = await Promise.all([
      post('/expenses/e-sport/pay-report', b, { amount: 45000, paidBy: 'self', idempotencyKey: KEY_1 }),
      post('/expenses/e-sport/pay-report', b, { amount: 45000, paidBy: 'self', idempotencyKey: KEY_2 }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const conflict = results.find((r) => r.status === 409)!;
    expect(await errCode(conflict)).toBe('ALREADY_HANDLED');
    expect(await countExpensePayments(PID.B)).toBe(1);
  });

  it('same idempotencyKey with a different amount returns 409 CONFLICT', async () => {
    const b = await guestHeaders(PID.B);
    expect(
      (await post('/expenses/e-sport/pay-report', b, { amount: 20000, paidBy: 'self', idempotencyKey: KEY_1 })).status,
    ).toBe(201);

    const res = await post('/expenses/e-sport/pay-report', b, {
      amount: 25000,
      paidBy: 'self',
      idempotencyKey: KEY_1,
    });
    expect(res.status).toBe(409);
    expect(await errCode(res)).toBe('CONFLICT');
    expect(await countExpensePayments(PID.B)).toBe(1);
  });
});

describe('ST-14 & ST-15: /r/:token/paid notifications and settlement confirm/reject guards', () => {
  const OWNER = 'u-owner';
  const NOW = '2026-10-20T00:00:00.000Z';

  async function seedCrossGroupDebtor() {
    await seedUser(OWNER, 'Owen');
    await seedUser(U.minh, 'Minh');
    await env.DB.prepare(
      "INSERT INTO trips (id, name, preset, currency, fewest_transfers, default_lang, organiser_user_id, group_token, view_token, version, created_at) VALUES ('t-s1', 'Badminton', 'sport', 'VND', 1, 'en', ?, 'g-s1', 'v-s1', 0, ?)",
    )
      .bind(OWNER, NOW)
      .run();
    await env.DB.prepare(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES ('s1-o', 't-s1', 'Owen', 'owen', ?, 'active', 0, ?), ('s1-m', 't-s1', 'Minh', 'minh', ?, 'active', 1, ?)",
    )
      .bind(OWNER, NOW, U.minh, NOW)
      .run();
    await env.DB.prepare(
      "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, created_at, updated_at) VALUES ('e-s1', 'e-s1', NULL, 1, 't-s1', 'expense', 'Court', 200000, 'VND', '2026-10-10', 's1-o', 'equal', 'approved', 's1-o', ?, ?)",
    )
      .bind(NOW, NOW)
      .run();
    await env.DB.prepare(
      "INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES ('e-s1', 's1-o', 1, 100000), ('e-s1', 's1-m', 1, 100000)",
    ).run();
  }

  beforeEach(async () => {
    vi.restoreAllMocks();
    await seedCrossGroupDebtor();
  });

  async function createWaitingSettlement(): Promise<{
    ownerHeaders: Record<string, string>;
    settlementId: string;
    token: string;
  }> {
    const sid = await memberSid(OWNER, 'Owen');
    const ownerHeaders = { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' };
    const linkRes = await call(`/api/me/people/${encodeURIComponent(`u:${U.minh}`)}/request-link`, {
      method: 'POST',
      headers: ownerHeaders,
    });
    expect(linkRes.status).toBe(200);
    const { url } = await json<{ url: string }>(linkRes);
    const token = url.split('/r/')[1]!;

    const paidRes = await call(`/api/r/${token}/paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 100000, idempotencyKey: KEY_1 }),
    });
    expect(paidRes.status).toBe(201);
    const { settlementId } = await json<{ settlementId: string; status: string }>(paidRes);
    return { ownerHeaders, settlementId, token };
  }

  it('dispatches says_paid notification on /r/:token/paid and confirmed notification on confirm', async () => {
    const sendSpy = vi.spyOn(ConsoleEmailService.prototype, 'send');
    const { ownerHeaders, settlementId } = await createWaitingSettlement();

    const toOwner = sendSpy.mock.calls.filter((c) => c[0].to === `${OWNER}@example.com`);
    expect(toOwner).toHaveLength(1);

    sendSpy.mockClear();

    const confirmRes = await call(`/api/me/settlements/${settlementId}/confirm`, {
      method: 'POST',
      headers: ownerHeaders,
    });
    expect(confirmRes.status).toBe(204);

    const toMinh = sendSpy.mock.calls.filter((c) => c[0].to === `${U.minh}@example.com`);
    expect(toMinh).toHaveLength(1);
  });

  it('concurrent double confirm returns one 204 and one 409 ALREADY_HANDLED and writes once', async () => {
    const { ownerHeaders, settlementId } = await createWaitingSettlement();
    const beforeTrip = await env.DB.prepare('SELECT version FROM trips WHERE id = ?')
      .bind('t-s1')
      .first<{ version: number }>();

    const results = await Promise.all([
      call(`/api/me/settlements/${settlementId}/confirm`, { method: 'POST', headers: ownerHeaders }),
      call(`/api/me/settlements/${settlementId}/confirm`, { method: 'POST', headers: ownerHeaders }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    const conflict = results.find((r) => r.status === 409)!;
    expect(await errCode(conflict)).toBe('ALREADY_HANDLED');

    const afterTrip = await env.DB.prepare('SELECT version FROM trips WHERE id = ?')
      .bind('t-s1')
      .first<{ version: number }>();
    expect(afterTrip!.version).toBe(beforeTrip!.version + 1);

    const confirmActs = await env.DB.prepare(
      "SELECT count(*) AS n FROM activity WHERE trip_id = 't-s1' AND action = 'payment_confirmed'",
    ).first<{ n: number }>();
    expect(confirmActs!.n).toBe(1);
  });

  it('reject sets disabledByUserId and concurrent double reject returns one 204 and one 409 ALREADY_HANDLED', async () => {
    const { ownerHeaders, settlementId } = await createWaitingSettlement();

    const results = await Promise.all([
      call(`/api/me/settlements/${settlementId}/reject`, { method: 'POST', headers: ownerHeaders }),
      call(`/api/me/settlements/${settlementId}/reject`, { method: 'POST', headers: ownerHeaders }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
    const conflict = results.find((r) => r.status === 409)!;
    expect(await errCode(conflict)).toBe('ALREADY_HANDLED');

    const row = await env.DB.prepare(
      "SELECT status, disabled_by_user_id FROM transactions WHERE trip_id = 't-s1' AND type = 'payment'",
    ).first<{ status: string; disabled_by_user_id: string | null }>();
    expect(row).toEqual({ status: 'disabled', disabled_by_user_id: OWNER });

    const disableActs = await env.DB.prepare(
      "SELECT count(*) AS n FROM activity WHERE trip_id = 't-s1' AND action = 'payment_disabled'",
    ).first<{ n: number }>();
    expect(disableActs!.n).toBe(1);
  });
});
