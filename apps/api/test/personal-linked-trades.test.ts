import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import { getDb } from '@cc/api-db/client';
import type {
  AssetView,
  EntriesResponse,
  HoldingsResponse,
  WalletDetailResponse,
  WalletDetailsResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const date = '2026-12-10';
const month = '2026-12';

const createAsset = (sid: string, body: unknown) =>
  postJson('/api/me/personal/assets', sid, body);

const createEntry = (sid: string, body: unknown) =>
  postJson('/api/me/personal/transactions', sid, body);

const patchWallet = (id: string, sid: string, body: unknown) =>
  postJson(`/api/me/personal/wallets/${encodeURIComponent(id)}`, sid, body, 'PATCH');

async function balanceOf(sid: string, walletId: string): Promise<number> {
  const res = await call('/api/me/personal/wallets', {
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

async function monthReport(sid: string) {
  const res = await call(`/api/me/personal/report?mode=month&month=${month}`, {
    headers: { Cookie: `sid=${sid}` },
  });
  expect(res.status).toBe(200);
  return json<Record<string, unknown>>(res);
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

describe('personal linked trades — direct buys and sales', () => {
  it('direct buy with cashWalletId creates buy + transfer legs and updates balances', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lt-1');

    const res = await createEntry(sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect(res.status).toBe(201);
    const { entries } = await json<EntriesResponse>(res);
    expect(entries.map((e) => e.type)).toEqual(['buy', 'transfer_out', 'transfer_in']);
    expect(entries[0]).toMatchObject({ walletId: gold, cashWalletId: bank });
    expect(entries[1]).toMatchObject({
      walletId: bank,
      counterpartWalletId: gold,
      excludeFromReports: true,
      note: null,
      tags: [],
      linkedEntry: { id: entries[0]!.id, walletId: gold, type: 'buy', assetId },
    });
    expect(entries[2]).toMatchObject({
      walletId: gold,
      counterpartWalletId: bank,
      transferId: entries[1]!.transferId,
      excludeFromReports: true,
      note: null,
      tags: [],
      linkedEntry: { id: entries[0]!.id, walletId: gold, type: 'buy', assetId },
    });
    expect(await balanceOf(sid, bank)).toBe(27_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);

    const legRows = await env.DB.prepare(
      'SELECT id, parent_tx_id, exclude_from_reports, source, note FROM personal_transactions WHERE parent_tx_id = ?',
    )
      .bind(entries[0]!.id)
      .all<{ id: string; parent_tx_id: string; exclude_from_reports: number; source: string; note: string | null }>();
    expect(legRows.results).toHaveLength(2);
    for (const row of legRows.results) {
      expect(row.exclude_from_reports).toBe(1);
      expect(row.source).toBe('manual');
      expect(row.note).toBeNull();
    }
  });

  it('direct sale with cashWalletId adds amount to bank and leaves gold cash unchanged', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lt-2');

    const buyRes = await createEntry(sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 200,
      amount: 20_000_000,
      date: '2026-12-05',
    });
    expect(buyRes.status).toBe(201);
    expect(await balanceOf(sid, bank)).toBe(22_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);

    const sellRes = await createEntry(sid, {
      type: 'sell',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 12_000_000,
      date,
    });
    expect(sellRes.status).toBe(201);
    const { entries } = await json<EntriesResponse>(sellRes);
    expect(entries.map((e) => e.type)).toEqual(['sell', 'transfer_out', 'transfer_in']);
    expect(entries[0]).toMatchObject({ walletId: gold, cashWalletId: bank });
    expect(entries[1]).toMatchObject({
      walletId: gold,
      counterpartWalletId: bank,
      linkedEntry: { id: entries[0]!.id, walletId: gold, type: 'sell', assetId },
    });
    expect(entries[2]).toMatchObject({
      walletId: bank,
      counterpartWalletId: gold,
      linkedEntry: { id: entries[0]!.id, walletId: gold, type: 'sell', assetId },
    });
    // Sale legs are 1ms after parent so replay sees sale cash before it leaves.
    expect(Date.parse(entries[1]!.createdAt)).toBe(Date.parse(entries[0]!.createdAt) + 1);
    expect(Date.parse(entries[2]!.createdAt)).toBe(Date.parse(entries[0]!.createdAt) + 1);

    expect(await balanceOf(sid, bank)).toBe(34_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
  });

  it('holding cost after a direct buy equals holding cost after the same buy from own cash', async () => {
    const direct = await setupFixture('u-lt-cost-direct', 42_500_000, 0);
    const own = await setupFixture('u-lt-cost-own', 0, 42_500_000);

    expect(
      (
        await createEntry(direct.sid, {
          type: 'buy',
          walletId: direct.gold,
          cashWalletId: direct.bank,
          assetId: direct.assetId,
          quantity: 100,
          amount: 15_000_000,
          date,
        })
      ).status,
    ).toBe(201);

    expect(
      (
        await createEntry(own.sid, {
          type: 'buy',
          walletId: own.gold,
          assetId: own.assetId,
          quantity: 100,
          amount: 15_000_000,
          date,
        })
      ).status,
    ).toBe(201);

    const directHolding = await holdingOf(direct.sid, direct.gold, direct.assetId);
    const ownHolding = await holdingOf(own.sid, own.gold, own.assetId);
    expect(directHolding).toBeDefined();
    expect(ownHolding).toBeDefined();
    expect(directHolding!.quantity).toBe(ownHolding!.quantity);
    expect(directHolding!.cost).toBe(ownHolding!.cost);
    expect(directHolding!.costVnd).toBe(ownHolding!.costVnd);
  });

  it('month report is identical before and after a direct buy and direct sale', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lt-report');
    const before = await monthReport(sid);

    expect(
      (
        await createEntry(sid, {
          type: 'buy',
          walletId: gold,
          cashWalletId: bank,
          assetId,
          quantity: 100,
          amount: 15_000_000,
          date,
        })
      ).status,
    ).toBe(201);
    expect(await monthReport(sid)).toEqual(before);

    expect(
      (
        await createEntry(sid, {
          type: 'sell',
          walletId: gold,
          cashWalletId: bank,
          assetId,
          quantity: 50,
          amount: 8_000_000,
          date: '2026-12-12',
        })
      ).status,
    ).toBe(201);
    expect(await monthReport(sid)).toEqual(before);
  });

  it('retrying the same requestId creates one buy', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lt-idem');
    const payload = {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
      requestId: 'req-buy-1',
    };

    const res1 = await createEntry(sid, payload);
    const res2 = await createEntry(sid, payload);
    expect(res1.status).toBe(201);
    expect(res2.status).toBe(201);

    const body1 = await json<EntriesResponse>(res1);
    const body2 = await json<EntriesResponse>(res2);
    expect(body2).toEqual(body1);

    const countRow = await env.DB.prepare(
      'SELECT count(*) AS n FROM personal_transactions WHERE user_id = ?',
    )
      .bind('u-lt-idem')
      .first<{ n: number }>();
    expect(countRow?.n).toBe(3);
    expect(await balanceOf(sid, bank)).toBe(27_500_000);
    expect(await balanceOf(sid, gold)).toBe(0);
  });

  it('refuses USD cashWalletId for VND wallet, archived cashWalletId, and another user wallet with no rows written; same walletId treated as null', async () => {
    const { sid, gold, assetId } = await setupFixture('u-lt-val');

    const usdWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'USD Bank',
          currency: 'USD',
          kind: 'everyday',
          startAmount: 10000,
          startDate: '2026-12-01',
          startCostVnd: 2_500_000,
        }),
      )
    ).wallet.id;

    const archivedWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Old Bank',
          currency: 'VND',
          kind: 'everyday',
          startAmount: 20_000_000,
          startDate: '2026-12-01',
        }),
      )
    ).wallet.id;
    await patchWallet(archivedWallet, sid, { archived: true });

    const otherSid = await memberSid('u-lt-other', 'u-lt-other');
    await switchOn('u-lt-other', 1);
    const otherWallet = (
      await json<WalletDetailResponse>(
        await addWallet(otherSid, {
          name: 'Other Bank',
          currency: 'VND',
          kind: 'everyday',
          startAmount: 20_000_000,
          startDate: '2026-12-01',
        }),
      )
    ).wallet.id;

    const usdRes = await createEntry(sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: usdWallet,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect(usdRes.status).toBe(422);

    const archivedRes = await createEntry(sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: archivedWallet,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect(archivedRes.status).toBe(422);

    const otherRes = await createEntry(sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: otherWallet,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect([404, 422]).toContain(otherRes.status);

    const countBefore = await env.DB.prepare(
      'SELECT count(*) AS n FROM personal_transactions WHERE user_id = ?',
    )
      .bind('u-lt-val')
      .first<{ n: number }>();
    expect(countBefore?.n).toBe(0);

    // cashWalletId equal to walletId is treated as null (own cash, 1 row).
    const sameRes = await createEntry(sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: gold,
      assetId,
      quantity: 100,
      amount: 5_000_000,
      date,
    });
    expect(sameRes.status).toBe(201);
    const { entries } = await json<EntriesResponse>(sameRes);
    expect(entries).toHaveLength(1);
    expect('cashWalletId' in entries[0]!).toBe(false);
    expect(await balanceOf(sid, gold)).toBe(-5_000_000);
  });

  it('blocks direct buy with 409 when it would eat into reserved cash in bank, and allows overdraft when unreserved', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lt-res', 10_000_000, 0);

    const { reservation } = await json<{ reservation: { id: string } }>(
      await postJson('/api/me/personal/reservations', sid, { name: 'Emergency', requestId: 'res-1' }),
    );
    expect(
      (
        await postJson(`/api/me/personal/reservations/${reservation.id}/movements`, sid, {
          kind: 'reserve',
          walletId: bank,
          amount: 9_000_000,
          date,
          requestId: 'res-move-1',
        })
      ).status,
    ).toBe(200);

    const blocked = await createEntry(sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 5_000_000,
      date,
    });
    expect(blocked.status).toBe(409);

    const countRow = await env.DB.prepare(
      'SELECT count(*) AS n FROM personal_transactions WHERE user_id = ?',
    )
      .bind('u-lt-res')
      .first<{ n: number }>();
    expect(countRow?.n).toBe(0);
    expect(await balanceOf(sid, bank)).toBe(10_000_000);

    // Without reservations, a buy larger than bank's cash succeeds.
    const unres = await setupFixture('u-lt-unres', 10_000_000, 0);
    const allowed = await createEntry(unres.sid, {
      type: 'buy',
      walletId: unres.gold,
      cashWalletId: unres.bank,
      assetId: unres.assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect(allowed.status).toBe(201);
    expect(await balanceOf(unres.sid, unres.bank)).toBe(-5_000_000);
    expect(await balanceOf(unres.sid, unres.gold)).toBe(0);
  });

  it('without cashWalletId, response has one row and no new fields', async () => {
    const { sid, gold, assetId } = await setupFixture('u-lt-plain', 42_500_000, 20_000_000);

    const res = await createEntry(sid, {
      type: 'buy',
      walletId: gold,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date,
    });
    expect(res.status).toBe(201);
    const { entries } = await json<EntriesResponse>(res);
    expect(entries).toHaveLength(1);
    expect('cashWalletId' in entries[0]!).toBe(false);
    expect('linkedEntry' in entries[0]!).toBe(false);
    expect(await balanceOf(sid, gold)).toBe(5_000_000);
  });

  it('linkedMove helpers load, update in place, remove, and guard linked legs', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-lt-helpers');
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

    const { entries } = await json<EntriesResponse>(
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

    const { loadLinkedMove, linkedMoveStmts, assertNotLinkedLeg } = await import(
      '../src/personal/linkedMove'
    );
    const { commitPersonalWrite } = await import('@cc/api-db/personalSync');
    const { loadWalletsMap } = await import('../src/personal/entryWrite');

    const db = getDb(env);
    const loaded = await loadLinkedMove(db, 'u-lt-helpers', entries[0]!.id);
    expect(loaded).toEqual({
      transferId: entries[1]!.transferId,
      outId: entries[1]!.id,
      inId: entries[2]!.id,
      outWalletId: bank,
      inWalletId: gold,
      amount: 15_000_000,
    });

    await expect(assertNotLinkedLeg(db, 'u-lt-helpers', entries[1]!.id)).rejects.toMatchObject({
      code: 'CONFLICT',
      status: 409,
    });
    await expect(assertNotLinkedLeg(db, 'u-lt-helpers', entries[0]!.id)).resolves.toBeUndefined();

    // Update in place: change payer to momo and amount to 14_000_000, keeping leg ids.
    const wallets = await loadWalletsMap(db, 'u-lt-helpers', [gold, momo]);
    const now = '2026-12-11T00:00:00.000Z';
    await commitPersonalWrite(db, 'u-lt-helpers', (v) =>
      linkedMoveStmts(
        db,
        'u-lt-helpers',
        loaded,
        {
          parentId: entries[0]!.id,
          parentCreatedAt: entries[0]!.createdAt,
          direction: 'to_parent',
          parentWallet: wallets.get(gold)!,
          cashWallet: wallets.get(momo)!,
          amount: 14_000_000,
          date: '2026-12-11',
          time: null,
        },
        v,
        now,
      ),
    );

    const updated = await loadLinkedMove(db, 'u-lt-helpers', entries[0]!.id);
    expect(updated).toEqual({
      transferId: loaded!.transferId,
      outId: loaded!.outId,
      inId: loaded!.inId,
      outWalletId: momo,
      inWalletId: gold,
      amount: 14_000_000,
    });
    expect(await balanceOf(sid, bank)).toBe(42_500_000);
    expect(await balanceOf(sid, momo)).toBe(16_000_000);

    // Remove legs.
    await commitPersonalWrite(db, 'u-lt-helpers', (v) =>
      linkedMoveStmts(db, 'u-lt-helpers', updated, null, v, '2026-12-12T00:00:00.000Z'),
    );
    expect(await loadLinkedMove(db, 'u-lt-helpers', entries[0]!.id)).toBeNull();
    expect(await balanceOf(sid, momo)).toBe(30_000_000);
    expect(await balanceOf(sid, gold)).toBe(-15_000_000);
  });
});
