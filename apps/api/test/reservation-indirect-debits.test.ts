import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { getDb } from '@cc/api-db/client';
import type { ReservationsResponse } from '@cc/core';
import { applyRule } from '../src/personal/recurringApply';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const date = '2026-12-20';
const M = 1_000_000;

async function setup(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  await seedLegacyStarters(owner);
  const { wallet } = await json<{ wallet: { id: string } }>(
    await addWallet(sid, { name: 'Cash', startAmount: 60 * M, startDate: date }),
  );
  const { reservation } = await json<{ reservation: { id: string } }>(
    await postJson(`${base}/reservations`, sid, { name: 'House', requestId: 'purpose' }),
  );
  const move = (kind: 'reserve' | 'release', amount: number) =>
    postJson(`${base}/reservations/${reservation.id}/movements`, sid, {
      kind, amount, date, walletId: wallet.id, requestId: kind,
    });
  expect((await move('reserve', 40 * M)).status).toBe(200);
  const state = () => json<ReservationsResponse>(
    call(`${base}/reservations`, { headers: { Cookie: `sid=${sid}` } }),
  );
  return { sid, walletId: wallet.id, categoryId: `${owner}:food`, move, state };
}

async function seedRule(owner: string, walletId: string, categoryId: string, amount: number) {
  const id = `${owner}:rule`;
  const draft = { type: 'expense', walletId, categoryId, amount };
  const schedule = { unit: 'month', every: 1, monthDay: 20, startDate: date, end: { kind: 'never' } };
  await env.DB.prepare(`
    INSERT INTO personal_recurring_rules
      (id, user_id, type, draft, schedule, next_due_on, last_confirmed_on, created_at, updated_at)
    VALUES (?, ?, 'expense', ?, ?, ?, ?, ?, ?)
  `).bind(id, owner, JSON.stringify(draft), JSON.stringify(schedule), date, date, date, date).run();
  return id;
}

describe('reservation protection for indirect debits', () => {
  it('rolls back an entire recurring catch-up when two individually affordable debits exceed free cash', async () => {
    const owner = 'reserved-recurring-overdraft';
    const { walletId, categoryId, state } = await setup(owner);
    const rule = await seedRule(owner, walletId, categoryId, 15 * M);
    await expect(applyRule(getDb(env), owner, rule, '2027-01-20', 100)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect((await state()).wallets).toMatchObject([{ availableMinor: 20 * M }]);
    expect(await env.DB.prepare('SELECT next_due_on FROM personal_recurring_rules WHERE id = ?')
      .bind(rule).first()).toEqual({ next_due_on: date });
  });

  it('spends released lots once across an affordable recurring catch-up', async () => {
    const owner = 'reserved-recurring-released';
    const { walletId, categoryId, move, state } = await setup(owner);
    expect((await move('release', 10 * M)).status).toBe(200);
    const rule = await seedRule(owner, walletId, categoryId, 8 * M);
    await applyRule(getDb(env), owner, rule, '2027-01-20', 100);
    const { wallets, lots } = await state();
    expect(wallets).toMatchObject([{ availableMinor: 14 * M, reservedMinor: 30 * M }]);
    expect(lots.filter((lot) => lot.location.purposeId === null)).toEqual([]);
  });

  it('keeps an inbox expense or transfer waiting when it would draw on reserved cash', async () => {
    const owner = 'reserved-inbox-batch';
    const { sid, walletId, categoryId, state } = await setup(owner);
    const { wallet: other } = await json<{ wallet: { id: string } }>(
      await addWallet(sid, { name: 'Other', startAmount: 0, startDate: date }),
    );
    const drafts = [
      { type: 'expense', categoryId, amount: 25 * M },
      { type: 'transfer', toWalletId: other.id, amount: 25 * M },
    ];
    const ids = drafts.map(({ type }) => `${owner}:${type}`);
    for (const [index, draft] of drafts.entries()) {
      await env.DB.prepare(`
        INSERT INTO personal_planned_items (id, user_id, kind, ref_key, due_on, draft, created_on)
        VALUES (?, ?, 'capture', ?, ?, ?, ?)
      `).bind(ids[index], owner, ids[index], date, JSON.stringify({ ...draft, walletId, currency: 'VND' }), date).run();
    }
    const response = await postJson(`${base}/inbox/confirm-batch`, sid, { ids });
    expect(await json(response)).toEqual({ results: ids.map((id) => ({ id, ok: false, code: 'CONFLICT' })) });
    expect((await state()).wallets.find((wallet) => wallet.walletId === walletId))
      .toMatchObject({ availableMinor: 20 * M, reservedMinor: 40 * M });
    expect((await env.DB.prepare('SELECT status FROM personal_planned_items WHERE user_id = ?').bind(owner).all()).results)
      .toEqual([{ status: 'waiting' }, { status: 'waiting' }]);
  });

  it('rejects a balance adjustment below reserved principal and accepts one down to it', async () => {
    const { sid, walletId, state } = await setup('reserved-balance-check');
    const path = `${base}/wallets/${walletId}/balance-check`;
    expect((await postJson(path, sid, { actual: 30 * M })).status).toBe(409);
    expect((await state()).wallets).toMatchObject([{ liquidMinor: 60 * M, availableMinor: 20 * M }]);
    expect((await postJson(path, sid, { actual: 40 * M })).status).toBe(200);
    expect((await state()).wallets).toMatchObject([{ liquidMinor: 40 * M, availableMinor: 0 }]);
  });
});
