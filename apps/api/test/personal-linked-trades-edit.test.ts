import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AssetView,
  EntriesResponse,
  EntryView,
  HoldingsResponse,
  WalletDetailResponse,
  WalletDetailsResponse,
} from '@cc/core';
import type { ReservationsResponse } from '@cc/core-loans';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const date = '2026-12-10';

const createAsset = (sid: string, body: unknown) =>
  postJson('/api/me/personal/assets', sid, body);

const createEntry = (sid: string, body: unknown) =>
  postJson('/api/me/personal/transactions', sid, body);

const getEntry = (sid: string, id: string) =>
  call(`/api/me/personal/transactions/${encodeURIComponent(id)}`, {
    headers: { Cookie: `sid=${sid}` },
  });

const patchEntry = (sid: string, id: string, body: unknown) =>
  postJson(`/api/me/personal/transactions/${encodeURIComponent(id)}`, sid, body, 'PATCH');

const deleteEntry = (sid: string, id: string) =>
  call(`/api/me/personal/transactions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Cookie: `sid=${sid}` },
  });

const restoreEntries = (sid: string, entries: EntryView[]) =>
  postJson('/api/me/personal/transactions/restore', sid, { entries });

const patchWallet = (id: string, sid: string, body: unknown) =>
  postJson(`/api/me/personal/wallets/${encodeURIComponent(id)}`, sid, body, 'PATCH');

async function balanceOf(sid: string, walletId: string): Promise<number> {
  const res = await call('/api/me/personal/wallets?includeArchived=1', {
    headers: { Cookie: `sid=${sid}` },
  });
  expect(res.status).toBe(200);
  const { wallets } = await json<WalletDetailsResponse>(res);
  const wallet = wallets.find((w) => w.id === walletId);
  expect(wallet).toBeDefined();
  return wallet!.balance;
}

async function holdingOf(sid: string, walletId: string, assetId: string) {
  const res = await call('/api/me/personal/holdings', {
    headers: { Cookie: `sid=${sid}` },
  });
  expect(res.status).toBe(200);
  const { holdings } = await json<HoldingsResponse>(res);
  return holdings.find((h) => h.walletId === walletId && h.assetId === assetId);
}

async function walletReservationTotals(sid: string, walletId: string) {
  const res = await call('/api/me/personal/reservations', {
    headers: { Cookie: `sid=${sid}` },
  });
  expect(res.status).toBe(200);
  const body = await json<ReservationsResponse>(res);
  return body.wallets.find((w) => w.walletId === walletId);
}

async function countUserTransactions(userId: string): Promise<number> {
  const row = await env.DB.prepare(
    'SELECT count(*) AS n FROM personal_transactions WHERE user_id = ?',
  )
    .bind(userId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

async function setupFixture(userId: string, bankStart = 42_500_000, goldStart = 0) {
  const sid = await memberSid(userId, userId);
  await switchOn(userId, 1);

  const bank = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Techcombank',
        currency: 'VND',
        kind: 'everyday',
        startAmount: bankStart,
        startDate: '2026-12-01',
      }),
    )
  ).wallet.id;

  const gold = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Vàng',
        currency: 'VND',
        kind: 'investment',
        startAmount: goldStart,
        startDate: '2026-12-01',
      }),
    )
  ).wallet.id;

  const assetId = (
    await json<{ asset: AssetView }>(
      await createAsset(sid, {
        name: 'Vàng nhẫn',
        unit: 'chỉ',
        groupName: 'Gold',
        decimals: 2,
      }),
    )
  ).asset.id;

  return { sid, bank, gold, assetId };
}

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_reservation_movements').run();
  await env.DB.prepare('DELETE FROM personal_reservation_holdings').run();
  await env.DB.prepare('DELETE FROM personal_reservations').run();
  await env.DB.prepare('DELETE FROM personal_write_receipts').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_assets').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('personal linked trades — edit, delete and restore together', () => {
  it('changing amount updates both legs in place and keeps their ids', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lte-amt');

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'buy',
        walletId: gold,
        cashWalletId: bank,
        assetId,
        quantity: 100,
        amount: 15_000_000,
        date,
      }),
    );
    const [parent, outLeg, inLeg] = created.entries;

    const editRes = await patchEntry(sid, parent!.id, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 14_000_000,
      date,
    });
    expect(editRes.status).toBe(200);
    const { entries } = await json<EntriesResponse>(editRes);
    expect(entries.map((e) => e.type)).toEqual(['buy', 'transfer_out', 'transfer_in']);
    expect(entries[0]).toMatchObject({
      id: parent!.id,
      walletId: gold,
      amount: 14_000_000,
      cashWalletId: bank,
    });
    expect(entries[1]).toMatchObject({
      id: outLeg!.id,
      transferId: outLeg!.transferId,
      walletId: bank,
      counterpartWalletId: gold,
      amount: 14_000_000,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'buy', assetId },
    });
    expect(entries[2]).toMatchObject({
      id: inLeg!.id,
      transferId: inLeg!.transferId,
      walletId: gold,
      counterpartWalletId: bank,
      amount: 14_000_000,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'buy', assetId },
    });

    expect(await balanceOf(sid, bank)).toBe(28_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    const h = await holdingOf(sid, gold, assetId);
    expect(h).toMatchObject({ quantity: 100, cost: 14_000_000 });
  });

  it('a date-only edit without cashWalletId keeps the payer and moves legs to the new date', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lte-date');

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'buy',
        walletId: gold,
        cashWalletId: bank,
        assetId,
        quantity: 100,
        amount: 15_000_000,
        date,
      }),
    );
    const [parent, outLeg, inLeg] = created.entries;

    const editRes = await patchEntry(sid, parent!.id, {
      type: 'buy',
      walletId: gold,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date: '2026-12-15',
    });
    expect(editRes.status).toBe(200);
    const { entries } = await json<EntriesResponse>(editRes);
    expect(entries.map((e) => e.type)).toEqual(['buy', 'transfer_out', 'transfer_in']);
    expect(entries[0]).toMatchObject({ id: parent!.id, date: '2026-12-15', cashWalletId: bank });
    expect(entries[1]).toMatchObject({ id: outLeg!.id, date: '2026-12-15', walletId: bank });
    expect(entries[2]).toMatchObject({ id: inLeg!.id, date: '2026-12-15', walletId: gold });

    expect(await balanceOf(sid, bank)).toBe(27_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    const h = await holdingOf(sid, gold, assetId);
    expect(h).toMatchObject({ quantity: 100, cost: 15_000_000 });
  });

  it('cashWalletId null removes legs, setting it on an ordinary buy adds legs, and changing it moves money', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lte-payer');
    const momo = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'MoMo',
          currency: 'VND',
          kind: 'everyday',
          startAmount: 30_000_000,
          startDate: '2026-12-01',
        }),
      )
    ).wallet.id;

    // 1. Start with direct buy from bank
    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'buy',
        walletId: gold,
        cashWalletId: bank,
        assetId,
        quantity: 100,
        amount: 15_000_000,
        date,
      }),
    );
    const [parent, origOut, origIn] = created.entries;
    expect(await countUserTransactions('u-lte-payer')).toBe(3);

    // 2. Change payer to momo -> moves money and keeps leg ids
    const toMomo = await patchEntry(sid, parent!.id, {
      type: 'buy',
      walletId: gold,
      cashWalletId: momo,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect(toMomo.status).toBe(200);
    const momoBody = await json<EntriesResponse>(toMomo);
    expect(momoBody.entries).toHaveLength(3);
    expect(momoBody.entries[0]).toMatchObject({ cashWalletId: momo });
    expect(momoBody.entries[1]).toMatchObject({ id: origOut!.id, walletId: momo });
    expect(momoBody.entries[2]).toMatchObject({ id: origIn!.id, walletId: gold });
    expect(await balanceOf(sid, bank)).toBe(42_500_000);
    expect(await balanceOf(sid, momo)).toBe(15_000_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    expect(await holdingOf(sid, gold, assetId)).toMatchObject({ quantity: 100, cost: 15_000_000 });

    // 3. Set cashWalletId: null -> removes legs, gold cash becomes -15_000_000
    const toOwn = await patchEntry(sid, parent!.id, {
      type: 'buy',
      walletId: gold,
      cashWalletId: null,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect(toOwn.status).toBe(200);
    const ownBody = await json<EntriesResponse>(toOwn);
    expect(ownBody.entries).toHaveLength(1);
    expect('cashWalletId' in ownBody.entries[0]!).toBe(false);
    expect('linkedEntry' in ownBody.entries[0]!).toBe(false);
    expect(await countUserTransactions('u-lte-payer')).toBe(1);
    expect(await balanceOf(sid, momo)).toBe(30_000_000);
    expect(await balanceOf(sid, gold)).toBe(-15_000_000);
    expect(await holdingOf(sid, gold, assetId)).toMatchObject({ quantity: 100, cost: 15_000_000 });

    // 4. Setting cashWalletId on the now-ordinary buy adds legs back
    const toBank = await patchEntry(sid, parent!.id, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect(toBank.status).toBe(200);
    const bankBody = await json<EntriesResponse>(toBank);
    expect(bankBody.entries.map((e) => e.type)).toEqual(['buy', 'transfer_out', 'transfer_in']);
    expect(bankBody.entries[0]).toMatchObject({ cashWalletId: bank });
    expect(bankBody.entries[1]).toMatchObject({
      walletId: bank,
      counterpartWalletId: gold,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'buy', assetId },
    });
    expect(await countUserTransactions('u-lte-payer')).toBe(3);
    expect(await balanceOf(sid, bank)).toBe(27_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    expect(await holdingOf(sid, gold, assetId)).toMatchObject({ quantity: 100, cost: 15_000_000 });
  });

  it('turning a buy into a sale reverses the money', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lte-flip', 42_500_000, 30_000_000);

    // Hold 2 units first from gold's own cash
    expect(
      (
        await createEntry(sid, {
          type: 'buy',
          walletId: gold,
          assetId,
          quantity: 200,
          amount: 30_000_000,
          date: '2026-12-05',
        })
      ).status,
    ).toBe(201);
    expect(await balanceOf(sid, bank)).toBe(42_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);

    // Create a 1-unit direct buy paid from bank
    const buyBody = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'buy',
        walletId: gold,
        cashWalletId: bank,
        assetId,
        quantity: 100,
        amount: 15_000_000,
        date,
      }),
    );
    const [parent, outLeg, inLeg] = buyBody.entries;
    expect(await balanceOf(sid, bank)).toBe(27_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    expect(await holdingOf(sid, gold, assetId)).toMatchObject({ quantity: 300 });

    // Edit that buy into a sell (keeping cashWalletId: bank)
    const editRes = await patchEntry(sid, parent!.id, {
      type: 'sell',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect(editRes.status).toBe(200);
    const sellBody = await json<EntriesResponse>(editRes);
    expect(sellBody.entries.map((e) => e.type)).toEqual(['sell', 'transfer_out', 'transfer_in']);
    expect(sellBody.entries[0]).toMatchObject({ id: parent!.id, cashWalletId: bank });
    expect(sellBody.entries[1]).toMatchObject({
      id: outLeg!.id,
      walletId: gold,
      counterpartWalletId: bank,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'sell', assetId },
    });
    expect(sellBody.entries[2]).toMatchObject({
      id: inLeg!.id,
      walletId: bank,
      counterpartWalletId: gold,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'sell', assetId },
    });
    expect(Date.parse(sellBody.entries[1]!.createdAt)).toBe(
      Date.parse(sellBody.entries[0]!.createdAt) + 1,
    );

    // Bank ends 15_000_000 above its starting balance (42_500_000 + 15_000_000)
    expect(await balanceOf(sid, bank)).toBe(57_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    expect(await holdingOf(sid, gold, assetId)).toMatchObject({ quantity: 100 });
  });

  it('deleting parent removes 3 rows and restores balances; restoring returns exact same ids, balances and cashWalletId', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lte-del');

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'buy',
        walletId: gold,
        cashWalletId: bank,
        assetId,
        quantity: 100,
        amount: 15_000_000,
        date,
        note: 'Ring',
      }),
    );
    const [parent, outLeg, inLeg] = created.entries;
    expect(await balanceOf(sid, bank)).toBe(27_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);

    const delRes = await deleteEntry(sid, parent!.id);
    expect(delRes.status).toBe(200);
    const deleted = await json<EntriesResponse>(delRes);
    expect(deleted.entries.map((e) => e.type)).toEqual(['buy', 'transfer_out', 'transfer_in']);
    expect(deleted.entries.map((e) => e.id)).toEqual([parent!.id, outLeg!.id, inLeg!.id]);
    expect(deleted.entries[0]).toMatchObject({
      walletId: gold,
      cashWalletId: bank,
      counterpartWalletId: null,
    });
    expect(deleted.entries[1]).toMatchObject({
      walletId: bank,
      counterpartWalletId: gold,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'buy', assetId },
    });
    expect(deleted.entries[2]).toMatchObject({
      walletId: gold,
      counterpartWalletId: bank,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'buy', assetId },
    });

    expect(await countUserTransactions('u-lte-del')).toBe(0);
    expect(await balanceOf(sid, bank)).toBe(42_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    expect(await holdingOf(sid, gold, assetId)).toBeUndefined();

    // Restore using the exact entries returned by DELETE
    const restoreRes = await restoreEntries(sid, deleted.entries);
    expect(restoreRes.status).toBe(200);
    const restored = await json<EntriesResponse>(restoreRes);
    expect(restored.entries.map((e) => e.type)).toEqual(['buy', 'transfer_out', 'transfer_in']);
    expect(restored.entries.map((e) => e.id)).toEqual([parent!.id, outLeg!.id, inLeg!.id]);
    expect(restored.entries[0]).toMatchObject({ cashWalletId: bank });
    expect(restored.entries[1]).toMatchObject({
      walletId: bank,
      counterpartWalletId: gold,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'buy', assetId },
    });
    expect(restored.entries[2]).toMatchObject({
      walletId: gold,
      counterpartWalletId: bank,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'buy', assetId },
    });

    expect(await countUserTransactions('u-lte-del')).toBe(3);
    expect(await balanceOf(sid, bank)).toBe(27_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    expect(await holdingOf(sid, gold, assetId)).toMatchObject({ quantity: 100, cost: 15_000_000 });
  });

  it('deleting and GET work after the payer was archived', async () => {
    const { sid, gold, assetId } = await setupFixture('u-lte-arch');
    // Use a non-default everyday wallet as the payer so it can be archived later.
    const payer = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Old Bank',
          currency: 'VND',
          kind: 'everyday',
          startAmount: 42_500_000,
          startDate: '2026-12-01',
        }),
      )
    ).wallet.id;

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'buy',
        walletId: gold,
        cashWalletId: payer,
        assetId,
        quantity: 100,
        amount: 15_000_000,
        date,
      }),
    );
    const [parent, outLeg] = created.entries;
    expect((await patchWallet(payer, sid, { archived: true })).status).toBe(200);

    // GET of parent still works and carries cashWalletId
    const getParentRes = await getEntry(sid, parent!.id);
    expect(getParentRes.status).toBe(200);
    const getParentBody = await json<{ entry: EntryView }>(getParentRes);
    expect(getParentBody.entry).toMatchObject({
      id: parent!.id,
      walletId: gold,
      cashWalletId: payer,
    });
    expect('linkedEntry' in getParentBody.entry).toBe(false);

    // GET of leg still works and carries linkedEntry
    const getLegRes = await getEntry(sid, outLeg!.id);
    expect(getLegRes.status).toBe(200);
    const getLegBody = await json<{ entry: EntryView }>(getLegRes);
    expect(getLegBody.entry).toMatchObject({
      id: outLeg!.id,
      walletId: payer,
      counterpartWalletId: gold,
      linkedEntry: { id: parent!.id, walletId: gold, type: 'buy', assetId },
    });
    expect('cashWalletId' in getLegBody.entry).toBe(false);

    // Date-only edit without changing payer also works when payer is archived
    const editRes = await patchEntry(sid, parent!.id, {
      type: 'buy',
      walletId: gold,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date: '2026-12-12',
    });
    expect(editRes.status).toBe(200);

    // DELETE succeeds and restores archived wallet balance
    const delRes = await deleteEntry(sid, parent!.id);
    expect(delRes.status).toBe(200);
    expect(await countUserTransactions('u-lte-arch')).toBe(0);
    expect(await balanceOf(sid, payer)).toBe(42_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    expect(await holdingOf(sid, gold, assetId)).toBeUndefined();
  });

  it('an ordinary trade in an archived investment wallet still cannot be edited', async () => {
    const { sid, gold, assetId } = await setupFixture('u-lte-arch-own', 0, 20_000_000);
    const body = { type: 'buy', walletId: gold, assetId, quantity: 100, amount: 10_000_000, date };
    const created = await json<EntriesResponse>(await createEntry(sid, body));
    expect((await patchWallet(gold, sid, { archived: true })).status).toBe(200);
    const res = await patchEntry(sid, created.entries[0]!.id, { ...body, date: '2026-12-12' });
    expect(res.status).toBe(422);
  });

  it('PATCH or DELETE on a leg returns 409; restoring legs without their parent returns 422', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lte-guard');

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'buy',
        walletId: gold,
        cashWalletId: bank,
        assetId,
        quantity: 100,
        amount: 15_000_000,
        date,
      }),
    );
    const [parent, outLeg, inLeg] = created.entries;

    const patchLeg = await patchEntry(sid, outLeg!.id, {
      type: 'transfer',
      fromWalletId: bank,
      toWalletId: gold,
      amountSent: 15_000_000,
      date,
    });
    expect(patchLeg.status).toBe(409);

    const delLeg = await deleteEntry(sid, outLeg!.id);
    expect(delLeg.status).toBe(409);
    expect(await countUserTransactions('u-lte-guard')).toBe(3);

    // Delete parent, then attempt to restore only the two legs without their parent
    const deleted = await json<EntriesResponse>(await deleteEntry(sid, parent!.id));
    expect(await countUserTransactions('u-lte-guard')).toBe(0);

    const badRestore = await restoreEntries(sid, [deleted.entries[1]!, deleted.entries[2]!]);
    expect(badRestore.status).toBe(422);
    expect(await countUserTransactions('u-lte-guard')).toBe(0);

    // Also reject 3-item restore if a leg's linkedEntry.id does not match parent.id
    const mismatchedRestore = await restoreEntries(sid, [
      deleted.entries[0]!,
      {
        ...deleted.entries[1]!,
        linkedEntry: { ...deleted.entries[1]!.linkedEntry!, id: 'wrong-parent-id' },
      },
      deleted.entries[2]!,
    ]);
    expect(mismatchedRestore.status).toBe(422);
    expect(await countUserTransactions('u-lte-guard')).toBe(0);

    // Ensure outLeg/inLeg references stay clean
    expect(inLeg!.id).toBe(deleted.entries[2]!.id);
  });

  it('with a reservation on bank, delete then restore leaves reservation totals unchanged', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lte-res', 20_000_000, 0);

    const { reservation } = await json<{ reservation: { id: string } }>(
      await postJson('/api/me/personal/reservations', sid, { name: 'Emergency', requestId: 'res-1' }),
    );
    expect(
      (
        await postJson(`/api/me/personal/reservations/${reservation.id}/movements`, sid, {
          kind: 'reserve',
          walletId: bank,
          amount: 5_000_000,
          date,
          requestId: 'res-move-1',
        })
      ).status,
    ).toBe(200);

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'buy',
        walletId: gold,
        cashWalletId: bank,
        assetId,
        quantity: 100,
        amount: 10_000_000,
        date,
      }),
    );
    const [parent] = created.entries;

    const beforeDelete = await walletReservationTotals(sid, bank);
    expect(beforeDelete).toMatchObject({
      liquidMinor: 10_000_000,
      reservedMinor: 5_000_000,
      availableMinor: 5_000_000,
    });

    // Editing to an amount that would eat into reserved cash returns 409
    const blockedEdit = await patchEntry(sid, parent!.id, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 16_000_000,
      date,
    });
    expect(blockedEdit.status).toBe(409);

    // Delete restores available cash
    const deleted = await json<EntriesResponse>(await deleteEntry(sid, parent!.id));
    const afterDelete = await walletReservationTotals(sid, bank);
    expect(afterDelete).toMatchObject({
      liquidMinor: 20_000_000,
      reservedMinor: 5_000_000,
      availableMinor: 15_000_000,
    });

    // Restore brings reservation totals back to beforeDelete
    const restoreRes = await restoreEntries(sid, deleted.entries);
    expect(restoreRes.status).toBe(200);
    const afterRestore = await walletReservationTotals(sid, bank);
    expect(afterRestore).toEqual(beforeDelete);
    expect(await balanceOf(sid, bank)).toBe(10_000_000);
    expect(await balanceOf(sid, gold)).toBe(0);
    expect(await holdingOf(sid, gold, assetId)).toMatchObject({ quantity: 100, cost: 10_000_000 });
  });

  it('ordinary entries omit cashWalletId and linkedEntry in GET, PATCH, DELETE and restore', async () => {
    const { sid, gold, assetId } = await setupFixture('u-lte-ord', 42_500_000, 30_000_000);

    const created = await json<EntriesResponse>(
      await createEntry(sid, {
        type: 'buy',
        walletId: gold,
        assetId,
        quantity: 100,
        amount: 10_000_000,
        date,
      }),
    );
    const parent = created.entries[0]!;

    const got = await json<{ entry: EntryView }>(await getEntry(sid, parent.id));
    expect('cashWalletId' in got.entry).toBe(false);
    expect('linkedEntry' in got.entry).toBe(false);

    const edited = await json<EntriesResponse>(
      await patchEntry(sid, parent.id, {
        type: 'buy',
        walletId: gold,
        assetId,
        quantity: 100,
        amount: 11_000_000,
        date,
      }),
    );
    expect(edited.entries).toHaveLength(1);
    expect('cashWalletId' in edited.entries[0]!).toBe(false);
    expect('linkedEntry' in edited.entries[0]!).toBe(false);

    const deleted = await json<EntriesResponse>(await deleteEntry(sid, parent.id));
    expect(deleted.entries).toHaveLength(1);
    expect('cashWalletId' in deleted.entries[0]!).toBe(false);
    expect('linkedEntry' in deleted.entries[0]!).toBe(false);

    const restored = await json<EntriesResponse>(await restoreEntries(sid, deleted.entries));
    expect(restored.entries).toHaveLength(1);
    expect('cashWalletId' in restored.entries[0]!).toBe(false);
    expect('linkedEntry' in restored.entries[0]!).toBe(false);
  });
});
