import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import {
  formatMoneyCode,
  type CategoriesResponse,
  type EntriesResponse,
  type PersonalActivityDetails,
  type WalletDetailResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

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

interface PersonalActivityRow {
  id: string;
  user_id: string;
  action: string;
  origin: string;
  transaction_id: string | null;
  batch_ref: string | null;
  details_json: string;
  actor_device: string | null;
  created_at: string;
}

async function listActivity(userId: string): Promise<PersonalActivityRow[]> {
  const res = await env.DB.prepare(
    'SELECT * FROM personal_activity WHERE user_id = ? ORDER BY created_at ASC, rowid ASC',
  )
    .bind(userId)
    .all<PersonalActivityRow>();
  return res.results;
}

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_activity').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_assets').run();
});

describe('personal activity logging for single-entry routes', () => {
  it('adding an entry logs entry_added with a snapshot', async () => {
    const sid = await memberSid('u-pae-add', 'AddUser');
    await switchOn('u-pae-add');
    await seedLegacyStarters('u-pae-add');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Tiền mặt', startAmount: 500_000, startDate: '2026-12-01' }),
      )
    ).wallet;
    const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    const res = await createEntry(sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 55_000,
      categoryId: food.id,
      date: '2026-12-23',
      time: '08:15',
      note: 'Cà phê',
      tags: ['sáng'],
    });
    expect(res.status).toBe(201);
    const { entries } = await json<EntriesResponse>(res);
    const entry = entries[0]!;

    const rows = await listActivity('u-pae-add');
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.action).toBe('entry_added');
    expect(row.origin).toBe('manual');
    expect(row.transaction_id).toBe(entry.id);
    expect(row.batch_ref).toBeNull();
    expect(row.actor_device).toBeTruthy();

    const details = JSON.parse(row.details_json) as PersonalActivityDetails;
    expect(details.entry).toEqual({
      type: 'expense',
      amount: 55_000,
      currency: 'VND',
      note: 'Cà phê',
      date: '2026-12-23',
      time: '08:15',
      walletName: 'Tiền mặt',
      counterpartWalletName: null,
      categoryName: 'Ăn uống',
      tags: ['sáng'],
      assetName: null,
      quantity: null,
    });
  });

  it('editing amount and wallet logs entry_edited with both changes', async () => {
    const sid = await memberSid('u-pae-edit', 'EditUser');
    await switchOn('u-pae-edit');
    await seedLegacyStarters('u-pae-edit');

    const cash = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Tiền mặt', startAmount: 500_000, startDate: '2026-12-01' }),
      )
    ).wallet;
    const bank = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Techcombank', startAmount: 1_000_000, startDate: '2026-12-01' }),
      )
    ).wallet;
    const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'expense',
        walletId: cash.id,
        amount: 55_000,
        categoryId: food.id,
        date: '2026-12-23',
        note: 'Cà phê',
      }),
    );
    const id = created.entries[0]!.id;

    const patchRes = await patchEntry(id, sid, {
      type: 'expense',
      walletId: bank.id,
      amount: 50_000,
      categoryId: food.id,
      date: '2026-12-23',
      note: 'Cà phê',
    });
    expect(patchRes.status).toBe(200);

    const rows = await listActivity('u-pae-edit');
    expect(rows).toHaveLength(2);
    const editRow = rows[1]!;
    expect(editRow.action).toBe('entry_edited');
    expect(editRow.origin).toBe('manual');
    expect(editRow.transaction_id).toBe(id);

    const details = JSON.parse(editRow.details_json) as PersonalActivityDetails;
    expect(details.changes).toEqual([
      {
        field: 'amount',
        from: formatMoneyCode(55_000, 'VND'),
        to: formatMoneyCode(50_000, 'VND'),
      },
      {
        field: 'wallet',
        from: 'Tiền mặt',
        to: 'Techcombank',
      },
    ]);
    expect(details.entry).toMatchObject({
      amount: 50_000,
      walletName: 'Techcombank',
      categoryName: 'Ăn uống',
      note: 'Cà phê',
    });
  });

  it('an edit with no visible change logs nothing', async () => {
    const sid = await memberSid('u-pae-noop', 'NoopUser');
    await switchOn('u-pae-noop');
    await seedLegacyStarters('u-pae-noop');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Tiền mặt', startAmount: 500_000, startDate: '2026-12-01' }),
      )
    ).wallet;
    const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    const body = {
      type: 'expense',
      walletId: wallet.id,
      amount: 55_000,
      categoryId: food.id,
      date: '2026-12-23',
      note: 'Cà phê',
      tags: ['a', 'b'],
    };
    const created = await json<EntriesResponse>(await createEntry(sid, body));
    const id = created.entries[0]!.id;

    // Resend identical body
    const sameRes = await patchEntry(id, sid, body);
    expect(sameRes.status).toBe(200);

    // Change only hidden field excludeFromReports and reorder tags
    const hiddenRes = await patchEntry(id, sid, {
      ...body,
      tags: ['b', 'a'],
      excludeFromReports: true,
    });
    expect(hiddenRes.status).toBe(200);

    const rows = await listActivity('u-pae-noop');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe('entry_added');
  });

  it('a transfer logs one row with both wallets', async () => {
    const sid = await memberSid('u-pae-tr', 'TransferUser');
    await switchOn('u-pae-tr');
    await seedLegacyStarters('u-pae-tr');

    const w1 = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'VCB', startAmount: 2_000_000, startDate: '2026-12-01' }),
      )
    ).wallet;
    const w2 = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Tiền mặt', startAmount: 500_000, startDate: '2026-12-01' }),
      )
    ).wallet;
    const w3 = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Momo', startAmount: 0, startDate: '2026-12-01' }),
      )
    ).wallet;

    const createRes = await createEntry(sid, {
      type: 'transfer',
      fromWalletId: w1.id,
      toWalletId: w2.id,
      amountSent: 300_000,
      date: '2026-12-23',
      note: 'Rút tiền',
    });
    expect(createRes.status).toBe(201);
    const { entries } = await json<EntriesResponse>(createRes);
    expect(entries).toHaveLength(2);
    const outLeg = entries.find((e) => e.type === 'transfer_out')!;

    let rows = await listActivity('u-pae-tr');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe('entry_added');
    expect(rows[0]!.transaction_id).toBe(outLeg.id);
    const addDetails = JSON.parse(rows[0]!.details_json) as PersonalActivityDetails;
    expect(addDetails.entry).toMatchObject({
      type: 'transfer_out',
      amount: 300_000,
      currency: 'VND',
      walletName: 'VCB',
      counterpartWalletName: 'Tiền mặt',
      note: 'Rút tiền',
    });

    // Editing the transfer logs one entry_edited
    const editRes = await patchEntry(outLeg.id, sid, {
      type: 'transfer',
      fromWalletId: w1.id,
      toWalletId: w3.id,
      amountSent: 350_000,
      date: '2026-12-23',
      note: 'Rút tiền',
    });
    expect(editRes.status).toBe(200);

    rows = await listActivity('u-pae-tr');
    expect(rows).toHaveLength(2);
    expect(rows[1]!.action).toBe('entry_edited');
    expect(rows[1]!.transaction_id).toBe(outLeg.id);
    const editDetails = JSON.parse(rows[1]!.details_json) as PersonalActivityDetails;
    expect(editDetails.entry).toMatchObject({
      walletName: 'VCB',
      counterpartWalletName: 'Momo',
      amount: 350_000,
    });
    expect(editDetails.changes).toEqual([
      {
        field: 'amount',
        from: formatMoneyCode(300_000, 'VND'),
        to: formatMoneyCode(350_000, 'VND'),
      },
      {
        field: 'counterpartWallet',
        from: 'Tiền mặt',
        to: 'Momo',
      },
    ]);
  });

  it('deleting logs entry_deleted with the snapshot', async () => {
    const sid = await memberSid('u-pae-del', 'DelUser');
    await switchOn('u-pae-del');
    await seedLegacyStarters('u-pae-del');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Tiền mặt', startAmount: 500_000, startDate: '2026-12-01' }),
      )
    ).wallet;
    const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'expense',
        walletId: wallet.id,
        amount: 75_000,
        categoryId: food.id,
        date: '2026-12-23',
        note: 'Bún chả',
        tags: ['trưa'],
      }),
    );
    const id = created.entries[0]!.id;

    const delRes = await deleteEntry(id, sid);
    expect(delRes.status).toBe(200);

    const rows = await listActivity('u-pae-del');
    expect(rows).toHaveLength(2);
    const delRow = rows[1]!;
    expect(delRow.action).toBe('entry_deleted');
    expect(delRow.origin).toBe('manual');
    expect(delRow.transaction_id).toBe(id);

    const details = JSON.parse(delRow.details_json) as PersonalActivityDetails;
    expect(details.entry).toMatchObject({
      type: 'expense',
      amount: 75_000,
      currency: 'VND',
      walletName: 'Tiền mặt',
      categoryName: 'Ăn uống',
      note: 'Bún chả',
      tags: ['trưa'],
    });
  });

  it('restoring logs entry_restored', async () => {
    const sid = await memberSid('u-pae-res', 'RestoreUser');
    await switchOn('u-pae-res');
    await seedLegacyStarters('u-pae-res');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, { name: 'Tiền mặt', startAmount: 500_000, startDate: '2026-12-01' }),
      )
    ).wallet;
    const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'expense',
        walletId: wallet.id,
        amount: 42_000,
        categoryId: food.id,
        date: '2026-12-23',
        note: 'Bánh mì',
      }),
    );
    const id = created.entries[0]!.id;

    const delRes = await deleteEntry(id, sid);
    expect(delRes.status).toBe(200);
    const deleted = await json<EntriesResponse>(delRes);

    const resRes = await restoreEntries(sid, { entries: deleted.entries });
    expect(resRes.status).toBe(200);

    const rows = await listActivity('u-pae-res');
    expect(rows).toHaveLength(3);
    const resRow = rows[2]!;
    expect(resRow.action).toBe('entry_restored');
    expect(resRow.origin).toBe('manual');
    expect(resRow.transaction_id).toBe(id);
    const details = JSON.parse(resRow.details_json) as PersonalActivityDetails;
    expect(details.entry).toMatchObject({
      amount: 42_000,
      walletName: 'Tiền mặt',
      categoryName: 'Ăn uống',
      note: 'Bánh mì',
    });
  });

  it('a failed write logs nothing', async () => {
    const sid = await memberSid('u-pae-fail', 'FailUser');
    await switchOn('u-pae-fail');
    await seedLegacyStarters('u-pae-fail');

    const cats = (await json<CategoriesResponse>(await getCategories(sid))).categories;
    const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    // Invalid wallet -> 404
    const badWallet = await createEntry(sid, {
      type: 'expense',
      walletId: 'no-such-wallet',
      amount: 50_000,
      categoryId: food.id,
      date: '2026-12-23',
    });
    expect(badWallet.status).toBe(404);

    // Oversell on investment wallet -> 422
    const invWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Chứng khoán',
          kind: 'investment',
          startAmount: 10_000_000,
          startDate: '2026-12-01',
        }),
      )
    ).wallet;
    const assetRes = await postJson('/api/me/personal/assets', sid, {
      name: 'VNM',
      unit: 'cp',
      groupName: 'Cổ phiếu',
      decimals: 0,
    });
    expect(assetRes.status).toBe(201);
    const assetId = (await json<{ asset: { id: string } }>(assetRes)).asset.id;

    const oversell = await createEntry(sid, {
      type: 'sell',
      walletId: invWallet.id,
      assetId,
      amount: 1_000_000,
      quantity: 10,
      date: '2026-12-23',
    });
    expect(oversell.status).toBe(422);

    const rows = await listActivity('u-pae-fail');
    expect(rows).toHaveLength(0);
  });

  it("another user's log is separate", async () => {
    const sidA = await memberSid('u-pae-a', 'UserA');
    const sidB = await memberSid('u-pae-b', 'UserB');
    await switchOn('u-pae-a');
    await switchOn('u-pae-b');
    await seedLegacyStarters('u-pae-a');
    await seedLegacyStarters('u-pae-b');

    const walletA = (
      await json<WalletDetailResponse>(
        await addWallet(sidA, { name: 'Ví A', startAmount: 500_000, startDate: '2026-12-01' }),
      )
    ).wallet;
    const catsA = (await json<CategoriesResponse>(await getCategories(sidA))).categories;
    const foodA = catsA.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

    const res = await createEntry(sidA, {
      type: 'expense',
      walletId: walletA.id,
      amount: 20_000,
      categoryId: foodA.id,
      date: '2026-12-23',
      note: 'Trà đá',
    });
    expect(res.status).toBe(201);

    expect(await listActivity('u-pae-a')).toHaveLength(1);
    expect(await listActivity('u-pae-b')).toHaveLength(0);
  });
});
