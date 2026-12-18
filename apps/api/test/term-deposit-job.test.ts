import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { TermDepositView, WalletDetailResponse } from '@cc/core';
import { runTermDeposits, TERM_DEPOSIT_STATEMENT_BUDGET } from '../src/personal/termDepositJob';
import type { PushPayload } from '../src/notifications/push/webPush';
import { json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

function setNow(iso: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

afterEach(async () => {
  vi.useRealTimers();
  await env.DB.prepare('DELETE FROM personal_term_deposits').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM user_notification_settings').run();
});

async function setup(userId: string): Promise<{ sid: string; walletId: string }> {
  const sid = await memberSid(userId, userId);
  await switchOn(userId);
  const res = await addWallet(sid, {
    name: 'Tiết kiệm',
    kind: 'saving',
    currency: 'VND',
    startAmount: 62_400_000,
    startDate: '2026-01-01',
  });
  expect(res.status).toBe(201);
  const { wallet } = await json<WalletDetailResponse>(res);
  return { sid, walletId: wallet.id };
}

/** Creates a deposit as if it were `createdAt` (ISO) now. */
async function createAt(
  createdAt: string,
  sid: string,
  body: { walletId: string; amount: number; rateBps: number; startDate: string; endDate: string },
): Promise<TermDepositView> {
  setNow(createdAt);
  const res = await postJson('/api/me/personal/deposits', sid, body);
  expect(res.status).toBe(201);
  vi.useRealTimers();
  return (await json<{ deposit: TermDepositView }>(res)).deposit;
}

function fakeSend() {
  const payloads: PushPayload[] = [];
  const send = vi.fn(async (_env: unknown, _db: unknown, _subs: unknown, payload: PushPayload) => {
    payloads.push(payload);
  });
  return { payloads, send: send as never };
}

async function txCount(userId: string): Promise<number> {
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM personal_transactions WHERE user_id = ?')
    .bind(userId)
    .first<{ n: number }>();
  return r!.n;
}

async function depositRow(id: string) {
  return env.DB.prepare('SELECT status, principal_tx_id, interest_tx_id FROM personal_term_deposits WHERE id = ?')
    .bind(id)
    .first<{ status: string; principal_tx_id: string | null; interest_tx_id: string | null }>();
}

const EXAMPLE = { amount: 50_000_000, rateBps: 500, startDate: '2026-06-20', endDate: '2026-12-20' };

describe('runTermDeposits: maturity', () => {
  it('a late run dates the return on the end date, and a second run changes nothing (Review Focus 2)', async () => {
    const uid = 'u-tdj-late';
    const { sid, walletId } = await setup(uid);
    const d = await createAt('2026-12-10T03:00:00.000Z', sid, { walletId, ...EXAMPLE });
    expect(d.status).toBe('active');

    const { send } = fakeSend();
    const first = await runTermDeposits(env, new Date('2026-12-22T03:00:00Z'), { send });
    expect(first.matured).toBe(1);

    const row = await depositRow(d.id);
    expect(row!.status).toBe('matured');
    const rows = await env.DB.prepare(
      'SELECT type, amount, date, exclude_from_reports FROM personal_transactions WHERE id IN (?, ?) ORDER BY exclude_from_reports DESC',
    )
      .bind(row!.principal_tx_id, row!.interest_tx_id)
      .all<{ type: string; amount: number; date: string; exclude_from_reports: number }>();
    expect(rows.results).toEqual([
      { type: 'income', amount: 50_000_000, date: '2026-12-20', exclude_from_reports: 1 },
      { type: 'income', amount: 1_253_425, date: '2026-12-20', exclude_from_reports: 0 },
    ]);

    const count = await txCount(uid);
    const second = await runTermDeposits(env, new Date('2026-12-22T04:00:00Z'), { send });
    expect(second.matured).toBe(0);
    expect(await txCount(uid)).toBe(count);
  });

  it('01:30 VN on the end date (18:30Z the day before) counts as the end date (Review Focus 5)', async () => {
    const uid = 'u-tdj-night';
    const { sid, walletId } = await setup(uid);
    const d = await createAt('2026-12-10T03:00:00.000Z', sid, { walletId, ...EXAMPLE });

    const { send } = fakeSend();
    const res = await runTermDeposits(env, new Date('2026-12-19T18:30:00Z'), { send });
    expect(res.matured).toBe(1);
    expect((await depositRow(d.id))!.status).toBe('matured');
  });

  it('skips users whose personal area is off', async () => {
    const uid = 'u-tdj-off';
    const { sid, walletId } = await setup(uid);
    const d = await createAt('2026-12-10T03:00:00.000Z', sid, { walletId, ...EXAMPLE });
    await switchOn(uid, 0);

    const { send } = fakeSend();
    const res = await runTermDeposits(env, new Date('2026-12-22T03:00:00Z'), { send });
    expect(res.matured).toBe(0);
    expect((await depositRow(d.id))!.status).toBe('active');
  });

  it('exports a statement budget of 45', () => {
    expect(TERM_DEPOSIT_STATEMENT_BUDGET).toBe(45);
  });
});

describe('runTermDeposits: reminders', () => {
  it('sends the before-reminder once, from the 02:00 UTC hour on (not before)', async () => {
    const uid = 'u-tdj-before';
    const { sid, walletId } = await setup(uid);
    const d = await createAt('2026-12-10T03:00:00.000Z', sid, { walletId, ...EXAMPLE });

    const early = fakeSend();
    const atOne = await runTermDeposits(env, new Date('2026-12-15T01:10:00Z'), { send: early.send });
    expect(atOne.reminded).toBe(0);
    expect(early.payloads).toEqual([]);

    const s = fakeSend();
    const res = await runTermDeposits(env, new Date('2026-12-15T02:10:00Z'), { send: s.send });
    expect(res.reminded).toBe(1);
    expect(s.payloads).toEqual([
      {
        title: 'Còn 5 ngày: tiết kiệm đáo hạn',
        body: '20/12 về ví Tiết kiệm 51.253.425₫. Lên kế hoạch dùng khoản này nhé.',
        url: `/wallets/${walletId}`,
        tag: `deposit-${d.id}-before`,
      },
    ]);

    const again = fakeSend();
    await runTermDeposits(env, new Date('2026-12-15T02:40:00Z'), { send: again.send });
    expect(again.payloads).toEqual([]);
  });

  it('does not remind when deposit reminders are off', async () => {
    const uid = 'u-tdj-mute';
    const { sid, walletId } = await setup(uid);
    await createAt('2026-12-10T03:00:00.000Z', sid, { walletId, ...EXAMPLE });
    await env.DB.prepare(
      "INSERT INTO user_notification_settings (user_id, updated_at, deposit_reminders) VALUES (?, '2026-12-01T00:00:00.000Z', 0)",
    )
      .bind(uid)
      .run();

    const s = fakeSend();
    const res = await runTermDeposits(env, new Date('2026-12-15T02:10:00Z'), { send: s.send });
    expect(res.reminded).toBe(0);
    expect(s.payloads).toEqual([]);
  });

  it('uses the lead set by the owner', async () => {
    const uid = 'u-tdj-lead';
    const { sid, walletId } = await setup(uid);
    await createAt('2026-12-10T03:00:00.000Z', sid, { walletId, ...EXAMPLE });
    await env.DB.prepare(
      "INSERT INTO user_notification_settings (user_id, updated_at, deposit_reminder_days) VALUES (?, '2026-12-01T00:00:00.000Z', 3)",
    )
      .bind(uid)
      .run();

    const early = fakeSend();
    await runTermDeposits(env, new Date('2026-12-15T02:10:00Z'), { send: early.send });
    expect(early.payloads).toEqual([]);

    const s = fakeSend();
    await runTermDeposits(env, new Date('2026-12-17T02:10:00Z'), { send: s.send });
    expect(s.payloads.map((p) => p.title)).toEqual(['Còn 3 ngày: tiết kiệm đáo hạn']);
  });

  it('moving the end date re-arms the before-reminder', async () => {
    const uid = 'u-tdj-rearm';
    const { sid, walletId } = await setup(uid);
    const d = await createAt('2026-12-10T03:00:00.000Z', sid, { walletId, ...EXAMPLE });

    const first = fakeSend();
    await runTermDeposits(env, new Date('2026-12-15T02:10:00Z'), { send: first.send });
    expect(first.payloads).toHaveLength(1);

    setNow('2026-12-16T03:00:00.000Z');
    const patch = await postJson(`/api/me/personal/deposits/${d.id}`, sid, { endDate: '2026-12-22' }, 'PATCH');
    expect(patch.status).toBe(200);
    vi.useRealTimers();

    const s = fakeSend();
    const res = await runTermDeposits(env, new Date('2026-12-17T02:10:00Z'), { send: s.send });
    expect(res.reminded).toBe(1);
    expect(s.payloads).toHaveLength(1);
    expect(s.payloads[0]!.title).toBe('Còn 5 ngày: tiết kiệm đáo hạn');
    expect(s.payloads[0]!.body.startsWith('22/12 về ví Tiết kiệm ')).toBe(true);
  });

  it('a deposit created inside the window gets only the on-the-day reminder', async () => {
    const uid = 'u-tdj-inside';
    const { sid, walletId } = await setup(uid);
    const d = await createAt('2026-12-18T03:00:00.000Z', sid, { walletId, ...EXAMPLE });

    for (const day of ['2026-12-18', '2026-12-19']) {
      const s = fakeSend();
      await runTermDeposits(env, new Date(`${day}T02:10:00Z`), { send: s.send });
      expect(s.payloads).toEqual([]);
    }

    const s = fakeSend();
    const res = await runTermDeposits(env, new Date('2026-12-20T02:10:00Z'), { send: s.send });
    expect(res.matured).toBe(1);
    expect(res.reminded).toBe(1);
    expect(s.payloads).toEqual([
      {
        title: 'Hôm nay tiết kiệm đáo hạn',
        body: 'Đã ghi 50.000.000₫ gốc + 1.253.425₫ lãi vào ví Tiết kiệm. Chạm để xem hoặc sửa tiền lãi.',
        url: `/wallets/${walletId}`,
        tag: `deposit-${d.id}-day`,
      },
    ]);

    const again = fakeSend();
    await runTermDeposits(env, new Date('2026-12-20T02:50:00Z'), { send: again.send });
    expect(again.payloads).toEqual([]);
  });

  it('a back-dated deposit that matured at create gets no reminders', async () => {
    const uid = 'u-tdj-backdated';
    const { sid, walletId } = await setup(uid);
    const d = await createAt('2026-12-10T03:00:00.000Z', sid, {
      walletId,
      amount: 50_000_000,
      rateBps: 520,
      startDate: '2026-03-01',
      endDate: '2026-09-01',
    });
    expect(d.status).toBe('matured');

    for (const at of ['2026-08-28T02:10:00Z', '2026-09-01T02:10:00Z', '2026-12-10T02:10:00Z']) {
      const s = fakeSend();
      const res = await runTermDeposits(env, new Date(at), { send: s.send });
      expect(res.reminded).toBe(0);
      expect(s.payloads).toEqual([]);
    }
  });
});
