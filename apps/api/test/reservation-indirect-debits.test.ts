import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { getDb } from '@cc/api-db/client';
import type { ReservationsResponse } from '@cc/core-loans';
import { applyRule } from '../src/personal/recurringApply';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const date = '2026-12-20';
const M = 1_000_000;

async function setup(owner: string, startAmount = 60 * M, reserveAmount = 40 * M) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  await seedLegacyStarters(owner);
  const { wallet } = await json<{ wallet: { id: string } }>(
    await addWallet(sid, { name: 'Cash', startAmount, startDate: date }),
  );
  const { reservation } = await json<{ reservation: { id: string } }>(
    await postJson(`${base}/reservations`, sid, { name: 'House', requestId: 'purpose' }),
  );
  const move = (kind: 'reserve' | 'release', amount: number) =>
    postJson(`${base}/reservations/${reservation.id}/movements`, sid, {
      kind, amount, date, walletId: wallet.id, requestId: kind,
    });
  if (reserveAmount > 0) expect((await move('reserve', reserveAmount)).status).toBe(200);
  const state = () => json<ReservationsResponse>(
    call(`${base}/reservations`, { headers: { Cookie: `sid=${sid}` } }),
  );
  return { sid, walletId: wallet.id, categoryId: `${owner}:food`, purposeId: reservation.id, move, state };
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

  it('leaves the transaction and capture unchanged when reassignment would spend reserved cash', async () => {
    const owner = 'reserved-inbox-reassign';
    const { sid, walletId, categoryId, purposeId } = await setup(owner);
    const { wallet: target } = await json<{ wallet: { id: string } }>(
      await addWallet(sid, { name: 'Target', startAmount: 10 * M, startDate: date }),
    );
    expect((await postJson(`${base}/reservations/${purposeId}/movements`, sid, {
      kind: 'reserve', walletId: target.id, amount: 8 * M, date, requestId: 'target',
    })).status).toBe(200);
    const draft = { type: 'expense', categoryId, amount: 4 * M, currency: 'VND' };
    const { entries: [entry] } = await json<{ entries: [{ id: string }] }>(
      await postJson(`${base}/transactions`, sid, { ...draft, walletId, date }),
    );
    await env.DB.prepare(`
      INSERT INTO personal_planned_items (id, user_id, kind, ref_key, due_on, draft, created_on)
      VALUES (?, ?, 'capture', ?, ?, ?, ?)
    `).bind(owner, owner, owner, date, JSON.stringify({ ...draft, walletId: target.id }), date).run();
    const response = await postJson(`${base}/inbox/${owner}/resolve`, sid, {
      matchKind: 'transaction', matchId: entry.id, same: true,
    });
    expect(response.status).toBe(409);
    expect(await env.DB.prepare('SELECT wallet_id FROM personal_transactions WHERE id = ?')
      .bind(entry.id).first()).toEqual({ wallet_id: walletId });
    expect(await env.DB.prepare('SELECT status FROM personal_planned_items WHERE id = ?')
      .bind(owner).first()).toEqual({ status: 'waiting' });
  });

  it('rejects import undo when the combined credits back reserved cash', async () => {
    const owner = 'reserved-import-undo';
    const { sid, walletId, move, state } = await setup(owner, 2 * M, 0);
    const { categories } = await json<{ categories: Array<{ id: string; type: string }> }>(
      call(`${base}/categories`, { headers: { Cookie: `sid=${sid}` } }),
    );
    await env.DB.prepare(`
      INSERT INTO personal_imports
        (id, user_id, provider, header_fingerprint, rows_hash, row_count, status, created_at, updated_at)
      VALUES (?, ?, 'sheet', 'test', 'test', 2, 'done', ?, ?)
    `).bind(owner, owner, date, date).run();
    const txIds = [];
    for (const i of [1, 2]) {
      const { entries: [credit] } = await json<{ entries: [{ id: string }] }>(
        await postJson(`${base}/transactions`, sid, {
          type: 'income', walletId, categoryId: categories.find((category) => category.type === 'income')!.id,
          amount: 4 * M, date,
        }),
      );
      const itemId = `${owner}:${i}`;
      txIds.push(credit.id);
      await env.DB.prepare(`
        INSERT INTO personal_planned_items (id, user_id, kind, ref_key, due_on, status, transaction_id, created_on)
        VALUES (?, ?, 'capture', ?, ?, 'confirmed', ?, ?)
      `).bind(itemId, owner, itemId, date, credit.id, date).run();
      await env.DB.prepare('INSERT INTO personal_import_items VALUES (?, ?, ?, ?)')
        .bind(owner, itemId, itemId, owner).run();
    }
    expect((await move('reserve', 4 * M)).status).toBe(200);
    expect((await postJson(`${base}/imports/${owner}/undo`, sid, {})).status).toBe(409);
    expect((await state()).wallets).toMatchObject([{ liquidMinor: 10 * M, reservedMinor: 4 * M }]);
    expect(await env.DB.prepare('SELECT count(*) AS count FROM personal_transactions WHERE id IN (?, ?)')
      .bind(...txIds).first('count')).toBe(2);
  });

  it('keeps replacement snapshots when restoring both would spend reserved cash', async () => {
    const owner = 'reserved-import-restore';
    const { sid, walletId, categoryId, state } = await setup(owner, 10 * M, 4 * M);
    await env.DB.prepare(`
      INSERT INTO personal_imports
        (id, user_id, provider, header_fingerprint, rows_hash, row_count, status, created_at, updated_at)
      VALUES (?, ?, 'sheet', 'test', 'test', 2, 'undoing', ?, ?)
    `).bind(owner, owner, date, date).run();
    const snapshot = JSON.stringify({
      entry: { type: 'expense', walletId, categoryId, amount: 4 * M, date },
      source: 'manual',
    });
    for (const i of [1, 2]) {
      await env.DB.prepare('INSERT INTO personal_import_replaced VALUES (?, ?, ?, ?, ?)')
        .bind(owner, `${owner}:${i}`, owner, snapshot, date).run();
    }
    expect((await postJson(`${base}/imports/${owner}/undo`, sid, {})).status).toBe(409);
    expect((await state()).wallets).toMatchObject([{ liquidMinor: 10 * M, reservedMinor: 4 * M }]);
    expect(await env.DB.prepare('SELECT count(*) AS count FROM personal_import_replaced WHERE import_id = ?')
      .bind(owner).first('count')).toBe(2);
  });

  it('detaches the imported debit and restores its reservation when undo succeeds', async () => {
    const owner = 'reserved-import-reversal';
    const { sid, walletId, categoryId, purposeId, state } = await setup(owner, 10 * M, 8 * M);
    const { entries: [entry] } = await json<{ entries: [{ id: string }] }>(
      await postJson(`${base}/transactions`, sid, {
        type: 'expense', walletId, categoryId, amount: 4 * M, date,
        reservationReleases: [{ reservationId: purposeId, amount: 2 * M }],
      }),
    );
    await env.DB.prepare(`
      INSERT INTO personal_imports
        (id, user_id, provider, header_fingerprint, rows_hash, row_count, status, created_at, updated_at)
      VALUES (?, ?, 'sheet', 'test', 'test', 1, 'done', ?, ?)
    `).bind(owner, owner, date, date).run();
    await env.DB.prepare(`
      INSERT INTO personal_planned_items (id, user_id, kind, ref_key, due_on, status, transaction_id, created_on)
      VALUES (?, ?, 'capture', ?, ?, 'confirmed', ?, ?)
    `).bind(owner, owner, owner, date, entry.id, date).run();
    await env.DB.prepare('INSERT INTO personal_import_items VALUES (?, ?, ?, ?)')
      .bind(owner, owner, owner, owner).run();
    expect((await postJson(`${base}/imports/${owner}/undo`, sid, {})).status).toBe(200);
    expect((await state()).wallets).toMatchObject([{ liquidMinor: 10 * M, reservedMinor: 8 * M }]);
    expect(await env.DB.prepare('SELECT id FROM personal_transactions WHERE id = ?').bind(entry.id).first()).toBeNull();
  });

  it('advances an affordable recurring catch-up within the 44-statement limit', async () => {
    const owner = 'reserved-recurring-budget';
    const { sid, walletId, categoryId, purposeId, state } = await setup(owner);
    const lotIds = [];
    for (let i = 0; i < 8; i++) {
      const { movements: [lot] } = await json<{ movements: [{ id: string }] }>(
        await postJson(`${base}/reservations/${purposeId}/movements`, sid, {
          kind: 'reserve', walletId, amount: M, date, requestId: `reserve:${i}`,
        }),
      );
      lotIds.push(lot.id);
    }
    for (const lotId of lotIds) {
      expect((await postJson(`${base}/reservations/${purposeId}/movements`, sid, {
        kind: 'release', walletId, amount: M, date, requestId: `release:${lotId}`,
        lots: [{ lotId, amount: M }],
      })).status).toBe(200);
    }
    const rule = await seedRule(owner, walletId, categoryId, M);
    await env.DB.prepare('UPDATE personal_recurring_rules SET schedule = ? WHERE id = ?')
      .bind(JSON.stringify({ unit: 'day', every: 1, startDate: date, end: { kind: 'never' } }), rule).run();
    const first = await applyRule(getDb(env), owner, rule, '2026-12-27', 44);
    expect(first).toEqual({ used: expect.any(Number) });
    if (first !== 'over_budget') expect(first.used).toBeLessThanOrEqual(44);
    expect(await env.DB.prepare('SELECT count(*) AS count FROM personal_transactions WHERE user_id = ?')
      .bind(owner).first('count')).toBeGreaterThan(0);
    await applyRule(getDb(env), owner, rule, '2026-12-27', 44);
    expect(await env.DB.prepare('SELECT count(*) AS count FROM personal_transactions WHERE user_id = ?')
      .bind(owner).first('count')).toBe(8);
    expect((await state()).lots.filter((lot) => lot.location.purposeId === null)).toEqual([]);
  });
});
