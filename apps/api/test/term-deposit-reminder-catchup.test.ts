import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { WalletDetailResponse } from '@cc/core';
import { runTermDeposits } from '../src/personal/termDepositJob';
import type { PushPayload } from '../src/notifications/push/webPush';
import { json, memberSid } from './helpers';
import { addWallet, switchOn } from './personal-helpers';

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_term_deposits').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM user_notification_settings').run();
});

async function setupWallet(userId: string): Promise<string> {
  const sid = await memberSid(userId, userId);
  await switchOn(userId);
  const res = await addWallet(sid, {
    name: 'Tiết kiệm',
    kind: 'saving',
    currency: 'VND',
    startAmount: 100_000_000,
    startDate: '2026-01-01',
  });
  expect(res.status).toBe(201);
  const { wallet } = await json<WalletDetailResponse>(res);
  return wallet.id;
}

function fakeSend() {
  const payloads: PushPayload[] = [];
  const send = vi.fn(async (_env: unknown, _db: unknown, _subs: unknown, payload: PushPayload) => {
    payloads.push(payload);
  });
  return { payloads, send: send as never };
}

describe('runTermDeposits: CP-11 reminder catch-up within VN day', () => {
  it('delivers a reminder deferred by budget at 02:15 UTC during the 03:15 UTC run and only once', async () => {
    const uid = 'u-cp11-catchup';
    const walletId = await setupWallet(uid);
    const nowStr = '2026-12-10T03:00:00.000Z';

    // 22 active deposits due in 5 days: 3 read statements + 21 * 2 = 45 (budget limit), 22nd deferred.
    for (let i = 0; i < 22; i++) {
      const id = `td-cp11-${String(i).padStart(2, '0')}`;
      await env.DB.prepare(
        `INSERT INTO personal_term_deposits
         (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, status, deposit_tx_id, created_at, updated_at)
         VALUES (?, ?, ?, 1000000, 500, '2026-06-20', '2026-12-20', 'active', ?, ?, ?)`,
      )
        .bind(id, uid, walletId, `dtx-${id}`, nowStr, nowStr)
        .run();
    }

    const first = fakeSend();
    const at0215 = await runTermDeposits(env, new Date('2026-12-15T02:15:00Z'), { send: first.send });
    expect(at0215.reminded).toBe(21);
    expect(first.payloads).toHaveLength(21);

    const second = fakeSend();
    const at0315 = await runTermDeposits(env, new Date('2026-12-15T03:15:00Z'), { send: second.send });
    expect(at0315.reminded).toBe(1);
    expect(second.payloads).toHaveLength(1);

    const third = fakeSend();
    const at0415 = await runTermDeposits(env, new Date('2026-12-15T04:15:00Z'), { send: third.send });
    expect(at0415.reminded).toBe(0);
    expect(third.payloads).toEqual([]);

    const allTags = [...first.payloads, ...second.payloads].map((p) => p.tag);
    expect(new Set(allTags).size).toBe(22);
  });

  it('does not send reminders before 02:00 UTC or after the VN day ends (17:00 UTC)', async () => {
    const uid = 'u-cp11-window';
    const walletId = await setupWallet(uid);
    await env.DB.prepare(
      `INSERT INTO personal_term_deposits
       (id, user_id, wallet_id, amount, rate_bps, start_date, end_date, status, deposit_tx_id, created_at, updated_at)
       VALUES ('td-cp11-win', ?, ?, 1000000, 500, '2026-06-20', '2026-12-20', 'active', 'dtx-cp11-win', '2026-12-10T03:00:00.000Z', '2026-12-10T03:00:00.000Z')`,
    )
      .bind(uid, walletId)
      .run();

    const early = fakeSend();
    expect((await runTermDeposits(env, new Date('2026-12-15T01:15:00Z'), { send: early.send })).reminded).toBe(0);
    expect(early.payloads).toEqual([]);

    const nextVnDay = fakeSend();
    expect((await runTermDeposits(env, new Date('2026-12-15T17:15:00Z'), { send: nextVnDay.send })).reminded).toBe(0);
    expect(nextVnDay.payloads).toEqual([]);

    const endOfVnDay = fakeSend();
    expect((await runTermDeposits(env, new Date('2026-12-15T16:15:00Z'), { send: endOfVnDay.send })).reminded).toBe(1);
    expect(endOfVnDay.payloads).toHaveLength(1);
  });
});
