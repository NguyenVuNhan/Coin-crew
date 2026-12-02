import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  CategoriesResponse,
  EntriesResponse,
  WalletDetailResponse,
  WalletDetailsResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

const getWallets = (sid: string) => call('/api/me/personal/wallets', as(sid));
const getCategories = (sid: string) => call('/api/me/personal/categories', as(sid));
const createEntry = (sid: string, body: unknown) =>
  postJson('/api/me/personal/transactions', sid, body);
const patchEntry = (id: string, sid: string, body: unknown) =>
  postJson(`/api/me/personal/transactions/${encodeURIComponent(id)}`, sid, body, 'PATCH');
const deleteEntry = (id: string, sid: string) =>
  call(`/api/me/personal/transactions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Cookie: `sid=${sid}` },
  });
const restoreEntries = (sid: string, body: unknown) =>
  postJson('/api/me/personal/transactions/restore', sid, body);

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
});

async function setupUser(userId: string) {
  const sid = await memberSid(userId, userId);
  await switchOn(userId);
  await seedLegacyStarters(userId);
  const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
  const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;
  const salary = cats.find((c) => c.type === 'income')!;
  return { sid, food, salary };
}

describe('personal entries — foreign currency (fx) write path', () => {
  it('creates a VND wallet expense with CNY fx and updates wallet balance', async () => {
    const { sid, food } = await setupUser('u-fx-1');
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví chính', startAmount: 1_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;

    const fx = {
      currency: 'CNY' as const,
      amount: 12000,
      rate: 3600,
      rateMode: 'rate' as const,
      rateSource: 'manual' as const,
    };

    const res = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 432000,
      categoryId: food.id,
      date: '2026-11-16',
      fx,
    });
    expect(res.status).toBe(201);
    const body = await json<EntriesResponse>(res);
    expect(body.entries).toHaveLength(1);
    const entry = body.entries[0]!;
    expect(entry.fx).toEqual(fx);

    const wallets = (await json<WalletDetailsResponse>(await getWallets(sid))).wallets;
    expect(wallets[0]?.balance).toBe(1_000_000 - 432000);

    const row = await env.DB.prepare(
      'SELECT transaction_id, currency, amount, rate, rate_mode, rate_source, created_at FROM personal_transaction_fx WHERE transaction_id = ?',
    )
      .bind(entry.id)
      .first<Record<string, unknown>>();
    expect(row).toEqual({
      transaction_id: entry.id,
      currency: 'CNY',
      amount: 12000,
      rate: 3600,
      rate_mode: 'rate',
      rate_source: 'manual',
      created_at: entry.createdAt,
    });
  });

  it('creates in USD wallet with CNY fx (cents rounding ±1 ok, ±2 rejected)', async () => {
    const { sid, food } = await setupUser('u-fx-2');
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'USD Wallet',
          currency: 'USD',
          startAmount: 0,
          startDate: '2026-11-01',
        }),
      )
    ).wallet;

    const fx = {
      currency: 'CNY' as const,
      amount: 12000,
      rate: 0.13843,
      rateMode: 'rate' as const,
      rateSource: 'online' as const,
    };

    const okRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 1661,
      categoryId: food.id,
      date: '2026-11-16',
      fx,
    });
    expect(okRes.status).toBe(201);
    const okEntry = (await json<EntriesResponse>(okRes)).entries[0]!;
    expect(okEntry.fx).toEqual(fx);

    const badRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 1663,
      categoryId: food.id,
      date: '2026-11-16',
      fx,
    });
    expect(badRes.status).toBe(422);
    expect(await json(badRes)).toMatchObject({ error: { message: 'Invalid fx' } });
  });

  it('validates rateMode total against derived 8-sig-digit rate', async () => {
    const { sid, food } = await setupUser('u-fx-3');
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví VND', startAmount: 1_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;

    const okRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 668450,
      categoryId: food.id,
      date: '2026-11-16',
      fx: {
        currency: 'CNY',
        amount: 18500,
        rate: 3613.2432,
        rateMode: 'total',
        rateSource: 'manual',
      },
    });
    expect(okRes.status).toBe(201);

    const badRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 668450,
      categoryId: food.id,
      date: '2026-11-16',
      fx: {
        currency: 'CNY',
        amount: 18500,
        rate: 3600,
        rateMode: 'total',
        rateSource: 'manual',
      },
    });
    expect(badRes.status).toBe(422);
    expect(await json(badRes)).toMatchObject({ error: { message: 'Invalid fx' } });
  });

  it('rejects fx matching wallet currency, fx on transfer, and rateSource group', async () => {
    const { sid, food } = await setupUser('u-fx-4');
    const w1 = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví 1', startAmount: 1_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;
    const w2 = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví 2', startAmount: 0, startDate: '2026-11-01' }),
      )
    ).wallet;

    const sameCur = await createEntry(sid, {
      type: 'expense',
      walletId: w1.id,
      amount: 100000,
      categoryId: food.id,
      date: '2026-11-16',
      fx: {
        currency: 'VND',
        amount: 100000,
        rate: 1,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    expect(sameCur.status).toBe(422);

    const onTransfer = await createEntry(sid, {
      type: 'transfer',
      fromWalletId: w1.id,
      toWalletId: w2.id,
      amountSent: 100000,
      date: '2026-11-16',
      fx: {
        currency: 'CNY',
        amount: 12000,
        rate: 3600,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    expect(onTransfer.status).toBe(422);
    expect(await json(onTransfer)).toMatchObject({ error: { message: 'Invalid fx' } });

    const groupSource = await createEntry(sid, {
      type: 'expense',
      walletId: w1.id,
      amount: 432000,
      categoryId: food.id,
      date: '2026-11-16',
      fx: {
        currency: 'CNY',
        amount: 12000,
        rate: 3600,
        rateMode: 'rate',
        rateSource: 'group',
      },
    });
    expect(groupSource.status).toBe(422);
    expect(await json(groupSource)).toMatchObject({ error: { message: 'Invalid fx' } });

    const onBuy = await createEntry(sid, {
      type: 'buy',
      walletId: w1.id,
      assetId: 'asset-1',
      quantity: 1,
      amount: 432000,
      date: '2026-11-16',
      fx: {
        currency: 'CNY',
        amount: 12000,
        rate: 3600,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    expect(onBuy.status).toBe(422);
    expect(await json(onBuy)).toMatchObject({ error: { message: 'Invalid fx' } });
  });

  it('PATCH replaces fx: omitting fx deletes row, updating fx preserves entry createdAt', async () => {
    const { sid, food } = await setupUser('u-fx-5');
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví VND', startAmount: 1_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;

    const createRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 432000,
      categoryId: food.id,
      date: '2026-11-16',
      fx: {
        currency: 'CNY',
        amount: 12000,
        rate: 3600,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    expect(createRes.status).toBe(201);
    const created = (await json<EntriesResponse>(createRes)).entries[0]!;

    // Update fx rate — created_at must remain created.createdAt
    const updatedFx = {
      currency: 'CNY' as const,
      amount: 12000,
      rate: 3700,
      rateMode: 'rate' as const,
      rateSource: 'last' as const,
    };
    const patchWithFx = await patchEntry(created.id, sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 444000,
      categoryId: food.id,
      date: '2026-11-16',
      fx: updatedFx,
    });
    expect(patchWithFx.status).toBe(200);
    const patched1 = (await json<EntriesResponse>(patchWithFx)).entries[0]!;
    expect(patched1.fx).toEqual(updatedFx);

    const rowAfterUpdate = await env.DB.prepare(
      'SELECT rate, rate_source, created_at FROM personal_transaction_fx WHERE transaction_id = ?',
    )
      .bind(created.id)
      .first<{ rate: number; rate_source: string; created_at: string }>();
    expect(rowAfterUpdate).toEqual({
      rate: 3700,
      rate_source: 'last',
      created_at: created.createdAt,
    });

    // PATCH without fx — removes fx row and omits fx key
    const patchWithoutFx = await patchEntry(created.id, sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 444000,
      categoryId: food.id,
      date: '2026-11-16',
    });
    expect(patchWithoutFx.status).toBe(200);
    const patched2 = (await json<EntriesResponse>(patchWithoutFx)).entries[0]!;
    expect('fx' in patched2).toBe(false);

    const rowAfterClear = await env.DB.prepare(
      'SELECT transaction_id FROM personal_transaction_fx WHERE transaction_id = ?',
    )
      .bind(created.id)
      .first();
    expect(rowAfterClear).toBeNull();
  });

  it('DELETE returns entry with fx and deletes fx row; restore brings fx back', async () => {
    const { sid, food } = await setupUser('u-fx-6');
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví VND', startAmount: 1_000_000, startDate: '2026-11-01' }),
      )
    ).wallet;

    const fx = {
      currency: 'CNY' as const,
      amount: 12000,
      rate: 3600,
      rateMode: 'rate' as const,
      rateSource: 'manual' as const,
    };

    const createRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 432000,
      categoryId: food.id,
      date: '2026-11-16',
      fx,
    });
    expect(createRes.status).toBe(201);
    const created = (await json<EntriesResponse>(createRes)).entries[0]!;

    const delRes = await deleteEntry(created.id, sid);
    expect(delRes.status).toBe(200);
    const deletedEntries = (await json<EntriesResponse>(delRes)).entries;
    expect(deletedEntries).toHaveLength(1);
    expect(deletedEntries[0]!.fx).toEqual(fx);

    const rowAfterDelete = await env.DB.prepare(
      'SELECT transaction_id FROM personal_transaction_fx WHERE transaction_id = ?',
    )
      .bind(created.id)
      .first();
    expect(rowAfterDelete).toBeNull();

    // Restore rejects tampered/inconsistent fx
    const badRestore = await restoreEntries(sid, {
      entries: [{ ...deletedEntries[0]!, fx: { ...fx, rate: 5000 } }],
    });
    expect(badRestore.status).toBe(422);
    expect(await json(badRestore)).toMatchObject({ error: { message: 'Invalid fx' } });

    const restoreRes = await restoreEntries(sid, { entries: deletedEntries });
    expect(restoreRes.status).toBe(200);
    const restored = (await json<EntriesResponse>(restoreRes)).entries[0]!;
    expect(restored.fx).toEqual(fx);

    const rowAfterRestore = await env.DB.prepare(
      'SELECT currency, amount, rate, rate_mode, rate_source, created_at FROM personal_transaction_fx WHERE transaction_id = ?',
    )
      .bind(created.id)
      .first<Record<string, unknown>>();
    expect(rowAfterRestore).toEqual({
      currency: 'CNY',
      amount: 12000,
      rate: 3600,
      rate_mode: 'rate',
      rate_source: 'manual',
      created_at: created.createdAt,
    });
  });

  it('plain entry create and patch omit the fx key', async () => {
    const { sid, food } = await setupUser('u-fx-7');
    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Ví VND', startAmount: 500_000, startDate: '2026-11-01' }),
      )
    ).wallet;

    const createRes = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 50_000,
      categoryId: food.id,
      date: '2026-11-16',
    });
    expect(createRes.status).toBe(201);
    const created = (await json<EntriesResponse>(createRes)).entries[0]!;
    expect('fx' in created).toBe(false);

    const patchRes = await patchEntry(created.id, sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 60_000,
      categoryId: food.id,
      date: '2026-11-16',
    });
    expect(patchRes.status).toBe(200);
    const patched = (await json<EntriesResponse>(patchRes)).entries[0]!;
    expect('fx' in patched).toBe(false);
  });
});
