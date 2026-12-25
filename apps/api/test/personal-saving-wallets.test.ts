import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import type { WalletDetailResponse, WalletDetailsResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

const getWallets = (sid: string) => call('/api/me/personal/wallets', as(sid));

const createFirstWallet = (sid: string, body: unknown) =>
  postJson('/api/me/personal/wallets', sid, body, 'POST');

const patchWallet = (id: string, sid: string, body: unknown) =>
  postJson(`/api/me/personal/wallets/${id}`, sid, body, 'PATCH');

const deleteWallet = (id: string, sid: string) =>
  call(`/api/me/personal/wallets/${id}`, {
    method: 'DELETE',
    headers: { Cookie: `sid=${sid}` },
  });

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
});

describe('saving wallets and savingGoal API (§18.1, §18.7)', () => {
  it('creates a saving wallet with a goal and GET returns it', async () => {
    const sid = await memberSid('u-save-create', 'SaveCreate');
    await switchOn('u-save-create');

    const createRes = await addWallet(sid, {
      name: 'Quỹ du lịch',
      kind: 'saving',
      startAmount: 5_000_000,
      savingGoal: { targetAmount: 20_000_000, targetDate: '2027-06-30' },
    });
    expect(createRes.status).toBe(201);
    const { wallet } = await json<WalletDetailResponse>(createRes);
    expect(wallet.kind).toBe('saving');
    expect(wallet.savingGoal).toEqual({
      targetAmount: 20_000_000,
      targetDate: '2027-06-30',
      reached: false,
      saved: 5_000_000,
    });

    const listRes = await getWallets(sid);
    expect(listRes.status).toBe(200);
    const { wallets } = await json<WalletDetailsResponse>(listRes);
    expect(wallets).toEqual([wallet]);
  });

  it('creates first wallet as saving with a goal via POST /wallets', async () => {
    const sid = await memberSid('u-save-first', 'SaveFirst');
    await switchOn('u-save-first');

    const createRes = await createFirstWallet(sid, {
      name: 'Tiết kiệm nhà',
      kind: 'saving',
      startAmount: 0,
      savingGoal: { targetAmount: 100_000_000, targetDate: '2028-01-15' },
    });
    expect(createRes.status).toBe(201);
    const { wallet } = await json<WalletDetailResponse>(createRes);
    expect(wallet.kind).toBe('saving');
    expect(wallet.savingGoal).toEqual({
      targetAmount: 100_000_000,
      targetDate: '2028-01-15',
      reached: false,
      saved: 0,
    });

    const listRes = await getWallets(sid);
    expect(listRes.status).toBe(200);
    const { wallets } = await json<WalletDetailsResponse>(listRes);
    expect(wallets).toEqual([wallet]);
  });

  it('updates the goal, keeps it on unrelated patch, then clears it', async () => {
    const sid = await memberSid('u-save-update', 'SaveUpdate');
    await switchOn('u-save-update');

    const createRes = await addWallet(sid, {
      name: 'Quỹ xe',
      kind: 'saving',
      startAmount: 10_000_000,
      savingGoal: { targetAmount: 50_000_000, targetDate: '2027-12-31' },
    });
    expect(createRes.status).toBe(201);
    const { wallet } = await json<WalletDetailResponse>(createRes);

    const updateRes = await patchWallet(wallet.id, sid, {
      savingGoal: { targetAmount: 80_000_000, targetDate: '2028-06-01' },
    });
    expect(updateRes.status).toBe(200);
    const updated = (await json<WalletDetailResponse>(updateRes)).wallet;
    expect(updated.savingGoal).toEqual({
      targetAmount: 80_000_000,
      targetDate: '2028-06-01',
      reached: false,
      saved: 10_000_000,
    });

    const renameRes = await patchWallet(wallet.id, sid, { name: 'Quỹ ô tô' });
    expect(renameRes.status).toBe(200);
    const renamed = (await json<WalletDetailResponse>(renameRes)).wallet;
    expect(renamed.name).toBe('Quỹ ô tô');
    expect(renamed.savingGoal).toEqual({
      targetAmount: 80_000_000,
      targetDate: '2028-06-01',
      reached: false,
      saved: 10_000_000,
    });

    const clearRes = await patchWallet(wallet.id, sid, { savingGoal: null });
    expect(clearRes.status).toBe(200);
    const cleared = (await json<WalletDetailResponse>(clearRes)).wallet;
    expect(cleared.savingGoal).toBeNull();

    const listRes = await getWallets(sid);
    expect(listRes.status).toBe(200);
    const { wallets } = await json<WalletDetailsResponse>(listRes);
    expect(wallets[0]!.savingGoal).toBeNull();
  });

  it('returns 422 when setting a savingGoal on an everyday or investment wallet, or with invalid goal values', async () => {
    const sid = await memberSid('u-save-invalid', 'SaveInvalid');
    await switchOn('u-save-invalid');

    const everydayCreate = await addWallet(sid, {
      name: 'Ví thường',
      kind: 'everyday',
      startAmount: 1_000_000,
      savingGoal: { targetAmount: 10_000_000, targetDate: '2027-01-01' },
    });
    expect(everydayCreate.status).toBe(422);

    const investCreate = await addWallet(sid, {
      name: 'Ví đầu tư',
      kind: 'investment',
      startAmount: 1_000_000,
      savingGoal: { targetAmount: 10_000_000, targetDate: '2027-01-01' },
    });
    expect(investCreate.status).toBe(422);

    const okEverydayRes = await addWallet(sid, {
      name: 'Ví thường',
      kind: 'everyday',
      startAmount: 1_000_000,
    });
    expect(okEverydayRes.status).toBe(201);
    const everyday = (await json<WalletDetailResponse>(okEverydayRes)).wallet;
    expect(everyday.savingGoal).toBeNull();

    const everydayPatch = await patchWallet(everyday.id, sid, {
      savingGoal: { targetAmount: 10_000_000, targetDate: '2027-01-01' },
    });
    expect(everydayPatch.status).toBe(422);

    const badAmount = await addWallet(sid, {
      name: 'Tiết kiệm lỗi tiền',
      kind: 'saving',
      startAmount: 0,
      savingGoal: { targetAmount: -1, targetDate: '2027-01-01' },
    });
    expect(badAmount.status).toBe(422);

    const badDate = await addWallet(sid, {
      name: 'Tiết kiệm lỗi ngày',
      kind: 'saving',
      startAmount: 0,
      savingGoal: { targetAmount: 1_000_000, targetDate: '2027-02-30' },
    });
    expect(badDate.status).toBe(422);
  });

  it('returns 404 when another user tries to update or delete a saving wallet', async () => {
    const sidOwner = await memberSid('u-save-owner', 'SaveOwner');
    await switchOn('u-save-owner');
    const sidOther = await memberSid('u-save-other', 'SaveOther');
    await switchOn('u-save-other');

    const createRes = await addWallet(sidOwner, {
      name: 'Quỹ riêng',
      kind: 'saving',
      startAmount: 2_000_000,
      savingGoal: { targetAmount: 15_000_000, targetDate: '2027-09-01' },
    });
    expect(createRes.status).toBe(201);
    const { wallet } = await json<WalletDetailResponse>(createRes);

    const patchRes = await patchWallet(wallet.id, sidOther, {
      savingGoal: { targetAmount: 1_000_000, targetDate: '2027-09-01' },
    });
    expect(patchRes.status).toBe(404);

    const delRes = await deleteWallet(wallet.id, sidOther);
    expect(delRes.status).toBe(404);
  });

  it('deleting a saving wallet removes its saving goal row', async () => {
    const sid = await memberSid('u-save-delete', 'SaveDelete');
    await switchOn('u-save-delete');

    const firstRes = await addWallet(sid, {
      name: 'Ví chính',
      kind: 'everyday',
      startAmount: 1_000_000,
    });
    expect(firstRes.status).toBe(201);

    const createRes = await addWallet(sid, {
      name: 'Quỹ ngắn hạn',
      kind: 'saving',
      startAmount: 0,
      savingGoal: { targetAmount: 5_000_000, targetDate: '2027-03-01' },
    });
    expect(createRes.status).toBe(201);
    const { wallet } = await json<WalletDetailResponse>(createRes);

    const beforeRow = await env.DB.prepare(
      'SELECT wallet_id FROM personal_saving_goals WHERE wallet_id = ?',
    )
      .bind(wallet.id)
      .first();
    expect(beforeRow).not.toBeNull();

    const delRes = await deleteWallet(wallet.id, sid);
    expect(delRes.status).toBe(200);

    const afterRow = await env.DB.prepare(
      'SELECT wallet_id FROM personal_saving_goals WHERE wallet_id = ?',
    )
      .bind(wallet.id)
      .first();
    expect(afterRow).toBeNull();
  });

  it('allows switching kind between everyday and saving when wallet has entries, while still blocking investment and currency changes (I4)', async () => {
    const sid = await memberSid('u-save-switch-entries', 'SwitchEntries');
    await switchOn('u-save-switch-entries');
    await seedLegacyStarters('u-save-switch-entries');

    const createRes = await addWallet(sid, {
      name: 'Quỹ nhà',
      kind: 'everyday',
      currency: 'VND',
      startAmount: 10_000_000,
    });
    expect(createRes.status).toBe(201);
    const { wallet } = await json<WalletDetailResponse>(createRes);

    // Record an entry so entryCount > 0
    const entryRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'income',
      walletId: wallet.id,
      categoryId: 'u-save-switch-entries:salary',
      amount: 5_000_000,
      date: '2026-06-01',
    });
    expect(entryRes.status).toBe(201);

    // everyday -> saving is allowed even with entries
    const toSaving = await patchWallet(wallet.id, sid, { kind: 'saving' });
    expect(toSaving.status).toBe(200);
    expect((await json<WalletDetailResponse>(toSaving)).wallet.kind).toBe('saving');

    // saving -> everyday is allowed even with entries
    const toEveryday = await patchWallet(wallet.id, sid, { kind: 'everyday' });
    expect(toEveryday.status).toBe(200);
    expect((await json<WalletDetailResponse>(toEveryday)).wallet.kind).toBe('everyday');

    // everyday -> investment is still blocked (409 IN_USE)
    const toInvest = await patchWallet(wallet.id, sid, { kind: 'investment' });
    expect(toInvest.status).toBe(409);

    // currency change is still blocked (409 IN_USE)
    const changeCurrency = await patchWallet(wallet.id, sid, {
      currency: 'USD',
      startCostVnd: 10_000_000,
    });
    expect(changeCurrency.status).toBe(409);
  });
});
