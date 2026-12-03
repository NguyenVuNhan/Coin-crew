import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import {
  headerFingerprint,
  parseDelimited,
  readRows,
  templateMapping,
  type CategoriesResponse,
  type EntryView,
  type HoldingsResponse,
  type ImportAnswers,
  type ImportCheckResult,
  type ImportRow,
  type ImportRowsResult,
  type ImportView,
  type InboxResponse,
  type WalletDetailResponse,
  type WalletsResponse,
} from '@cc/core';
import geminiCsv from '../../../libs/shared/core/src/import/__fixtures__/gemini-sheet.csv?raw';
import { purgeCapture } from '../src/capture/purge';
import type {
  ImportDetailView,
  ImportListResponse,
  ImportUndoResult,
} from '../src/personal/importUndo';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function loadFixture(): {
  rows: ImportRow[];
  fingerprint: string;
  firstDate: string;
  lastDate: string;
} {
  const grid = parseDelimited(geminiCsv);
  const { rows } = readRows(grid, templateMapping(), { headerRow: 0 });
  const dates = rows.map((r) => r.date).sort();
  return {
    rows,
    fingerprint: headerFingerprint(grid[0]!),
    firstDate: dates[0]!,
    lastDate: dates[dates.length - 1]!,
  };
}

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  return { sid };
}

async function createWallet(
  sid: string,
  name: string,
  opts?: { kind?: 'everyday' | 'investment'; startAmount?: number; currency?: string },
) {
  return (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name,
        currency: opts?.currency ?? 'VND',
        startAmount: opts?.startAmount ?? 100_000_000,
        startDate: '2026-01-01',
        kind: opts?.kind,
      }),
    )
  ).wallet;
}

async function patchJson(path: string, sid: string, body: unknown) {
  return call(path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: `sid=${sid}` },
    body: JSON.stringify(body),
  });
}

async function deleteReq(path: string, sid: string) {
  return call(path, {
    method: 'DELETE',
    headers: { Cookie: `sid=${sid}` },
  });
}

async function getWalletBalanceMap(sid: string): Promise<Map<string, number>> {
  const res = await json<WalletsResponse>(await call('/api/me/personal/wallets', as(sid)));
  return new Map(res.wallets.map((w) => [w.id, w.balance]));
}

async function runUndoToCompletion(
  sid: string,
  importId: string,
): Promise<{ calls: number; maxQueries: number; lastResult: ImportUndoResult }> {
  let calls = 0;
  let maxQueries = 0;
  let lastResult!: ImportUndoResult;

  while (calls < 40) {
    const spy = vi.spyOn(env.DB, 'prepare');
    const res = await postJson(`/api/me/personal/imports/${importId}/undo`, sid, {});
    const queryCount = spy.mock.calls.length;
    spy.mockRestore();

    expect(res.status).toBe(200);
    lastResult = await json<ImportUndoResult>(res);
    calls += 1;
    if (queryCount > maxQueries) maxQueries = queryCount;
    expect(queryCount).toBeLessThanOrEqual(50);

    if (lastResult.done) {
      return { calls, maxQueries, lastResult };
    }
  }

  throw new Error(`Undo did not finish after ${calls} calls`);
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
  await env.DB.prepare('DELETE FROM personal_merchant_memory').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_asset_counts').run();
  await env.DB.prepare('DELETE FROM personal_assets').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('Import list, detail and undo (Task 8)', () => {
  it('undoes a 68-row fixture import with 60 confirmed (incl. edited, deleted, transfer, buy, replaced) and restores balances, holdings and re-importability', { timeout: 60_000 }, async () => {
    const userId = 'u-undo-full';
    const { sid } = await setupUser(userId, 'UndoOwner');
    const { rows, fingerprint, firstDate, lastDate } = loadFixture();
    expect(rows).toHaveLength(68);

    const vcb1111 = await createWallet(sid, 'VCB 1111', { startAmount: 200_000_000 });
    const vcb2222 = await createWallet(sid, 'VCB 2222', { startAmount: 50_000_000 });
    const acb3333 = await createWallet(sid, 'ACB 3333', { startAmount: 50_000_000 });
    const acb4444 = await createWallet(sid, 'ACB 4444', { startAmount: 20_000_000 });
    const tikop = await createWallet(sid, 'Tikop', { startAmount: 40_000_000 });
    const infina = await createWallet(sid, 'Infina', { startAmount: 40_000_000 });
    const cash = await createWallet(sid, 'Cash', { startAmount: 10_000_000 });
    const ssi = await createWallet(sid, 'SSI', { kind: 'investment', startAmount: 30_000_000 });

    const catsRes = await json<CategoriesResponse>(
      await call('/api/me/personal/categories', as(sid)),
    );
    const expenseCat = catsRes.categories.find((c) => c.type === 'expense')!;
    const incomeCat = catsRes.categories.find((c) => c.type === 'income')!;

    // Seed an existing hand-typed expense that conflicts with line 10 (VCB 1111 -> ACB 3333, 2,000,000, 2026-11-19 08:13)
    const conflictTxRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: vcb1111.id,
      amount: 2_000_000,
      categoryId: expenseCat.id,
      date: '2026-11-19',
      time: '08:13',
      note: 'Original bank expense before import',
      tags: ['keep-me'],
    });
    expect(conflictTxRes.status).toBe(201);
    const conflictTx = (await json<{ entries: EntryView[] }>(conflictTxRes)).entries[0]!;

    // Seed an unrelated hand-typed expense that must survive undo untouched
    const unrelatedRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: cash.id,
      amount: 55_000,
      categoryId: expenseCat.id,
      date: '2026-11-10',
      time: '12:00',
      note: 'Unrelated hand-typed lunch',
      tags: ['manual-only'],
    });
    expect(unrelatedRes.status).toBe(201);
    const unrelatedTx = (await json<{ entries: EntryView[] }>(unrelatedRes)).entries[0]!;

    // Snapshot pre-import wallet balances
    const preBalances = await getWalletBalanceMap(sid);

    // Create import and send all 68 rows in 2 parts
    const createRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-undo-fixture-68',
      rowCount: rows.length,
      unreadableCount: 0,
      firstDate,
      lastDate,
      mapping: null,
    });
    expect(createRes.status).toBe(201);
    const imp = await json<ImportView>(createRes);

    const answers: ImportAnswers = {
      wallets: {
        'VCB 1111': vcb1111.id,
        'VCB 2222': vcb2222.id,
        'ACB 3333': acb3333.id,
        'ACB 4444': acb4444.id,
        TIKOP: tikop.id,
        INFINA: infina.id,
        CASH: cash.id,
        SSI: ssi.id,
      },
      noWallet: vcb1111.id,
      transferDestinations: {
        INFINA: vcb1111.id,
      },
      categories: {
        'expense:FOOD': expenseCat.id,
        'expense:TRANSPORT': expenseCat.id,
        'expense:SHOPPING': expenseCat.id,
        'expense:BILLS': expenseCat.id,
        'expense:HEALTH': expenseCat.id,
        'expense:ENTERTAINMENT': expenseCat.id,
        'expense:OTHER': expenseCat.id,
        'income:INTEREST': incomeCat.id,
        'income:OTHER': incomeCat.id,
      },
      assets: {
        SSISCA: {
          create: { name: 'SSISCA', unit: 'CCQ', decimals: 2, groupName: 'Quỹ mở' },
        },
      },
    };

    const part1Res = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: rows.slice(0, 50),
      answers,
      last: false,
    });
    expect(part1Res.status).toBe(200);

    const part2Res = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: rows.slice(50),
      last: true,
    });
    expect(part2Res.status).toBe(200);

    // Load inbox items for this import
    const inbox = await json<InboxResponse>(
      await call(`/api/me/personal/inbox?import=${imp.id}`, as(sid)),
    );
    const allItems = inbox.days.flatMap((d) => d.items);
    expect(allItems).toHaveLength(68);

    // 1. Resolve the conflict transfer item with replace: true
    const conflictItem = allItems.find((it) =>
      it.capture?.flags.some((f) => f.kind === 'transaction' && f.id === conflictTx.id && f.conflict),
    );
    expect(conflictItem).toBeDefined();
    const replaceRes = await postJson(`/api/me/personal/inbox/${conflictItem!.id}/resolve`, sid, {
      same: true,
      replace: true,
      matchId: conflictTx.id,
    });
    expect(replaceRes.status).toBe(200);

    // 2. Confirm the SSISCA buy item
    const buyItem = allItems.find((it) => it.capture?.draft.type === 'buy');
    expect(buyItem).toBeDefined();
    const buyConfirmRes = await postJson(`/api/me/personal/planned/${buyItem!.id}/confirm`, sid, {});
    expect(buyConfirmRes.status).toBe(200);

    // Verify SSISCA holding is now 2530
    const holdingsMid = await json<HoldingsResponse>(
      await call(`/api/me/personal/holdings?walletId=${ssi.id}`, as(sid)),
    );
    expect(holdingsMid.holdings).toHaveLength(1);
    expect(holdingsMid.holdings[0]!.quantity).toBe(2530);

    // 3. Confirm 58 more VND items (including transfers & expenses) so total confirmed = 60, leaving 8 waiting
    const eligibleVnd = allItems.filter(
      (it) =>
        it.id !== conflictItem!.id &&
        it.id !== buyItem!.id &&
        it.capture?.draft.currency === 'VND',
    );
    const fineVnd = eligibleVnd.filter((it) => it.capture?.looksFine);
    const flaggedVnd = eligibleVnd.filter((it) => !it.capture?.looksFine);
    const remainingToConfirm = [...fineVnd, ...flaggedVnd].slice(0, 58);
    expect(remainingToConfirm).toHaveLength(58);

    const fineBatch = remainingToConfirm.filter((it) => it.capture?.looksFine);
    const singleConfirm = remainingToConfirm.filter((it) => !it.capture?.looksFine);

    const confirmedExpenseTxIds: string[] = [];
    for (let i = 0; i < fineBatch.length; i += 15) {
      const batch = fineBatch.slice(i, i + 15);
      const batchRes = await postJson('/api/me/personal/inbox/confirm-batch', sid, {
        ids: batch.map((b) => b.id),
      });
      expect(batchRes.status).toBe(200);
    }
    for (const item of singleConfirm) {
      const res = await postJson(`/api/me/personal/planned/${item.id}/confirm`, sid, {});
      expect(res.status).toBe(200);
    }

    // Grab two confirmed imported expense transactions: one to edit, one to delete by hand
    const importedExpenseRows = await env.DB.prepare(
      `SELECT id, wallet_id, category_id, date FROM personal_transactions
       WHERE user_id = ? AND source = 'import_sheet' AND type = 'expense'
       ORDER BY date ASC LIMIT 2`,
    )
      .bind(userId)
      .all<{ id: string; wallet_id: string; category_id: string; date: string }>();
    for (const r of importedExpenseRows.results) confirmedExpenseTxIds.push(r.id);
    expect(confirmedExpenseTxIds).toHaveLength(2);

    const editedTxRow = importedExpenseRows.results[0]!;
    const deletedByHandTxId = confirmedExpenseTxIds[1]!;

    // Edit one imported transaction (change amount and note)
    const editRes = await patchJson(`/api/me/personal/transactions/${editedTxRow.id}`, sid, {
      type: 'expense',
      walletId: editedTxRow.wallet_id,
      categoryId: editedTxRow.category_id,
      date: editedTxRow.date,
      amount: 999_999,
      note: 'User edited this imported row',
    });
    expect(editRes.status).toBe(200);

    // Delete one imported transaction by hand
    const delRes = await deleteReq(`/api/me/personal/transactions/${deletedByHandTxId}`, sid);
    expect(delRes.status).toBe(200);

    // Verify GET /api/me/personal/imports/:id undoPreview before undo
    const detailBefore = await json<ImportDetailView>(
      await call(`/api/me/personal/imports/${imp.id}`, as(sid)),
    );
    expect(detailBefore.id).toBe(imp.id);
    expect(detailBefore.status).toBe('done');
    expect(detailBefore.undoPreview.confirmed).toBe(59); // 60 confirmed - 1 deleted by hand
    expect(detailBefore.undoPreview.waiting).toBe(8);
    expect(detailBefore.undoPreview.replaced).toBe(1);
    expect(detailBefore.undoPreview.oversellWarnings).toEqual([]);

    // Run undo until done, checking <= 50 queries per request
    const { calls, lastResult } = await runUndoToCompletion(sid, imp.id);
    expect(calls).toBeGreaterThan(1);
    expect(lastResult.done).toBe(true);
    expect(lastResult.import.status).toBe('undone');
    expect(lastResult.import.waiting).toBe(0);
    expect(lastResult.import.confirmed).toBe(0);

    // Verify zero imported transactions remain (both transfer legs, edited tx, buy all gone)
    const remainingImportTxs = await env.DB.prepare(
      `SELECT id FROM personal_transactions WHERE user_id = ? AND source = 'import_sheet'`,
    )
      .bind(userId)
      .all<{ id: string }>();
    expect(remainingImportTxs.results).toHaveLength(0);

    // Verify SSISCA holding is back to 0 (empty)
    const holdingsAfter = await json<HoldingsResponse>(
      await call(`/api/me/personal/holdings?walletId=${ssi.id}`, as(sid)),
    );
    expect(holdingsAfter.holdings).toHaveLength(0);

    // Verify every wallet's balance matches the pre-import snapshot exactly
    const postBalances = await getWalletBalanceMap(sid);
    for (const [walletId, preBal] of preBalances.entries()) {
      expect(postBalances.get(walletId)).toBe(preBal);
    }

    // Verify the unrelated hand-typed expense and the restored original expense both exist
    const allRemainingTxs = await env.DB.prepare(
      `SELECT id, amount, note, source, type, wallet_id FROM personal_transactions WHERE user_id = ? ORDER BY date ASC`,
    )
      .bind(userId)
      .all<{
        id: string;
        amount: number;
        note: string | null;
        source: string;
        type: string;
        wallet_id: string;
      }>();
    expect(allRemainingTxs.results).toHaveLength(2);

    const survivingUnrelated = allRemainingTxs.results.find((t) => t.id === unrelatedTx.id);
    expect(survivingUnrelated).toBeDefined();
    expect(survivingUnrelated!.amount).toBe(55_000);
    expect(survivingUnrelated!.note).toBe('Unrelated hand-typed lunch');

    const restoredOriginal = allRemainingTxs.results.find((t) => t.id !== unrelatedTx.id);
    expect(restoredOriginal).toBeDefined();
    expect(restoredOriginal!.type).toBe('expense');
    expect(restoredOriginal!.wallet_id).toBe(vcb1111.id);
    expect(restoredOriginal!.amount).toBe(2_000_000);
    expect(restoredOriginal!.note).toBe('Original bank expense before import');
    expect(restoredOriginal!.source).toBe('manual');

    // Verify restored original kept its tag 'keep-me'
    const restoredTags = await env.DB.prepare(
      `SELECT t.name FROM personal_transaction_tags tt
       JOIN personal_tags t ON t.id = tt.tag_id
       WHERE tt.transaction_id = ?`,
    )
      .bind(restoredOriginal!.id)
      .all<{ name: string }>();
    expect(restoredTags.results.map((t) => t.name)).toEqual(['keep-me']);

    // Verify inbox has no waiting items left for this import
    const inboxAfter = await json<InboxResponse>(
      await call(`/api/me/personal/inbox?import=${imp.id}`, as(sid)),
    );
    expect(inboxAfter.days).toHaveLength(0);

    // Re-importing the exact same file afterwards succeeds and sends all 68 rows again
    const reCreateRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-undo-fixture-68',
      rowCount: rows.length,
      unreadableCount: 0,
      firstDate,
      lastDate,
      mapping: null,
    });
    expect(reCreateRes.status).toBe(201);
    const reImp = await json<ImportView>(reCreateRes);
    expect(reImp.id).not.toBe(imp.id);

    const rePart1 = await json<ImportRowsResult>(
      await postJson(`/api/me/personal/imports/${reImp.id}/rows`, sid, {
        rows: rows.slice(0, 50),
        last: false,
      }),
    );
    const rePart2 = await json<ImportRowsResult>(
      await postJson(`/api/me/personal/imports/${reImp.id}/rows`, sid, {
        rows: rows.slice(50),
        last: true,
      }),
    );
    expect(rePart1.sent + rePart2.sent).toBe(68);
    expect(rePart1.skippedSeen + rePart2.skippedSeen).toBe(0);
  });

  it('reports oversellWarnings in GET /:id when removing an imported buy would oversell a later manual sell, and undo still succeeds', async () => {
    const userId = 'u-undo-oversell';
    const { sid } = await setupUser(userId, 'OversellOwner');
    const ssi = await createWallet(sid, 'SSI', { kind: 'investment', startAmount: 10_000_000 });

    const createRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: 'date|type|amount',
      rowsHash: 'hash-oversell-buy',
      rowCount: 1,
      unreadableCount: 0,
      firstDate: '2026-11-20',
      lastDate: '2026-11-20',
      mapping: null,
    });
    const imp = await json<ImportView>(createRes);

    await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: [
        {
          line: 2,
          date: '2026-11-20',
          time: null,
          type: 'buy',
          amount: 1_000_000,
          currency: 'VND',
          wallet: 'SSI',
          toWallet: null,
          category: null,
          description: 'Buy SSISCA',
          asset: 'SSISCA',
          quantity: '25.3',
          reference: 'BUY-001',
          warnings: [],
        } satisfies ImportRow,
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

    const inbox = await json<InboxResponse>(
      await call(`/api/me/personal/inbox?import=${imp.id}`, as(sid)),
    );
    const buyItem = inbox.days[0]!.items[0]!;
    const assetId = buyItem.capture!.draft.assetId!;

    const confirmRes = await postJson(`/api/me/personal/planned/${buyItem.id}/confirm`, sid, {});
    expect(confirmRes.status).toBe(200);

    // Manually sell 10 units of SSISCA on 2026-11-25
    const sellRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'sell',
      walletId: ssi.id,
      assetId,
      quantity: 1000,
      amount: 500_000,
      date: '2026-11-25',
      time: '10:00',
      note: 'Manual sell after imported buy',
    });
    expect(sellRes.status).toBe(201);

    // Detail preview must warn about the oversell on 2026-11-25
    const detail = await json<ImportDetailView>(
      await call(`/api/me/personal/imports/${imp.id}`, as(sid)),
    );
    expect(detail.undoPreview.confirmed).toBe(1);
    expect(detail.undoPreview.oversellWarnings).toEqual([
      { assetName: 'SSISCA', date: '2026-11-25' },
    ]);

    // Undo still proceeds without oversell refusal
    const { lastResult } = await runUndoToCompletion(sid, imp.id);
    expect(lastResult.done).toBe(true);
    expect(lastResult.import.status).toBe('undone');

    // Imported buy is gone, manual sell remains
    const remainingTrades = await env.DB.prepare(
      `SELECT type, source FROM personal_transactions WHERE user_id = ?`,
    )
      .bind(userId)
      .all<{ type: string; source: string }>();
    expect(remainingTrades.results).toEqual([{ type: 'sell', source: 'manual' }]);
  });

  it('clears personal_capture_seen tombstones even after a dismissed item was purged by purgeCapture 31 days later', async () => {
    const userId = 'u-undo-purge31';
    const { sid } = await setupUser(userId, 'PurgeOwner');
    const vcb = await createWallet(sid, 'VCB 1111');

    const testRows: ImportRow[] = [
      {
        line: 2,
        date: '2026-11-16',
        time: '10:00',
        type: 'expense',
        amount: 50_000,
        currency: 'VND',
        wallet: 'VCB 1111',
        toWallet: null,
        category: 'Food',
        description: 'Dismissed coffee',
        asset: null,
        quantity: null,
        reference: 'REF-DISMISS-1',
        warnings: [],
      },
      {
        line: 3,
        date: '2026-11-17',
        time: '11:00',
        type: 'expense',
        amount: 75_000,
        currency: 'VND',
        wallet: 'VCB 1111',
        toWallet: null,
        category: 'Food',
        description: 'Waiting lunch',
        asset: null,
        quantity: null,
        reference: 'REF-WAIT-2',
        warnings: [],
      },
    ];

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'sheet',
        headerFingerprint: 'date|amount',
        rowsHash: 'hash-purge-31d',
        rowCount: 2,
        unreadableCount: 0,
        firstDate: '2026-11-16',
        lastDate: '2026-11-17',
        mapping: null,
      }),
    );

    await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: testRows,
      answers: {
        wallets: { 'VCB 1111': vcb.id },
        noWallet: null,
        transferDestinations: {},
        categories: {},
        assets: {},
      },
      last: true,
    });

    const inbox = await json<InboxResponse>(
      await call(`/api/me/personal/inbox?import=${imp.id}`, as(sid)),
    );
    const items = inbox.days.flatMap((d) => d.items);
    const dismissedItem = items.find((i) => i.capture?.draft.merchant === 'Dismissed coffee')!;
    expect(dismissedItem).toBeDefined();

    // Dismiss the first item
    const dismissRes = await postJson(
      `/api/me/personal/inbox/${dismissedItem.id}/dismiss`,
      sid,
      {},
    );
    expect(dismissRes.status).toBe(200);

    // Run purgeCapture 31 days in the future: dismissed item moves to personal_capture_seen
    const futureDate = new Date(Date.now() + 31 * 86_400_000);
    await purgeCapture(env, futureDate);

    // Confirm the dismissed item was purged from personal_planned_items and exists in personal_capture_seen
    const seenBefore = await env.DB.prepare(
      `SELECT ref_key FROM personal_capture_seen WHERE user_id = ?`,
    )
      .bind(userId)
      .all<{ ref_key: string }>();
    expect(seenBefore.results).toHaveLength(1);
    expect(seenBefore.results[0]!.ref_key).toContain('REF-DISMISS-1');

    // Undo the import
    const { lastResult } = await runUndoToCompletion(sid, imp.id);
    expect(lastResult.done).toBe(true);
    expect(lastResult.import.status).toBe('undone');

    // Tombstone is cleared
    const seenAfter = await env.DB.prepare(
      `SELECT ref_key FROM personal_capture_seen WHERE user_id = ?`,
    )
      .bind(userId)
      .all<{ ref_key: string }>();
    expect(seenAfter.results).toHaveLength(0);

    // Check sees both rows as 'new' and re-import sends both again
    const checkRes = await json<ImportCheckResult>(
      await postJson('/api/me/personal/imports/check', sid, {
        provider: 'sheet',
        headerFingerprint: 'date|amount',
        rows: testRows,
      }),
    );
    expect(checkRes.rows.map((r) => r.status)).toEqual(['new', 'new']);

    const reImp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'sheet',
        headerFingerprint: 'date|amount',
        rowsHash: 'hash-purge-31d',
        rowCount: 2,
        unreadableCount: 0,
        firstDate: '2026-11-16',
        lastDate: '2026-11-17',
        mapping: null,
      }),
    );
    const reSend = await json<ImportRowsResult>(
      await postJson(`/api/me/personal/imports/${reImp.id}/rows`, sid, {
        rows: testRows,
        last: true,
      }),
    );
    expect(reSend.sent).toBe(2);
    expect(reSend.skippedSeen).toBe(0);
  });

  it('lists imports newest first and returns 404 on get/undo for another user', async () => {
    const userA = 'u-undo-list-a';
    const userB = 'u-undo-list-b';
    const { sid: sidA } = await setupUser(userA, 'UserA');
    const { sid: sidB } = await setupUser(userB, 'UserB');

    const first = await json<ImportView>(
      await postJson('/api/me/personal/imports', sidA, {
        provider: 'sheet',
        headerFingerprint: 'a|b',
        rowsHash: 'hash-list-1',
        rowCount: 1,
        unreadableCount: 0,
        firstDate: '2026-11-01',
        lastDate: '2026-11-01',
        mapping: null,
      }),
    );

    // Ensure a strictly newer created_at for the second import
    await env.DB.prepare(`UPDATE personal_imports SET created_at = '2026-11-01T00:00:00.000Z' WHERE id = ?`)
      .bind(first.id)
      .run();

    const second = await json<ImportView>(
      await postJson('/api/me/personal/imports', sidA, {
        provider: 'gemini',
        headerFingerprint: 'date|time',
        rowsHash: 'hash-list-2',
        rowCount: 2,
        unreadableCount: 0,
        firstDate: '2026-11-10',
        lastDate: '2026-11-12',
        mapping: null,
      }),
    );

    const listA = await json<ImportListResponse>(
      await call('/api/me/personal/imports', as(sidA)),
    );
    expect(listA.imports.map((i) => i.id)).toEqual([second.id, first.id]);

    const listB = await json<ImportListResponse>(
      await call('/api/me/personal/imports', as(sidB)),
    );
    expect(listB.imports).toEqual([]);

    const getOther = await call(`/api/me/personal/imports/${first.id}`, as(sidB));
    expect(getOther.status).toBe(404);

    const undoOther = await postJson(`/api/me/personal/imports/${first.id}/undo`, sidB, {});
    expect(undoOther.status).toBe(404);
  });
});
