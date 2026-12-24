import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import {
  type BatchConfirmResult,
  type CategoriesResponse,
  type EntriesResponse,
  type HoldingsResponse,
  type ImportRow,
  type InboxResponse,
  type WalletDetailResponse,
  type WalletsResponse,
} from '@cc/core';
import { type ImportView } from '@cc/core-capture';
import { type CaptureItemResult } from '@cc/api-domain';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  return { sid };
}

async function createWallet(
  sid: string,
  name: string,
  opts?: { kind?: 'everyday' | 'investment'; startAmount?: number },
) {
  return (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name,
        currency: 'VND',
        kind: opts?.kind ?? 'everyday',
        startAmount: opts?.startAmount ?? 10_000_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;
}

async function createCaptureKey(sid: string, name = 'Test Key') {
  const res = await postJson('/api/me/personal/capture/keys', sid, { name });
  expect(res.status).toBe(201);
  return (await json<{ secret: string }>(res)).secret;
}

function makeRow(overrides: Partial<ImportRow> & { line: number }): ImportRow {
  return {
    date: '2026-11-19',
    time: '09:00',
    type: 'expense',
    amount: 50_000,
    currency: 'VND',
    wallet: 'VCB 1111',
    toWallet: null,
    category: 'Food',
    description: 'Pho Bo',
    asset: null,
    quantity: null,
    reference: `REF-${overrides.line}`,
    warnings: [],
    ...overrides,
  };
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_import_items').run();
  await env.DB.prepare('DELETE FROM personal_import_replaced').run();
  await env.DB.prepare('DELETE FROM personal_import_mappings').run();
  await env.DB.prepare('DELETE FROM personal_import_names').run();
  await env.DB.prepare('DELETE FROM personal_imports').run();
  await env.DB.prepare('DELETE FROM personal_capture_flags').run();
  await env.DB.prepare('DELETE FROM personal_capture_raw').run();
  await env.DB.prepare('DELETE FROM personal_capture_seen').run();
  await env.DB.prepare('DELETE FROM personal_capture_counters').run();
  await env.DB.prepare('DELETE FROM personal_capture_accounts').run();
  await env.DB.prepare('DELETE FROM personal_capture_keys').run();
  await env.DB.prepare('DELETE FROM personal_merchant_memory').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_group_links').run();
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_asset_counts').run();
  await env.DB.prepare('DELETE FROM personal_assets').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM transactions').run();
  await env.DB.prepare('DELETE FROM participants').run();
  await env.DB.prepare('DELETE FROM trips').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('Task 7: Sheet rows in the inbox, payments made, type conflicts', () => {
  it('confirms a sheet transfer item into two transactions with shared transfer_id, import/gemini tags, source import_sheet', async () => {
    const userId = 'u-imp-inbox-transfer';
    const { sid } = await setupUser(userId, 'TransferUser');
    const vcb = await createWallet(sid, 'VCB');
    const acb = await createWallet(sid, 'ACB');

    const createRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: 'date|time|type|amount',
      rowsHash: 'hash-transfer-1',
      rowCount: 1,
      unreadableCount: 0,
      firstDate: '2026-11-19',
      lastDate: '2026-11-19',
      mapping: null,
    });
    expect(createRes.status).toBe(201);
    const imp = await json<ImportView>(createRes);

    const rowsRes = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: [
        makeRow({
          line: 2,
          type: 'transfer',
          amount: 2_000_000,
          wallet: 'VCB 1111',
          toWallet: 'ACB 2222',
          category: null,
          description: 'Move to ACB',
          reference: 'TR-100',
        }),
      ],
      answers: {
        wallets: { 'VCB 1111': vcb.id, 'ACB 2222': acb.id },
        noWallet: null,
        transferDestinations: {},
        categories: {},
        assets: {},
      },
      last: true,
    });
    expect(rowsRes.status).toBe(200);

    const inbox = await json<InboxResponse>(
      await call(`/api/me/personal/inbox?import=${imp.id}`, as(sid)),
    );
    expect(inbox.days).toHaveLength(1);
    const item = inbox.days[0]!.items[0]!;
    expect(item.capture?.looksFine).toBe(true);

    const confirmRes = await postJson(`/api/me/personal/planned/${item.id}/confirm`, sid, {});
    expect(confirmRes.status).toBe(200);

    const txRows = await env.DB.prepare(
      `SELECT id, wallet_id, type, amount, transfer_id, source, external_ref
       FROM personal_transactions
       WHERE user_id = ?
       ORDER BY type DESC`,
    )
      .bind(userId)
      .all<{
        id: string;
        wallet_id: string;
        type: string;
        amount: number;
        transfer_id: string | null;
        source: string;
        external_ref: string | null;
      }>();

    expect(txRows.results).toHaveLength(2);
    const outRow = txRows.results.find((r) => r.type === 'transfer_out')!;
    const inRow = txRows.results.find((r) => r.type === 'transfer_in')!;
    expect(outRow.wallet_id).toBe(vcb.id);
    expect(inRow.wallet_id).toBe(acb.id);
    expect(outRow.amount).toBe(2_000_000);
    expect(inRow.amount).toBe(2_000_000);
    expect(outRow.transfer_id).toBeTruthy();
    expect(outRow.transfer_id).toBe(inRow.transfer_id);
    expect(outRow.source).toBe('import_sheet');
    expect(inRow.source).toBe('import_sheet');

    // Both legs carry import and gemini tags
    for (const txId of [outRow.id, inRow.id]) {
      const tags = await env.DB.prepare(
        `SELECT t.name FROM personal_transaction_tags tt
         JOIN personal_tags t ON t.id = tt.tag_id
         WHERE tt.transaction_id = ?`,
      )
        .bind(txId)
        .all<{ name: string }>();
      expect(tags.results.map((t) => t.name).sort()).toEqual(['gemini', 'import']);
    }
  });

  it('confirms a sheet buy item and increases the asset holding by the quantity', async () => {
    const userId = 'u-imp-inbox-buy';
    const { sid } = await setupUser(userId, 'BuyUser');
    const ssi = await createWallet(sid, 'SSI', { kind: 'investment', startAmount: 5_000_000 });

    const createRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: 'date|time|type|amount',
      rowsHash: 'hash-buy-1',
      rowCount: 1,
      unreadableCount: 0,
      firstDate: '2026-11-20',
      lastDate: '2026-11-20',
      mapping: null,
    });
    const imp = await json<ImportView>(createRes);

    const rowsRes = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: [
        makeRow({
          line: 2,
          date: '2026-11-20',
          type: 'buy',
          amount: 1_000_000,
          wallet: 'SSI',
          category: null,
          description: 'Buy SSISCA',
          asset: 'SSISCA',
          quantity: '25.3',
          reference: null,
        }),
      ],
      answers: {
        wallets: { SSI: ssi.id },
        noWallet: null,
        transferDestinations: {},
        categories: {},
        assets: {
          SSISCA: {
            create: { name: 'SSISCA', unit: 'CCQ', decimals: 2, groupName: 'Quỹ mở' },
          },
        },
      },
      last: true,
    });
    expect(rowsRes.status).toBe(200);

    const inbox = await json<InboxResponse>(
      await call(`/api/me/personal/inbox?import=${imp.id}`, as(sid)),
    );
    const item = inbox.days[0]!.items[0]!;
    expect(item.capture?.looksFine).toBe(true);
    expect(item.capture?.draft.quantity).toBe(2530);

    const confirmRes = await postJson(`/api/me/personal/planned/${item.id}/confirm`, sid, {});
    expect(confirmRes.status).toBe(200);

    const holdingsBody = await json<HoldingsResponse>(
      await call(`/api/me/personal/holdings?walletId=${ssi.id}`, as(sid)),
    );
    expect(holdingsBody.holdings).toHaveLength(1);
    expect(holdingsBody.holdings[0]!.assetId).toBe(item.capture?.draft.assetId);
    expect(holdingsBody.holdings[0]!.quantity).toBe(2530);

    const tx = await env.DB.prepare(
      `SELECT type, source, quantity FROM personal_transactions WHERE user_id = ?`,
    )
      .bind(userId)
      .first<{ type: string; source: string; quantity: number }>();
    expect(tx).toEqual({ type: 'buy', source: 'import_sheet', quantity: 2530 });
  });

  it('confirm-batch over an import fine items confirms expense, transfer, and buy with tags and source import_sheet', async () => {
    const userId = 'u-imp-inbox-batch';
    const { sid } = await setupUser(userId, 'BatchUser');
    const vcb = await createWallet(sid, 'VCB');
    const acb = await createWallet(sid, 'ACB');
    const ssi = await createWallet(sid, 'SSI', { kind: 'investment', startAmount: 5_000_000 });
    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const foodCat = cats.find((c) => c.type === 'expense')!;

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'gemini',
        headerFingerprint: 'date|time|type|amount',
        rowsHash: 'hash-batch-1',
        rowCount: 3,
        unreadableCount: 0,
        firstDate: '2026-11-18',
        lastDate: '2026-11-20',
        mapping: null,
      }),
    );

    const rowsRes = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: [
        makeRow({
          line: 2,
          date: '2026-11-18',
          type: 'expense',
          amount: 55_000,
          wallet: 'VCB 1111',
          category: 'Food',
          description: 'Bun Bo',
          reference: 'EXP-1',
        }),
        makeRow({
          line: 3,
          date: '2026-11-19',
          type: 'transfer',
          amount: 500_000,
          wallet: 'VCB 1111',
          toWallet: 'ACB 2222',
          category: null,
          description: 'To ACB',
          reference: 'TR-1',
        }),
        makeRow({
          line: 4,
          date: '2026-11-20',
          type: 'buy',
          amount: 1_000_000,
          wallet: 'SSI',
          category: null,
          description: 'Buy E1VFVN30',
          asset: 'E1VFVN30',
          quantity: '10',
          reference: 'BUY-1',
        }),
      ],
      answers: {
        wallets: { 'VCB 1111': vcb.id, 'ACB 2222': acb.id, SSI: ssi.id },
        noWallet: null,
        transferDestinations: {},
        categories: { 'expense:FOOD': foodCat.id },
        assets: {
          E1VFVN30: {
            create: { name: 'E1VFVN30', unit: 'CCQ', decimals: 0, groupName: 'ETF' },
          },
        },
      },
      last: true,
    });
    expect(rowsRes.status).toBe(200);

    const inbox = await json<InboxResponse>(
      await call(`/api/me/personal/inbox?import=${imp.id}`, as(sid)),
    );
    const fineIds = inbox.days
      .flatMap((d) => d.items)
      .filter((i) => i.capture?.looksFine)
      .map((i) => i.id);
    expect(fineIds).toHaveLength(3);

    const batchRes = await postJson('/api/me/personal/inbox/confirm-batch', sid, {
      ids: fineIds,
    });
    expect(batchRes.status).toBe(200);
    const batchBody = await json<BatchConfirmResult>(batchRes);
    expect(batchBody.results.every((r) => r.ok)).toBe(true);

    // 1 expense + 2 transfer legs + 1 buy = 4 transactions, all source = import_sheet
    const txs = await env.DB.prepare(
      `SELECT id, type, source FROM personal_transactions WHERE user_id = ?`,
    )
      .bind(userId)
      .all<{ id: string; type: string; source: string }>();
    expect(txs.results).toHaveLength(4);
    expect(txs.results.every((t) => t.source === 'import_sheet')).toBe(true);

    // Every transaction has both import and gemini tags
    for (const tx of txs.results) {
      const tags = await env.DB.prepare(
        `SELECT t.name FROM personal_transaction_tags tt
         JOIN personal_tags t ON t.id = tt.tag_id
         WHERE tt.transaction_id = ?`,
      )
        .bind(tx.id)
        .all<{ name: string }>();
      expect(tags.results.map((t) => t.name).sort()).toEqual(['gemini', 'import']);
    }
  });

  it('filters GET /me/personal/inbox?import=<id> to that import and returns accurate imports[0] counts', async () => {
    const userId = 'u-imp-inbox-filter';
    const { sid } = await setupUser(userId, 'FilterUser');
    const vcb = await createWallet(sid, 'VCB');
    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const foodCat = cats.find((c) => c.type === 'expense')!;

    // Seed an existing expense to create a duplicate flag on one imported row
    await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: vcb.id,
      categoryId: foodCat.id,
      amount: 120_000,
      date: '2026-11-19',
      time: '12:00',
      note: 'Already logged',
    });

    // Seed an unrelated captured item via /api/capture/items
    const apiKey = await createCaptureKey(sid);
    const capRes = await call('/api/capture/items', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source: 'shortcut',
        amount: 33_000,
        currency: 'VND',
        direction: 'out',
        merchant: 'Coffee Shop',
        occurredAt: '2026-11-19T08:00:00+07:00',
      }),
    });
    expect(capRes.status).toBe(200);

    // Create import with 3 rows: 1 fine, 1 duplicate, 1 missing category (neither fine nor duplicate)
    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'sheet',
        headerFingerprint: 'h1',
        rowsHash: 'hash-filter-1',
        rowCount: 3,
        unreadableCount: 0,
        firstDate: '2026-11-19',
        lastDate: '2026-11-19',
        mapping: null,
      }),
    );

    await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: [
        makeRow({ line: 2, amount: 45_000, category: 'Food', reference: 'F-1' }),
        makeRow({ line: 3, amount: 120_000, category: 'Food', reference: 'F-2' }),
        makeRow({ line: 4, amount: 88_000, category: null, reference: 'F-3' }),
      ],
      answers: {
        wallets: { 'VCB 1111': vcb.id },
        noWallet: null,
        transferDestinations: {},
        categories: { 'expense:FOOD': foodCat.id },
        assets: {},
      },
      last: true,
    });

    // Unfiltered inbox has 4 waiting items (3 sheet + 1 capture)
    const allInbox = await json<InboxResponse>(await call('/api/me/personal/inbox', as(sid)));
    const allItems = allInbox.days.flatMap((d) => d.items);
    expect(allItems).toHaveLength(4);
    expect(allInbox.imports).toHaveLength(1);
    expect(allInbox.imports![0]).toEqual({
      id: imp.id,
      provider: 'sheet',
      firstDate: '2026-11-19',
      lastDate: '2026-11-19',
      waiting: 3,
      fineCount: 1,
      duplicateCount: 1,
      tags: ['import'],
    });

    // Filtered inbox has only the 3 items of that import
    const filtered = await json<InboxResponse>(
      await call(`/api/me/personal/inbox?import=${imp.id}`, as(sid)),
    );
    const filteredItems = filtered.days.flatMap((d) => d.items);
    expect(filteredItems).toHaveLength(3);
    expect(filteredItems.every((i) => i.capture?.meta.importId === imp.id)).toBe(true);
    expect(filtered.imports).toHaveLength(1);
    expect(filtered.imports![0]!.fineCount).toBe(1);
    expect(filtered.imports![0]!.duplicateCount).toBe(1);
  });

  it('flags a captured bank expense matching a group payment the owner made, and "same" leaves wallet balance unchanged; received payment still flags', async () => {
    const userId = 'u-imp-inbox-gpay';
    const { sid } = await setupUser(userId, 'GroupPayInbox');
    const vcb = await createWallet(sid, 'VCB', { startAmount: 1_000_000 });
    const apiKey = await createCaptureKey(sid);

    // Seed trip with 2 group payments:
    // gp-out: owner paid 42,000 to friend
    // gp-in: friend paid 65,000 to owner
    await env.DB.prepare(
      `INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at)
       VALUES ('t-gpay', 'Badminton', 'VND', 1, ?, 'gtok-gp', 'vtok-gp', 0, '2026-11-01T00:00:00.000Z')`,
    )
      .bind(userId)
      .run();
    await env.DB.prepare(
      `INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at)
       VALUES ('p-gp-me', 't-gpay', 'Me', 'me', ?, 'active', 0, '2026-11-01T00:00:00.000Z'),
              ('p-gp-fr', 't-gpay', 'Friend', 'friend', NULL, 'active', 1, '2026-11-01T00:00:00.000Z')`,
    )
      .bind(userId)
      .run();
    await env.DB.prepare(
      `INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, amount_confirmed, currency, spent_on, payer_id, to_id, split_mode, status, created_by_participant_id, created_at, updated_at)
       VALUES ('gp-out', 'gp-out', NULL, 1, 't-gpay', 'payment', 'Pay friend', 42000, 42000, 'VND', '2026-11-19', 'p-gp-me', 'p-gp-fr', 'equal', 'confirmed', 'p-gp-me', '2026-11-19T08:00:00.000Z', '2026-11-19T08:00:00.000Z'),
              ('gp-in', 'gp-in', NULL, 1, 't-gpay', 'payment', 'Friend paid me', 65000, 65000, 'VND', '2026-11-19', 'p-gp-fr', 'p-gp-me', 'equal', 'confirmed', 'p-gp-fr', '2026-11-19T09:00:00.000Z', '2026-11-19T09:00:00.000Z')`,
    ).run();

    // Link gp-out to vcb already so we can assert wallet balance stays identical after resolve
    await env.DB.prepare(
      `INSERT INTO personal_group_links (user_id, root_id, trip_id, wallet_id, created_at, updated_at, sync_version)
       VALUES (?, 'gp-out', 't-gpay', ?, '2026-11-19T08:00:00.000Z', '2026-11-19T08:00:00.000Z', 1)`,
    )
      .bind(userId, vcb.id)
      .run();

    const balanceBefore = (
      await json<WalletsResponse>(await call('/api/me/personal/wallets', as(sid)))
    ).wallets.find((w) => w.id === vcb.id)!.balance;

    // 1. Captured bank expense matching gp-out (owner paid 42,000)
    const outCapRes = await call('/api/capture/items', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source: 'shortcut',
        amount: 42_000,
        currency: 'VND',
        direction: 'out',
        walletHint: 'VCB',
        merchant: 'Transfer friend',
        occurredAt: '2026-11-19T08:05:00+07:00',
      }),
    });
    expect(outCapRes.status).toBe(200);
    const outCap = await json<CaptureItemResult>(outCapRes);

    // 2. Captured incoming payment matching gp-in (friend paid 65,000)
    const inCapRes = await call('/api/capture/items', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        source: 'shortcut',
        amount: 65_000,
        currency: 'VND',
        direction: 'in',
        walletHint: 'VCB',
        merchant: 'Friend transfer',
        occurredAt: '2026-11-19T09:05:00+07:00',
      }),
    });
    expect(inCapRes.status).toBe(200);
    const inCap = await json<CaptureItemResult>(inCapRes);

    const inbox = await json<InboxResponse>(await call('/api/me/personal/inbox', as(sid)));
    const items = inbox.days.flatMap((d) => d.items);
    const outItem = items.find((i) => i.id === outCap.id)!;
    const inItem = items.find((i) => i.id === inCap.id)!;

    expect(outItem.capture?.flags).toEqual([
      expect.objectContaining({ kind: 'group_payment', id: 'gp-out' }),
    ]);
    expect(inItem.capture?.flags).toEqual([
      expect.objectContaining({ kind: 'group_payment', id: 'gp-in' }),
    ]);

    // Resolve "same" on the outgoing group payment
    const resolveRes = await postJson(`/api/me/personal/inbox/${outItem.id}/resolve`, sid, {
      matchKind: 'group_payment',
      matchId: 'gp-out',
      same: true,
    });
    expect(resolveRes.status).toBe(200);

    const balanceAfter = (
      await json<WalletsResponse>(await call('/api/me/personal/wallets', as(sid)))
    ).wallets.find((w) => w.id === vcb.id)!.balance;
    expect(balanceAfter).toBe(balanceBefore);

    // No personal_transactions created
    const txCount = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM personal_transactions WHERE user_id = ?`,
    )
      .bind(userId)
      .first<{ cnt: number }>();
    expect(txCount?.cnt).toBe(0);
  });

  it('flags type conflict and resolves with replace:true (old expense deleted, transfer created with merged note/tags, snapshot saved)', async () => {
    const userId = 'u-imp-inbox-conflict';
    const { sid } = await setupUser(userId, 'ConflictUser');
    const vcb = await createWallet(sid, 'VCB', { startAmount: 10_000_000 });
    const acb = await createWallet(sid, 'ACB', { startAmount: 1_000_000 });
    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const expCat = cats.find((c) => c.type === 'expense')!;

    // Seed an existing expense that will conflict with an imported transfer
    const expRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: vcb.id,
      categoryId: expCat.id,
      amount: 2_000_000,
      date: '2026-11-19',
      time: '08:13',
      note: 'Old manual note',
      tags: ['oldtag'],
    });
    expect(expRes.status).toBe(201);
    const oldExpense = (await json<EntriesResponse>(expRes)).entries[0]!;

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'gemini',
        headerFingerprint: 'h-conf',
        rowsHash: 'hash-conflict-1',
        rowCount: 1,
        unreadableCount: 0,
        firstDate: '2026-11-19',
        lastDate: '2026-11-19',
        mapping: null,
      }),
    );

    await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: [
        makeRow({
          line: 2,
          date: '2026-11-19',
          time: '08:13',
          type: 'transfer',
          amount: 2_000_000,
          wallet: 'VCB 1111',
          toWallet: 'ACB 2222',
          category: null,
          description: 'Transfer to ACB',
          reference: 'CONF-TR-1',
        }),
      ],
      answers: {
        wallets: { 'VCB 1111': vcb.id, 'ACB 2222': acb.id },
        noWallet: null,
        transferDestinations: {},
        categories: {},
        assets: {},
      },
      last: true,
    });

    // Verify GET /inbox marks the flag with conflict: true and looksFine: false
    const inbox = await json<InboxResponse>(
      await call(`/api/me/personal/inbox?import=${imp.id}`, as(sid)),
    );
    const item = inbox.days[0]!.items[0]!;
    expect(item.capture?.looksFine).toBe(false);
    expect(item.capture?.flags).toEqual([
      expect.objectContaining({
        kind: 'transaction',
        id: oldExpense.id,
        conflict: true,
      }),
    ]);

    // Resolve with { same: true, replace: true, matchId }
    const resolveRes = await postJson(`/api/me/personal/inbox/${item.id}/resolve`, sid, {
      same: true,
      replace: true,
      matchId: oldExpense.id,
    });
    expect(resolveRes.status).toBe(200);

    // Old expense is gone; transfer pair exists
    const txs = await env.DB.prepare(
      `SELECT id, wallet_id, type, amount, transfer_id, note, source
       FROM personal_transactions
       WHERE user_id = ?`,
    )
      .bind(userId)
      .all<{
        id: string;
        wallet_id: string;
        type: string;
        amount: number;
        transfer_id: string | null;
        note: string | null;
        source: string;
      }>();

    expect(txs.results.find((t) => t.id === oldExpense.id)).toBeUndefined();
    expect(txs.results).toHaveLength(2);
    const outLeg = txs.results.find((t) => t.type === 'transfer_out')!;
    const inLeg = txs.results.find((t) => t.type === 'transfer_in')!;
    expect(outLeg.wallet_id).toBe(vcb.id);
    expect(inLeg.wallet_id).toBe(acb.id);
    expect(outLeg.transfer_id).toBe(inLeg.transfer_id);
    expect(outLeg.source).toBe('import_sheet');
    expect(outLeg.note).toContain('Transfer to ACB');
    expect(outLeg.note).toContain('Old manual note');

    // Tags merged: import, gemini, oldtag
    const tags = await env.DB.prepare(
      `SELECT t.name FROM personal_transaction_tags tt
       JOIN personal_tags t ON t.id = tt.tag_id
       WHERE tt.transaction_id = ?`,
    )
      .bind(outLeg.id)
      .all<{ name: string }>();
    expect(tags.results.map((t) => t.name).sort()).toEqual(['gemini', 'import', 'oldtag']);

    // Wallet balances reflect the transfer (VCB -2M = 8M, ACB +2M = 3M)
    const walletsAfter = (
      await json<WalletsResponse>(await call('/api/me/personal/wallets', as(sid)))
    ).wallets;
    expect(walletsAfter.find((w) => w.id === vcb.id)!.balance).toBe(8_000_000);
    expect(walletsAfter.find((w) => w.id === acb.id)!.balance).toBe(3_000_000);

    // personal_import_replaced has the snapshot of the old expense
    const replaced = await env.DB.prepare(
      `SELECT import_id, item_id, snapshot FROM personal_import_replaced WHERE user_id = ?`,
    )
      .bind(userId)
      .first<{ import_id: string; item_id: string; snapshot: string }>();
    expect(replaced).toBeTruthy();
    expect(replaced!.import_id).toBe(imp.id);
    expect(replaced!.item_id).toBe(item.id);
    const snap = JSON.parse(replaced!.snapshot) as {
      entry: { type: string; walletId: string; amount: number; note: string; tags: string[] };
      source: string;
      externalRef: string | null;
    };
    expect(snap.entry.type).toBe('expense');
    expect(snap.entry.walletId).toBe(vcb.id);
    expect(snap.entry.amount).toBe(2_000_000);
    expect(snap.entry.note).toBe('Old manual note');
    expect(snap.entry.tags).toEqual(['oldtag']);
    expect(snap.source).toBe('manual');
  });

  it('handles 2,000 waiting sheet items in GET /me/personal/inbox within <= 50 queries (Review Focus 1)', async () => {
    const userId = 'u-imp-inbox-2000';
    const { sid } = await setupUser(userId, 'Scale2000');
    const vcb = await createWallet(sid, 'VCB');
    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const foodCat = cats.find((c) => c.type === 'expense')!;

    const nowIsoStr = '2026-11-25T10:00:00.000Z';
    const importId = 'imp-scale-2000';

    await env.DB.prepare(
      `INSERT INTO personal_imports
         (id, user_id, provider, header_fingerprint, rows_hash, row_count, sent_count, unreadable_count, first_date, last_date, status, created_at, updated_at)
       VALUES (?, ?, 'gemini', 'fp-2000', 'hash-2000', 2000, 2000, 0, '2026-11-01', '2026-11-20', 'done', ?, ?)`,
    )
      .bind(importId, userId, nowIsoStr, nowIsoStr)
      .run();

    // Seed 2,000 waiting sheet items via multi-row chunked DB inserts (8 rows * 10 params = 80 <= 100)
    const TOTAL = 2000;
    const CHUNK = 8;
    const metaJson = JSON.stringify({
      source: 'sheet',
      templateId: null,
      trusted: true,
      explicitFields: true,
      notPayment: false,
      accountLast4: null,
      balance: null,
      merchantKey: null,
      clue: null,
      needsAmount: false,
      importId,
    });

    const batchStmts: D1PreparedStatement[] = [];
    for (let start = 0; start < TOTAL; start += CHUNK) {
      const end = Math.min(start + CHUNK, TOTAL);
      const placeholders: string[] = [];
      const bindings: unknown[] = [];
      for (let i = start; i < end; i++) {
        const day = String((i % 20) + 1).padStart(2, '0');
        const date = `2026-11-${day}`;
        const draftJson = JSON.stringify({
          type: 'expense',
          amount: 10_000 + i,
          currency: 'VND',
          walletId: vcb.id,
          categoryId: foodCat.id,
          merchant: `Merchant ${i}`,
          occurredAt: `${date}T09:00:00.000Z`,
          note: null,
          tags: ['import', 'gemini'],
          time: '09:00',
        });
        placeholders.push(`(?, ?, 'capture', ?, ?, ?, ?, 'waiting', ?)`);
        bindings.push(
          `item-2k-${i}`,
          userId,
          `sheet:VCB:R${i}`,
          date,
          draftJson,
          metaJson,
          '2026-11-25',
        );
      }
      batchStmts.push(
        env.DB.prepare(
          `INSERT INTO personal_planned_items
             (id, user_id, kind, ref_key, due_on, draft, meta, status, created_on)
           VALUES ${placeholders.join(', ')}`,
        ).bind(...bindings),
      );
    }

    // Run in batches of 50 statements
    for (let i = 0; i < batchStmts.length; i += 50) {
      await env.DB.batch(batchStmts.slice(i, i + 50));
    }

    const spy = vi.spyOn(env.DB, 'prepare');
    const res = await call('/api/me/personal/inbox', as(sid));
    const queryCount = spy.mock.calls.length;
    spy.mockRestore();

    expect(res.status).toBe(200);
    const inbox = await json<InboxResponse>(res);
    const totalReturned = inbox.days.reduce((sum, d) => sum + d.items.length, 0);
    expect(totalReturned).toBe(TOTAL);
    expect(inbox.imports).toHaveLength(1);
    expect(inbox.imports![0]!.waiting).toBe(TOTAL);
    expect(inbox.imports![0]!.fineCount).toBe(TOTAL);
    expect(queryCount).toBeLessThanOrEqual(50);
  });

  it('computes waitingDays from created_on (not due_on) for imported rows', async () => {
    const userId = 'u-imp-inbox-age';
    const { sid } = await setupUser(userId, 'AgeUser');
    const vcb = await createWallet(sid, 'VCB');
    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const foodCat = cats.find((c) => c.type === 'expense')!;

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'sheet',
        headerFingerprint: 'date|amount',
        rowsHash: 'hash-age-test',
        rowCount: 1,
        unreadableCount: 0,
        firstDate: '2026-01-15',
        lastDate: '2026-01-15',
        mapping: null,
      }),
    );

    const oldRow: ImportRow = {
      line: 2,
      date: '2026-01-15',
      time: '10:00',
      type: 'expense',
      amount: 75_000,
      currency: 'VND',
      wallet: 'VCB 1111',
      toWallet: null,
      category: 'Food',
      description: 'Old lunch',
      asset: null,
      quantity: null,
      reference: 'OLD-REF-1',
      warnings: [],
    };

    const sendRes = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: [oldRow],
      answers: {
        wallets: { 'VCB 1111': vcb.id },
        noWallet: null,
        transferDestinations: {},
        categories: { 'expense:FOOD': foodCat.id },
        assets: {},
      },
      last: true,
    });
    expect(sendRes.status).toBe(200);

    const inbox = await json<InboxResponse>(await call('/api/me/personal/inbox', as(sid)));
    expect(inbox.oldestWaitingDays).toBe(0);
    const item = inbox.days.flatMap((d) => d.items)[0]!;
    expect(item.dueOn).toBe('2026-01-15');
    expect(item.waitingDays).toBe(0);
  });
});
