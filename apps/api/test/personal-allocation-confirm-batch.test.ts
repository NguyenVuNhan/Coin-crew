import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AllocConfirmBatchResult,
  WalletDetailResponse,
  WalletsResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

async function setupAllocUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

  const salaryWallet = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Lương',
        currency: 'VND',
        startAmount: 50_000_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;

  const savWallet = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Tiết kiệm',
        currency: 'VND',
        startAmount: 10_000_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;

  const invWallet = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Đầu tư',
        currency: 'VND',
        startAmount: 5_000_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;

  return { sid, salaryWallet, savWallet, invWallet };
}

async function seedAllocTransfer(
  userId: string,
  id: string,
  fromWalletId: string,
  toWalletId: string,
  amount: number,
  dueOn = '2026-11-28',
) {
  const draft = {
    type: 'transfer',
    walletId: fromWalletId,
    toWalletId,
    amount,
    tags: [],
    note: `Transfer ${id}`,
    excludeFromReports: true,
  };
  await env.DB.prepare(
    `INSERT INTO personal_planned_items
      (id, user_id, kind, ref_key, rule_id, due_on, draft, meta, status, transaction_id, created_on, resolved_at)
     VALUES (?, ?, 'alloc_transfer', ?, NULL, ?, ?, '{}', 'waiting', NULL, ?, NULL)`,
  )
    .bind(id, userId, `ref:${id}`, dueOn, JSON.stringify(draft), dueOn)
    .run();
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('POST /api/me/personal/allocation/confirm-batch', () => {
  it('is owner-only and lands another user id or invalid item in failed while committing valid items', async () => {
    const owner = await setupAllocUser('u-ab-owner', 'Owner');
    const other = await setupAllocUser('u-ab-other', 'Other');

    const unauth = await call('/api/me/personal/allocation/confirm-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmIds: ['x'], skipIds: [] }),
    });
    expect(unauth.status).toBe(401);

    await seedAllocTransfer('u-ab-owner', 'at-1', owner.salaryWallet.id, owner.savWallet.id, 3_000_000);
    await seedAllocTransfer('u-ab-owner', 'at-2', owner.salaryWallet.id, owner.invWallet.id, 2_000_000);
    await seedAllocTransfer('u-ab-other', 'at-other', other.salaryWallet.id, other.savWallet.id, 1_000_000);

    const res = await postJson('/api/me/personal/allocation/confirm-batch', owner.sid, {
      confirmIds: ['at-1', 'at-other'],
      skipIds: ['at-2', 'missing-id'],
    });
    expect(res.status).toBe(200);
    const body = await json<AllocConfirmBatchResult>(res);
    expect(body).toEqual({
      confirmed: ['at-1'],
      skipped: ['at-2'],
      failed: ['at-other', 'missing-id'],
    });

    // Other user's item must remain waiting
    const otherRow = await env.DB.prepare(
      'SELECT status, transaction_id FROM personal_planned_items WHERE id = ?',
    )
      .bind('at-other')
      .first<{ status: string; transaction_id: string | null }>();
    expect(otherRow?.status).toBe('waiting');
    expect(otherRow?.transaction_id).toBeNull();
  });

  it('produces identical planned rows, transactions, and wallet balances to calling single confirm/skip routes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T10:00:00.000Z'));

    const single = await setupAllocUser('u-ab-single', 'Single');
    const batch = await setupAllocUser('u-ab-batch', 'Batch');

    await seedAllocTransfer('u-ab-single', 's-tr-1', single.salaryWallet.id, single.savWallet.id, 4_000_000);
    await seedAllocTransfer('u-ab-single', 's-tr-2', single.salaryWallet.id, single.invWallet.id, 1_500_000);

    await seedAllocTransfer('u-ab-batch', 'b-tr-1', batch.salaryWallet.id, batch.savWallet.id, 4_000_000);
    await seedAllocTransfer('u-ab-batch', 'b-tr-2', batch.salaryWallet.id, batch.invWallet.id, 1_500_000);

    // Single endpoints
    expect((await postJson('/api/me/personal/planned/s-tr-1/confirm', single.sid, {})).status).toBe(200);
    expect((await postJson('/api/me/personal/planned/s-tr-2/skip', single.sid, {})).status).toBe(200);

    // Batch endpoint
    const batchRes = await postJson('/api/me/personal/allocation/confirm-batch', batch.sid, {
      confirmIds: ['b-tr-1'],
      skipIds: ['b-tr-2'],
    });
    expect(batchRes.status).toBe(200);
    expect(await json<AllocConfirmBatchResult>(batchRes)).toEqual({
      confirmed: ['b-tr-1'],
      skipped: ['b-tr-2'],
      failed: [],
    });

    // Compare planned item statuses
    const sPlanned = (
      await env.DB.prepare(
        'SELECT status, resolved_at, transaction_id IS NOT NULL as has_tx FROM personal_planned_items WHERE user_id = ? ORDER BY id',
      )
        .bind('u-ab-single')
        .all<{ status: string; resolved_at: string | null; has_tx: number }>()
    ).results;
    const bPlanned = (
      await env.DB.prepare(
        'SELECT status, resolved_at, transaction_id IS NOT NULL as has_tx FROM personal_planned_items WHERE user_id = ? ORDER BY id',
      )
        .bind('u-ab-batch')
        .all<{ status: string; resolved_at: string | null; has_tx: number }>()
    ).results;
    expect(bPlanned).toEqual(sPlanned);

    // Compare transactions (excluding generated ids/wallet_ids/external_refs)
    const sTx = (
      await env.DB.prepare(
        'SELECT type, amount, date, source, exclude_from_reports FROM personal_transactions WHERE user_id = ? ORDER BY type, amount',
      )
        .bind('u-ab-single')
        .all()
    ).results;
    const bTx = (
      await env.DB.prepare(
        'SELECT type, amount, date, source, exclude_from_reports FROM personal_transactions WHERE user_id = ? ORDER BY type, amount',
      )
        .bind('u-ab-batch')
        .all()
    ).results;
    expect(bTx).toEqual(sTx);

    // Compare wallet balances
    const sWallets = (
      await json<WalletsResponse>(await call('/api/me/personal/wallets', as(single.sid)))
    ).wallets.map((w) => ({ name: w.name, balance: w.balance }));
    const bWallets = (
      await json<WalletsResponse>(await call('/api/me/personal/wallets', as(batch.sid)))
    ).wallets.map((w) => ({ name: w.name, balance: w.balance }));
    expect(bWallets).toEqual(sWallets);
  });

  it('enforces the 50-id cap and handles empty input', async () => {
    const owner = await setupAllocUser('u-ab-cap', 'Cap');

    const tooMany = Array.from({ length: 51 }, (_, i) => `id-${i}`);
    const overRes = await postJson('/api/me/personal/allocation/confirm-batch', owner.sid, {
      confirmIds: tooMany,
      skipIds: [],
    });
    expect(overRes.status).toBe(422);

    const emptyRes = await postJson('/api/me/personal/allocation/confirm-batch', owner.sid, {
      confirmIds: [],
      skipIds: [],
    });
    expect(emptyRes.status).toBe(200);
    expect(await json<AllocConfirmBatchResult>(emptyRes)).toEqual({
      confirmed: [],
      skipped: [],
      failed: [],
    });
  });
});
