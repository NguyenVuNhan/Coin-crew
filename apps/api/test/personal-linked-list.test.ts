import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import {
  listFromCopy,
  type AssetView,
  type CategoriesResponse,
  type CategoryView,
  type EntriesResponse,
  type ListResponse,
  type SyncResponse,
  type TagView,
  type WalletDetailResponse,
  type WalletDetailsResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const TODAY = '2026-12-20';
const MONTH = '2026-12';
const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

afterEach(async () => {
  for (const t of [
    'personal_write_receipts',
    'personal_sync_deletions',
    'personal_sync_state',
    'personal_transaction_fx',
    'personal_transaction_tags',
    'personal_transactions',
    'personal_tags',
    'personal_assets',
    'personal_categories',
    'personal_wallet_settings',
    'personal_wallets',
  ]) {
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  }
});

async function fullSync(sid: string): Promise<SyncResponse> {
  const first = await json<SyncResponse>(await call('/api/me/personal/sync', as(sid)));
  let cursor = first.cursor;
  while (cursor) {
    const next = await json<SyncResponse>(
      await call(
        `/api/me/personal/sync?cursorV=${cursor.v}&cursorId=${encodeURIComponent(cursor.id)}`,
        as(sid),
      ),
    );
    first.entries.push(...next.entries);
    cursor = next.cursor;
  }
  return first;
}

async function setupFixture(userId: string) {
  const sid = await memberSid(userId, userId);
  await switchOn(userId, 1);

  const bank = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Techcombank',
        currency: 'VND',
        kind: 'everyday',
        startAmount: 42_500_000,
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
        startAmount: 0,
        startDate: '2026-12-01',
      }),
    )
  ).wallet.id;

  const tk = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Tiết kiệm',
        currency: 'VND',
        kind: 'saving',
        startAmount: 0,
        startDate: '2026-12-01',
      }),
    )
  ).wallet.id;

  const assetId = (
    await json<{ asset: AssetView }>(
      await postJson('/api/me/personal/assets', sid, {
        name: 'Vàng nhẫn',
        unit: 'chỉ',
        groupName: 'Gold',
        decimals: 2,
      }),
    )
  ).asset.id;

  const categories = (
    await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
  ).categories;
  const expenseCatId = categories.find((c) => c.type === 'expense')!.id;

  return { sid, bank, gold, tk, assetId, expenseCatId };
}

describe('linked movements in list and saved copy', () => {
  it('agrees between server list and listFromCopy for buy, sale and ordinary entries', async () => {
    const { sid, bank, gold, assetId, expenseCatId } = await setupFixture('u-linked-list-1');

    // Ordinary expense to check totals and absence of new fields
    const expRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: bank,
      amount: 100_000,
      categoryId: expenseCatId,
      date: '2026-12-09',
      note: 'Cà phê',
      tags: ['daily'],
    });
    expect(expRes.status).toBe(201);

    // Direct buy paid from bank
    const buyRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 200,
      amount: 15_000_000,
      date: '2026-12-10',
      note: 'Mua vàng',
      tags: ['gold'],
    });
    expect(buyRes.status).toBe(201);
    const buyEntry = (await json<EntriesResponse>(buyRes)).entries[0]!;

    // Direct sale paid to bank
    const sellRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'sell',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 8_000_000,
      date: '2026-12-11',
      note: 'Bán vàng',
    });
    expect(sellRes.status).toBe(201);
    const sellEntry = (await json<EntriesResponse>(sellRes)).entries[0]!;

    const sync = await fullSync(sid);
    const wallets = (
      await json<WalletDetailsResponse>(await call('/api/me/personal/wallets', as(sid)))
    ).wallets;
    const categories: CategoryView[] = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const tags = (await json<{ tags: TagView[] }>(await call('/api/me/personal/tags', as(sid)))).tags;
    const rows = { entries: sync.entries, ledger: sync.ledger?.rows ?? [] };

    const queries: Record<string, string>[] = [
      { month: MONTH },
      { month: MONTH, walletId: bank },
      { month: MONTH, walletId: gold },
      { month: MONTH, type: 'transfer' },
      { month: MONTH, walletId: bank, type: 'transfer' },
    ];

    for (const q of queries) {
      const server = await json<ListResponse>(
        await call(`/api/me/personal/transactions?${new URLSearchParams(q).toString()}`, as(sid)),
      );
      const copy = listFromCopy(rows, q, { wallets, categories, tags }, TODAY);
      expect(copy, JSON.stringify(q)).toEqual(server.rows);
    }

    // Verify exact shapes for each of the four key queries
    const allRes = await json<ListResponse>(
      await call(`/api/me/personal/transactions?month=${MONTH}`, as(sid)),
    );
    expect(allRes.rows.map((r) => (r.kind === 'entry' ? r.entry.type : r.kind))).toEqual([
      'sell',
      'buy',
      'expense',
    ]);
    expect(allRes.totals).toEqual([{ currency: 'VND', spent: 100_000, income: 0 }]);
    const allSell = allRes.rows[0]!.kind === 'entry' ? allRes.rows[0]!.entry : null;
    const allBuy = allRes.rows[1]!.kind === 'entry' ? allRes.rows[1]!.entry : null;
    const allExp = allRes.rows[2]!.kind === 'entry' ? allRes.rows[2]!.entry : null;
    expect(allSell?.cashWalletId).toBe(bank);
    expect(allBuy?.cashWalletId).toBe(bank);
    expect(allExp).not.toBeNull();
    expect('cashWalletId' in allExp!).toBe(false);
    expect('linkedEntry' in allExp!).toBe(false);

    const bankRes = await json<ListResponse>(
      await call(`/api/me/personal/transactions?month=${MONTH}&walletId=${bank}`, as(sid)),
    );
    expect(bankRes.rows.map((r) => (r.kind === 'entry' ? r.entry.type : r.kind))).toEqual([
      'transfer_in',
      'transfer_out',
      'expense',
    ]);
    expect(bankRes.totals).toEqual([{ currency: 'VND', spent: 100_000, income: 0 }]);
    expect(bankRes.rows[0]).toMatchObject({
      kind: 'entry',
      entry: {
        type: 'transfer_in',
        walletId: bank,
        linkedEntry: { id: sellEntry.id, walletId: gold, type: 'sell', assetId },
      },
    });
    expect(bankRes.rows[1]).toMatchObject({
      kind: 'entry',
      entry: {
        type: 'transfer_out',
        walletId: bank,
        linkedEntry: { id: buyEntry.id, walletId: gold, type: 'buy', assetId },
      },
    });

    const goldRes = await json<ListResponse>(
      await call(`/api/me/personal/transactions?month=${MONTH}&walletId=${gold}`, as(sid)),
    );
    expect(goldRes.rows.map((r) => (r.kind === 'entry' ? r.entry.id : r.id))).toEqual([
      sellEntry.id,
      buyEntry.id,
    ]);

    const transferRes = await json<ListResponse>(
      await call(`/api/me/personal/transactions?month=${MONTH}&type=transfer`, as(sid)),
    );
    expect(transferRes.rows).toEqual([]);
  });

  it('returns the buy (or sale) for recent=1 right after a direct trade', async () => {
    const { sid, bank, gold, assetId } = await setupFixture('u-linked-list-recent');

    const buyRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date: '2026-12-10',
    });
    expect(buyRes.status).toBe(201);
    const buyEntry = (await json<EntriesResponse>(buyRes)).entries[0]!;

    const recentAfterBuy = await json<ListResponse>(
      await call('/api/me/personal/transactions?recent=1', as(sid)),
    );
    expect(recentAfterBuy.rows).toHaveLength(1);
    expect(recentAfterBuy.rows[0]).toMatchObject({
      kind: 'entry',
      entry: { id: buyEntry.id, type: 'buy', cashWalletId: bank },
    });

    // Also verify sale, whose legs have createdAt = parent + 1ms
    const sellRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'sell',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 50,
      amount: 8_000_000,
      date: '2026-12-11',
    });
    expect(sellRes.status).toBe(201);
    const sellEntry = (await json<EntriesResponse>(sellRes)).entries[0]!;

    const recentAfterSell = await json<ListResponse>(
      await call('/api/me/personal/transactions?recent=1', as(sid)),
    );
    expect(recentAfterSell.rows).toHaveLength(1);
    expect(recentAfterSell.rows[0]).toMatchObject({
      kind: 'entry',
      entry: { id: sellEntry.id, type: 'sell', cashWalletId: bank },
    });
  });

  it('agrees for deposit parents stored as expense and for orphan legs', async () => {
    const userId = 'u-linked-list-deposit-orphan';
    const { sid, bank, tk, expenseCatId } = await setupFixture(userId);

    const now = '2026-12-12T10:00:00.000Z';
    // Insert a deposit parent (type='expense') + its two linked legs directly to verify Task 10 readiness.
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO personal_transactions
          (id, user_id, wallet_id, type, amount, category_id, transfer_id, parent_tx_id, asset_id, quantity, date, time, note, exclude_from_reports, source, external_ref, created_at, updated_at, sync_version)
         VALUES (?, ?, ?, 'expense', 20000000, ?, NULL, NULL, NULL, NULL, '2026-12-12', NULL, 'Gửi tiết kiệm', 1, 'manual', NULL, ?, ?, 10)`,
      ).bind('dep-parent', userId, tk, expenseCatId, now, now),
      env.DB.prepare(
        `INSERT INTO personal_transactions
          (id, user_id, wallet_id, type, amount, category_id, transfer_id, parent_tx_id, asset_id, quantity, date, time, note, exclude_from_reports, source, external_ref, created_at, updated_at, sync_version)
         VALUES (?, ?, ?, 'transfer_out', 20000000, NULL, 'tr-dep', 'dep-parent', NULL, NULL, '2026-12-12', NULL, NULL, 1, 'manual', NULL, ?, ?, 10)`,
      ).bind('dep-leg-out', userId, bank, now, now),
      env.DB.prepare(
        `INSERT INTO personal_transactions
          (id, user_id, wallet_id, type, amount, category_id, transfer_id, parent_tx_id, asset_id, quantity, date, time, note, exclude_from_reports, source, external_ref, created_at, updated_at, sync_version)
         VALUES (?, ?, ?, 'transfer_in', 20000000, NULL, 'tr-dep', 'dep-parent', NULL, NULL, '2026-12-12', NULL, NULL, 1, 'manual', NULL, ?, ?, 10)`,
      ).bind('dep-leg-in', userId, tk, now, now),
      // Orphan leg whose parent does not exist
      env.DB.prepare(
        `INSERT INTO personal_transactions
          (id, user_id, wallet_id, type, amount, category_id, transfer_id, parent_tx_id, asset_id, quantity, date, time, note, exclude_from_reports, source, external_ref, created_at, updated_at, sync_version)
         VALUES (?, ?, ?, 'transfer_out', 500000, NULL, 'tr-orphan', 'gone-parent', NULL, NULL, '2026-12-13', NULL, NULL, 1, 'manual', NULL, '2026-12-13T10:00:00.000Z', '2026-12-13T10:00:00.000Z', 11)`,
      ).bind('orphan-leg', userId, bank),
    ]);

    const sync = await fullSync(sid);
    const wallets = (
      await json<WalletDetailsResponse>(await call('/api/me/personal/wallets', as(sid)))
    ).wallets;
    const categories: CategoryView[] = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const tags = (await json<{ tags: TagView[] }>(await call('/api/me/personal/tags', as(sid)))).tags;
    const rows = { entries: sync.entries, ledger: sync.ledger?.rows ?? [] };

    const queries: Record<string, string>[] = [
      { month: MONTH },
      { month: MONTH, walletId: bank },
      { month: MONTH, walletId: tk },
      { month: MONTH, type: 'transfer' },
    ];
    for (const q of queries) {
      const server = await json<ListResponse>(
        await call(`/api/me/personal/transactions?${new URLSearchParams(q).toString()}`, as(sid)),
      );
      const copy = listFromCopy(rows, q, { wallets, categories, tags }, TODAY);
      expect(copy, JSON.stringify(q)).toEqual(server.rows);
    }

    const bankList = await json<ListResponse>(
      await call(`/api/me/personal/transactions?month=${MONTH}&walletId=${bank}`, as(sid)),
    );
    const depLeg = bankList.rows.find((r) => r.kind === 'entry' && r.entry.id === 'dep-leg-out');
    expect(depLeg).toMatchObject({
      kind: 'entry',
      entry: {
        id: 'dep-leg-out',
        linkedEntry: { id: 'dep-parent', walletId: tk, type: 'deposit', assetId: null },
      },
    });

    const orphan = bankList.rows.find((r) => r.kind === 'entry' && r.entry.id === 'orphan-leg');
    expect(orphan).toBeDefined();
    expect(orphan!.kind).toBe('entry');
    if (orphan!.kind === 'entry') {
      expect('linkedEntry' in orphan!.entry).toBe(false);
      expect('cashWalletId' in orphan!.entry).toBe(false);
    }
  });
});
