import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import {
  headerFingerprint,
  readRows,
  templateMapping,
  type CaptureKeyCreated,
  type ImportAssignResult,
  type ImportRowsResult,
  type ImportView,
} from '@cc/core-capture';
import {
  parseDelimited,
  type AllocConfirmBatchResult,
  type BatchConfirmResult,
  type CategoriesResponse,
  type EntriesResponse,
  type ImportRow,
  type PersonalActivityDetails,
  type PlannedItemsResponse,
  type WalletDetailResponse,
} from '@cc/core';
import { type CaptureItemResult } from '@cc/api-domain';
import geminiCsv from './fixtures/gemini-sheet.csv?raw';
import type { ImportUndoResult } from '../src/personal/importUndo';
import { runRecurring } from '../src/personal/recurringJob';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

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
  const cats = (
    await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
  ).categories;
  const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;
  return { sid, cats, food };
}

async function createWallet(sid: string, name: string, startAmount = 50_000_000) {
  return (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name,
        currency: 'VND',
        startAmount,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;
}

function postCapture(secret: string, body: unknown): Promise<Response> {
  return call('/api/capture/items', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function seedAllocTransfer(
  userId: string,
  id: string,
  fromWalletId: string,
  toWalletId: string,
  amount: number,
  dueOn = '2026-12-20',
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
  await env.DB.prepare('DELETE FROM personal_activity').run();
  await env.DB.prepare('DELETE FROM personal_import_items').run();
  await env.DB.prepare('DELETE FROM personal_import_replaced').run();
  await env.DB.prepare('DELETE FROM personal_import_mappings').run();
  await env.DB.prepare('DELETE FROM personal_import_names').run();
  await env.DB.prepare('DELETE FROM personal_imports').run();
  await env.DB.prepare('DELETE FROM personal_wallet_credit').run();
  await env.DB.prepare('DELETE FROM personal_capture_flags').run();
  await env.DB.prepare('DELETE FROM personal_capture_raw').run();
  await env.DB.prepare('DELETE FROM personal_capture_seen').run();
  await env.DB.prepare('DELETE FROM personal_capture_counters').run();
  await env.DB.prepare('DELETE FROM personal_capture_templates').run();
  await env.DB.prepare('DELETE FROM personal_capture_accounts').run();
  await env.DB.prepare('DELETE FROM personal_merchant_memory').run();
  await env.DB.prepare('DELETE FROM personal_capture_keys').run();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rule_tags').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rules').run();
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
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('personal activity logging for batch writers', () => {
  it('an import sent in two parts logs one batch row', async () => {
    const userId = 'u-pab-import';
    const { sid } = await setupUser(userId, 'ImportUser');
    const { rows, fingerprint, firstDate, lastDate } = loadFixture();

    const createRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-pab-import-68',
      rowCount: rows.length,
      unreadableCount: 0,
      firstDate,
      lastDate,
      mapping: null,
    });
    expect(createRes.status).toBe(201);
    const created = await json<ImportView>(createRes);

    const part1Res = await postJson(`/api/me/personal/imports/${created.id}/rows`, sid, {
      rows: rows.slice(0, 50),
      last: false,
    });
    expect(part1Res.status).toBe(200);
    const part1 = await json<ImportRowsResult>(part1Res);

    const part2Res = await postJson(`/api/me/personal/imports/${created.id}/rows`, sid, {
      rows: rows.slice(50),
      last: true,
    });
    expect(part2Res.status).toBe(200);
    const part2 = await json<ImportRowsResult>(part2Res);

    const activity = await listActivity(userId);
    expect(activity).toHaveLength(1);
    const row = activity[0]!;
    expect(row.action).toBe('batch_added');
    expect(row.origin).toBe('import');
    expect(row.transaction_id).toBeNull();
    expect(row.batch_ref).toBe(`import:${created.id}`);
    expect(row.actor_device).toBeTruthy();

    const details = JSON.parse(row.details_json) as PersonalActivityDetails;
    const expectedCount = part1.sent + part2.sent;
    expect(details.batch?.count).toBe(expectedCount);
    expect(details.batch?.label).toBe('gemini');
    expect(details.batch?.preview.length).toBeLessThanOrEqual(20);
    expect(details.batch?.preview.length).toBe(20);
    expect(details.batch?.totals.length).toBeGreaterThan(0);

    const expectedTotals = new Map<string, number>();
    for (const r of rows) {
      expectedTotals.set(r.currency, (expectedTotals.get(r.currency) ?? 0) + r.amount);
    }
    const actualTotals = new Map(
      (details.batch?.totals ?? []).map((t) => [t.currency, t.amount]),
    );
    expect(actualTotals).toEqual(expectedTotals);
  });

  it('assigning import rows logs nothing more', async () => {
    const userId = 'u-pab-assign';
    const { sid, food } = await setupUser(userId, 'AssignUser');
    const vcb = await createWallet(sid, 'VCB chính');

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'sheet',
        headerFingerprint: 'date|amount',
        rowsHash: 'hash-pab-assign-1',
        rowCount: 2,
        unreadableCount: 0,
        firstDate: '2026-11-20',
        lastDate: '2026-11-21',
        mapping: null,
      }),
    );

    const rows: ImportRow[] = [
      {
        line: 2,
        date: '2026-11-20',
        time: '09:00',
        type: 'expense',
        amount: 50_000,
        currency: 'VND',
        wallet: 'VCB 1111',
        toWallet: null,
        category: 'Ăn uống',
        description: 'Phở',
        asset: null,
        quantity: null,
        reference: 'A-1',
        warnings: [],
      },
      {
        line: 3,
        date: '2026-11-21',
        time: '12:00',
        type: 'expense',
        amount: 60_000,
        currency: 'VND',
        wallet: 'VCB 1111',
        toWallet: null,
        category: 'Ăn uống',
        description: 'Cơm',
        asset: null,
        quantity: null,
        reference: 'A-2',
        warnings: [],
      },
    ];

    const sendRes = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows,
      last: true,
    });
    expect(sendRes.status).toBe(200);
    expect(await listActivity(userId)).toHaveLength(1);

    const assignWalletRes = await postJson(`/api/me/personal/imports/${imp.id}/assign`, sid, {
      kind: 'wallet',
      nameKey: 'VCB 1111',
      targetId: vcb.id,
    });
    expect(assignWalletRes.status).toBe(200);
    expect((await json<ImportAssignResult>(assignWalletRes)).updated).toBe(2);

    const assignCatRes = await postJson(`/api/me/personal/imports/${imp.id}/assign`, sid, {
      kind: 'category',
      nameKey: 'Ăn uống',
      targetId: food.id,
    });
    expect(assignCatRes.status).toBe(200);

    expect(await listActivity(userId)).toHaveLength(1);
  });

  it('undoing an import logs one batch_undone', async () => {
    const userId = 'u-pab-undo';
    const { sid, food } = await setupUser(userId, 'UndoUser');
    const vcb = await createWallet(sid, 'VCB chính');

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'sheet',
        headerFingerprint: 'date|amount',
        rowsHash: 'hash-pab-undo-1',
        rowCount: 3,
        unreadableCount: 0,
        firstDate: '2026-11-20',
        lastDate: '2026-11-22',
        mapping: null,
      }),
    );

    const rows: ImportRow[] = [
      {
        line: 2,
        date: '2026-11-20',
        time: '09:00',
        type: 'expense',
        amount: 50_000,
        currency: 'VND',
        wallet: 'VCB',
        toWallet: null,
        category: 'Ăn uống',
        description: 'Phở',
        asset: null,
        quantity: null,
        reference: 'U-1',
        warnings: [],
      },
      {
        line: 3,
        date: '2026-11-21',
        time: '12:00',
        type: 'expense',
        amount: 60_000,
        currency: 'VND',
        wallet: 'VCB',
        toWallet: null,
        category: 'Ăn uống',
        description: 'Cơm',
        asset: null,
        quantity: null,
        reference: 'U-2',
        warnings: [],
      },
      {
        line: 4,
        date: '2026-11-22',
        time: '18:00',
        type: 'expense',
        amount: 70_000,
        currency: 'VND',
        wallet: 'VCB',
        toWallet: null,
        category: 'Ăn uống',
        description: 'Bún',
        asset: null,
        quantity: null,
        reference: 'U-3',
        warnings: [],
      },
    ];

    const sendRes = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows,
      answers: {
        wallets: { VCB: vcb.id },
        noWallet: null,
        transferDestinations: {},
        categories: { 'expense:Ăn uống': food.id },
        assets: {},
      },
      last: true,
    });
    expect(sendRes.status).toBe(200);

    // Confirm all 3 imported items via inbox confirm-batch
    const plannedRes = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    const itemIds = plannedRes.items.map((i) => i.id);
    expect(itemIds).toHaveLength(3);

    const confirmRes = await postJson('/api/me/personal/inbox/confirm-batch', sid, {
      ids: itemIds,
    });
    expect(confirmRes.status).toBe(200);

    // Run undo to completion
    let done = false;
    let steps = 0;
    while (!done && steps < 10) {
      const undoRes = await postJson(`/api/me/personal/imports/${imp.id}/undo`, sid, {});
      expect(undoRes.status).toBe(200);
      const undoBody = await json<ImportUndoResult>(undoRes);
      done = undoBody.done;
      steps += 1;
    }
    expect(done).toBe(true);

    const activity = await listActivity(userId);
    const deletedRows = activity.filter((r) => r.action === 'entry_deleted');
    expect(deletedRows).toHaveLength(0);

    const undoneRows = activity.filter((r) => r.action === 'batch_undone');
    expect(undoneRows).toHaveLength(1);
    const undone = undoneRows[0]!;
    expect(undone.origin).toBe('import');
    expect(undone.batch_ref).toBe(`import:${imp.id}`);
    expect(undone.actor_device).toBeTruthy();

    const details = JSON.parse(undone.details_json) as PersonalActivityDetails;
    expect(details.batch?.count).toBe(3);
  });

  it('confirming several inbox items logs one batch row; confirming one logs entry_added origin inbox', async () => {
    const userId = 'u-pab-inbox';
    const { sid, food } = await setupUser(userId, 'InboxUser');
    const vcb = await createWallet(sid, 'VCB chính');

    const keyCreated = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'Shortcut' }),
    );

    // Seed 3 capture items with complete drafts (wallet + category)
    const c1 = await json<CaptureItemResult>(
      await postCapture(keyCreated.secret, {
        source: 'android:com.VCB',
        externalRef: 'pab-inb-1',
        rawText:
          'TK 0011****1234 -45,000VND luc 08:00 20/12/2026. SD 23,400,000VND. ND: HIGHLANDS COFFEE',
      }),
    );
    const c2 = await json<CaptureItemResult>(
      await postCapture(keyCreated.secret, {
        source: 'android:com.VCB',
        externalRef: 'pab-inb-2',
        rawText: 'TK 0011****1234 -75,000VND luc 12:00 20/12/2026. SD 23,325,000VND. ND: PHO 24',
      }),
    );
    const c3 = await json<CaptureItemResult>(
      await postCapture(keyCreated.secret, {
        source: 'android:com.VCB',
        externalRef: 'pab-inb-3',
        rawText: 'TK 0011****1234 -30,000VND luc 15:00 20/12/2026. SD 23,295,000VND. ND: TRA SUA',
      }),
    );

    for (const itemId of [c1.id!, c2.id!, c3.id!]) {
      await env.DB.prepare(
        `UPDATE personal_planned_items
         SET draft = json_set(draft, '$.walletId', ?, '$.categoryId', ?)
         WHERE id = ? AND user_id = ?`,
      )
        .bind(vcb.id, food.id, itemId, userId)
        .run();
    }

    // Confirm 2 items in one batch -> one batch_added
    const batchRes = await postJson('/api/me/personal/inbox/confirm-batch', sid, {
      ids: [c1.id!, c2.id!],
    });
    expect(batchRes.status).toBe(200);
    const batchBody = await json<BatchConfirmResult>(batchRes);
    expect(batchBody.results.every((r) => r.ok)).toBe(true);

    let activity = await listActivity(userId);
    expect(activity).toHaveLength(1);
    const batchRow = activity[0]!;
    expect(batchRow.action).toBe('batch_added');
    expect(batchRow.origin).toBe('inbox');
    expect(batchRow.batch_ref).toMatch(/^inbox:/);
    expect(batchRow.actor_device).toBeTruthy();
    const batchDetails = JSON.parse(batchRow.details_json) as PersonalActivityDetails;
    expect(batchDetails.batch?.count).toBe(2);
    expect(batchDetails.batch?.totals).toEqual([{ currency: 'VND', amount: 120_000 }]);
    expect(batchDetails.batch?.preview).toHaveLength(2);

    // Confirm 1 item -> one entry_added origin inbox
    const singleRes = await postJson('/api/me/personal/inbox/confirm-batch', sid, {
      ids: [c3.id!],
    });
    expect(singleRes.status).toBe(200);
    const singleBody = await json<BatchConfirmResult>(singleRes);
    expect(singleBody.results.every((r) => r.ok)).toBe(true);

    activity = await listActivity(userId);
    expect(activity).toHaveLength(2);
    const singleRow = activity[1]!;
    expect(singleRow.action).toBe('entry_added');
    expect(singleRow.origin).toBe('inbox');
    expect(singleRow.transaction_id).toBeTruthy();
    expect(singleRow.batch_ref).toBeNull();
    expect(singleRow.actor_device).toBeTruthy();
    const singleDetails = JSON.parse(singleRow.details_json) as PersonalActivityDetails;
    expect(singleDetails.entry).toMatchObject({
      type: 'expense',
      amount: 30_000,
      currency: 'VND',
      walletName: 'VCB chính',
      categoryName: 'Ăn uống',
    });
  });

  it('matching a capture to an existing entry logs entry_edited with its changes', async () => {
    const userId = 'u-pab-resolve';
    const { sid, food } = await setupUser(userId, 'ResolveUser');
    const cash = await createWallet(sid, 'Tiền mặt');
    const vcb = await createWallet(sid, 'VCB chính');

    // Manual entry on default wallet with no time and no note
    const created = await json<EntriesResponse>(
      await postJson('/api/me/personal/transactions', sid, {
        type: 'expense',
        walletId: cash.id,
        amount: 85_000,
        categoryId: food.id,
        date: '2026-11-29',
        time: null,
        note: null,
      }),
    );
    const txId = created.entries[0]!.id;

    const keyCreated = await json<CaptureKeyCreated>(
      await postJson('/api/me/personal/capture/keys', sid, { name: 'Shortcut' }),
    );
    const cap = await json<CaptureItemResult>(
      await postCapture(keyCreated.secret, {
        source: 'android:com.VCB',
        externalRef: 'pab-res-1',
        rawText:
          'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM',
      }),
    );

    // Point capture draft to VCB wallet so resolve moves wallet + sets time + sets note
    await env.DB.prepare(
      `UPDATE personal_planned_items
       SET draft = json_set(draft, '$.walletId', ?)
       WHERE id = ? AND user_id = ?`,
    )
      .bind(vcb.id, cap.id!, userId)
      .run();

    const resolveRes = await postJson(`/api/me/personal/inbox/${cap.id!}/resolve`, sid, {
      matchKind: 'transaction',
      matchId: txId,
      same: true,
    });
    expect(resolveRes.status).toBe(200);

    const activity = await listActivity(userId);
    expect(activity).toHaveLength(2); // 1 manual add + 1 inbox edit
    const editRow = activity[1]!;
    expect(editRow.action).toBe('entry_edited');
    expect(editRow.origin).toBe('inbox');
    expect(editRow.transaction_id).toBe(txId);
    expect(editRow.actor_device).toBeTruthy();

    const details = JSON.parse(editRow.details_json) as PersonalActivityDetails;
    expect(details.changes).toEqual(
      expect.arrayContaining([
        { field: 'wallet', from: 'Tiền mặt', to: 'VCB chính' },
        { field: 'time', from: null, to: '19:40' },
        expect.objectContaining({ field: 'note', from: null }),
      ]),
    );
    expect(details.entry?.walletName).toBe('VCB chính');
    expect(details.entry?.time).toBe('19:40');
    expect(details.entry?.note).toBeTruthy();
  });

  it('confirming a recurring check-in logs entry_added origin recurring', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T08:00:00.000Z'));

    const userId = 'u-pab-planned';
    const { sid, food } = await setupUser(userId, 'PlannedUser');
    const wallet = await createWallet(sid, 'Ví chính');

    const ruleRes = await postJson('/api/me/personal/recurring/rules', sid, {
      draft: {
        type: 'expense',
        walletId: wallet.id,
        categoryId: food.id,
        amount: 450_000,
        tags: [],
        note: 'Tiền điện',
      },
      schedule: {
        unit: 'month',
        every: 1,
        monthDay: 5,
        startDate: '2026-12-05',
        end: { kind: 'never' },
      },
      askMe: true,
    });
    expect(ruleRes.status).toBe(201);

    vi.useRealTimers();
    await runRecurring(env, new Date('2026-12-05T08:00:00.000Z'));

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    const occ = planned.items.find((i) => i.kind === 'recurring_occurrence')!;
    expect(occ).toBeTruthy();

    const confirmRes = await postJson(`/api/me/personal/planned/${occ.id}/confirm`, sid, {});
    expect(confirmRes.status).toBe(200);

    const activity = await listActivity(userId);
    expect(activity).toHaveLength(1);
    const row = activity[0]!;
    expect(row.action).toBe('entry_added');
    expect(row.origin).toBe('recurring');
    expect(row.transaction_id).toBeTruthy();
    expect(row.actor_device).toBeTruthy();

    const details = JSON.parse(row.details_json) as PersonalActivityDetails;
    expect(details.entry).toMatchObject({
      type: 'expense',
      amount: 450_000,
      currency: 'VND',
      note: 'Tiền điện',
      walletName: 'Ví chính',
      categoryName: 'Ăn uống',
    });
  });

  it('an allocation run logs one batch row', async () => {
    const userId = 'u-pab-alloc';
    const { sid } = await setupUser(userId, 'AllocUser');
    const salary = await createWallet(sid, 'Lương');
    const sav = await createWallet(sid, 'Tiết kiệm');
    const inv = await createWallet(sid, 'Đầu tư');

    await seedAllocTransfer(userId, 'at-pab-1', salary.id, sav.id, 3_000_000);
    await seedAllocTransfer(userId, 'at-pab-2', salary.id, inv.id, 2_000_000);
    await seedAllocTransfer(userId, 'at-pab-3', salary.id, sav.id, 1_000_000);

    const batchRes = await postJson('/api/me/personal/allocation/confirm-batch', sid, {
      confirmIds: ['at-pab-1', 'at-pab-2'],
      skipIds: [],
    });
    expect(batchRes.status).toBe(200);
    const batchBody = await json<AllocConfirmBatchResult>(batchRes);
    expect(batchBody.confirmed).toEqual(['at-pab-1', 'at-pab-2']);

    let activity = await listActivity(userId);
    expect(activity).toHaveLength(1);
    const batchRow = activity[0]!;
    expect(batchRow.action).toBe('batch_added');
    expect(batchRow.origin).toBe('allocation');
    expect(batchRow.batch_ref).toMatch(/^allocation:/);
    expect(batchRow.actor_device).toBeTruthy();

    const batchDetails = JSON.parse(batchRow.details_json) as PersonalActivityDetails;
    expect(batchDetails.batch?.count).toBe(2);
    expect(batchDetails.batch?.totals).toEqual([{ currency: 'VND', amount: 5_000_000 }]);
    expect(batchDetails.batch?.preview).toHaveLength(2);

    // Single allocation confirm-batch -> entry_added origin allocation
    const singleRes = await postJson('/api/me/personal/allocation/confirm-batch', sid, {
      confirmIds: ['at-pab-3'],
      skipIds: [],
    });
    expect(singleRes.status).toBe(200);

    activity = await listActivity(userId);
    expect(activity).toHaveLength(2);
    const singleRow = activity[1]!;
    expect(singleRow.action).toBe('entry_added');
    expect(singleRow.origin).toBe('allocation');
    expect(singleRow.transaction_id).toBeTruthy();
    expect(singleRow.actor_device).toBeTruthy();
    const singleDetails = JSON.parse(singleRow.details_json) as PersonalActivityDetails;
    expect(singleDetails.entry).toMatchObject({
      type: 'transfer_out',
      amount: 1_000_000,
      currency: 'VND',
      walletName: 'Lương',
      counterpartWalletName: 'Tiết kiệm',
    });
  });
});
