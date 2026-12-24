import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import {
  headerFingerprint,
  readRows,
  templateMapping,
  type ImportCheckResult,
  type ImportCreateInput,
  type ImportMappingResponse,
  type ImportRowsResult,
  type ImportView,
} from '@cc/core-capture';
import { parseDelimited, type ImportRow, type WalletDetailResponse } from '@cc/core';
import type { ImportListResponse } from '../src/personal/importUndo';
import geminiCsv from './fixtures/gemini-sheet.csv?raw';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function loadSampleRow(): { row: ImportRow; fingerprint: string } {
  const grid = parseDelimited(geminiCsv);
  const { rows } = readRows(grid, templateMapping(), { headerRow: 0 });
  return { row: rows[0]!, fingerprint: headerFingerprint(grid[0]!) };
}

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  return { sid };
}

async function createVcbWallet(sid: string, userId: string) {
  const wallet = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'VCB chính',
        currency: 'VND',
        startAmount: 10_000_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;

  await env.DB.prepare(
    `INSERT INTO personal_wallet_options (wallet_id, user_id, exclude_from_reports, enable_notification, linked_bank_code, updated_at)
     VALUES (?, ?, 0, 0, 'VCB', '2026-11-15T00:00:00.000Z')
     ON CONFLICT(wallet_id) DO UPDATE SET linked_bank_code = 'VCB'`,
  )
    .bind(wallet.id, userId)
    .run();

  return wallet;
}

afterEach(async () => {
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
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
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

describe('Personal import access and privacy', () => {
  it('returns 403 on every /api/me/personal/imports* route when personal switch is off', async () => {
    const sid = await memberSid('u-imp-off', 'PersonalOff');
    await switchOn( 'u-imp-off', 0);
    const { row, fingerprint } = loadSampleRow();

    const createPayload: ImportCreateInput = {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-off-1',
      rowCount: 1,
      unreadableCount: 0,
      firstDate: row.date,
      lastDate: row.date,
      mapping: null,
    };

    const responses = await Promise.all([
      call(`/api/me/personal/imports/mapping/${encodeURIComponent(fingerprint)}`, as(sid)),
      postJson('/api/me/personal/imports/check', sid, {
        provider: 'gemini',
        headerFingerprint: fingerprint,
        rows: [row],
      }),
      postJson('/api/me/personal/imports', sid, createPayload),
      postJson('/api/me/personal/imports/any-id/rows', sid, { rows: [row], last: true }),
      call('/api/me/personal/imports', as(sid)),
      call('/api/me/personal/imports/any-id', as(sid)),
      postJson('/api/me/personal/imports/any-id/undo', sid, {}),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(403);
      const err = await json<{ error: { code: string } }>(res);
      expect(err.error.code).toBe('FORBIDDEN');
    }
  });

  it('isolates imports, mappings, check duplicate detection, and inbox replace:true across users', { timeout: 60_000 }, async () => {
    const { sid: sidA } = await setupUser('u-imp-acc-a', 'UserA');
    const { sid: sidB } = await setupUser('u-imp-acc-b', 'UserB');
    const walletA = await createVcbWallet(sidA, 'u-imp-acc-a');
    await createVcbWallet(sidB, 'u-imp-acc-b');

    const { row, fingerprint } = loadSampleRow();

    // User A creates a confirmed expense matching the sample row
    const txRes = await postJson('/api/me/personal/transactions', sidA, {
      type: 'expense',
      walletId: walletA.id,
      amount: row.amount,
      categoryId: 'u-imp-acc-a:food',
      date: row.date,
      time: row.time,
      note: row.description,
      tags: [],
    });
    expect(txRes.status).toBe(201);
    const txA = (await json<{ entries: { id: string }[] }>(txRes)).entries[0]!;

    // User A creates an import (saving mapping) and sends the row
    const createResA = await postJson('/api/me/personal/imports', sidA, {
      provider: 'sheet',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-user-a',
      rowCount: 1,
      unreadableCount: 0,
      firstDate: row.date,
      lastDate: row.date,
      mapping: templateMapping(),
    } satisfies ImportCreateInput);
    expect(createResA.status).toBe(201);
    const importA = await json<ImportView>(createResA);

    const sendResA = await postJson(`/api/me/personal/imports/${importA.id}/rows`, sidA, {
      rows: [row],
      answers: {
        wallets: { 'VCB 1111': walletA.id },
        noWallet: null,
        transferDestinations: {},
        categories: {},
        assets: {},
      },
      last: true,
    });
    expect(sendResA.status).toBe(200);
    const sendBodyA = await json<ImportRowsResult>(sendResA);
    expect(sendBodyA.sent).toBe(1);

    // Find User A's waiting inbox item
    const itemA = await env.DB.prepare(
      `SELECT id FROM personal_planned_items WHERE user_id = ? AND kind = 'capture'`,
    )
      .bind('u-imp-acc-a')
      .first<{ id: string }>();
    expect(itemA?.id).toBeTruthy();

    // User B cannot see User A's mapping or import list
    const mapResB = await call(
      `/api/me/personal/imports/mapping/${encodeURIComponent(fingerprint)}`,
      as(sidB),
    );
    expect(mapResB.status).toBe(200);
    expect((await json<ImportMappingResponse>(mapResB)).mapping).toBeNull();

    const listResB = await call('/api/me/personal/imports', as(sidB));
    expect(listResB.status).toBe(200);
    expect((await json<ImportListResponse>(listResB)).imports).toEqual([]);

    // User B gets 404 for User A's import id on get, rows, and undo
    const getResB = await call(`/api/me/personal/imports/${importA.id}`, as(sidB));
    expect(getResB.status).toBe(404);

    const rowsResB = await postJson(`/api/me/personal/imports/${importA.id}/rows`, sidB, {
      rows: [row],
      last: true,
    });
    expect(rowsResB.status).toBe(404);

    const undoResB = await postJson(`/api/me/personal/imports/${importA.id}/undo`, sidB, {});
    expect(undoResB.status).toBe(404);

    // User B's check never reports User A's transaction or waiting item as a duplicate
    const checkResB = await postJson('/api/me/personal/imports/check', sidB, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rows: [row],
    });
    expect(checkResB.status).toBe(200);
    const checkB = await json<ImportCheckResult>(checkResB);
    expect(checkB.rows).toHaveLength(1);
    expect(checkB.rows[0]!.status).toBe('new');
    expect(checkB.rows[0]!.duplicateOf).toBeFalsy();

    // User B gets 404 calling POST /api/me/personal/inbox/:id/resolve with replace:true on User A's item
    const resolveItemARes = await postJson(
      `/api/me/personal/inbox/${itemA!.id}/resolve`,
      sidB,
      {
        same: true,
        replace: true,
        matchKind: 'transaction',
        matchId: txA.id,
      },
    );
    expect(resolveItemARes.status).toBe(404);

    // Even if User B has their own transfer item, replace:true with User A's tx id returns 404
    const walletB = await createVcbWallet(sidB, 'u-imp-acc-b');
    const createResB = await postJson('/api/me/personal/imports', sidB, {
      provider: 'sheet',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-user-b',
      rowCount: 1,
      unreadableCount: 0,
      firstDate: row.date,
      lastDate: row.date,
      mapping: null,
    } satisfies ImportCreateInput);
    expect(createResB.status).toBe(201);
    const importB = await json<ImportView>(createResB);

    const transferRowB: ImportRow = {
      ...row,
      type: 'transfer',
      toWallet: 'ACB',
      category: null,
    };
    const sendResB = await postJson(`/api/me/personal/imports/${importB.id}/rows`, sidB, {
      rows: [transferRowB],
      answers: {
        wallets: { 'VCB 1111': walletB.id },
        noWallet: null,
        transferDestinations: {},
        categories: {},
        assets: {},
      },
      last: true,
    });
    expect(sendResB.status).toBe(200);

    const itemB = await env.DB.prepare(
      `SELECT id FROM personal_planned_items WHERE user_id = ? AND kind = 'capture'`,
    )
      .bind('u-imp-acc-b')
      .first<{ id: string }>();
    expect(itemB?.id).toBeTruthy();

    const resolveTxARes = await postJson(
      `/api/me/personal/inbox/${itemB!.id}/resolve`,
      sidB,
      {
        same: true,
        replace: true,
        matchKind: 'transaction',
        matchId: txA.id,
      },
    );
    expect(resolveTxARes.status).toBe(404);

    // User A's transaction and inbox item remain untouched
    const txAStill = await env.DB.prepare(
      `SELECT id, amount FROM personal_transactions WHERE id = ? AND user_id = ?`,
    )
      .bind(txA.id, 'u-imp-acc-a')
      .first<{ id: string; amount: number }>();
    expect(txAStill).toEqual({ id: txA.id, amount: row.amount });
  });

  it('ignores unknown body/row fields on rows route and stores only expected draft and meta keys', async () => {
    const { sid } = await setupUser('u-imp-fields', 'FieldsUser');
    const wallet = await createVcbWallet(sid, 'u-imp-fields');
    const { row, fingerprint } = loadSampleRow();

    const createRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-fields-1',
      rowCount: 1,
      unreadableCount: 0,
      firstDate: row.date,
      lastDate: row.date,
      mapping: null,
      unexpectedTopLevel: 'should-be-ignored',
    });
    expect(createRes.status).toBe(201);
    const created = await json<ImportView>(createRes);

    const sendRes = await postJson(`/api/me/personal/imports/${created.id}/rows`, sid, {
      rows: [
        {
          ...row,
          extraSecret: 'leak-me',
          rawEmailBody: 'OTP 123456',
          userId: 'other-user',
          balance: 999_999_999,
        },
      ],
      answers: {
        wallets: { 'VCB 1111': wallet.id },
        noWallet: null,
        transferDestinations: {},
        categories: {},
        assets: {},
      },
      last: true,
      evilFlag: true,
      status: 'undone',
    });
    expect(sendRes.status).toBe(200);

    const stored = await env.DB.prepare(
      `SELECT draft, meta FROM personal_planned_items WHERE user_id = ? AND kind = 'capture'`,
    )
      .bind('u-imp-fields')
      .first<{ draft: string; meta: string }>();

    expect(stored).toBeTruthy();
    const draft = JSON.parse(stored!.draft) as Record<string, unknown>;
    const meta = JSON.parse(stored!.meta) as Record<string, unknown>;

    expect(Object.keys(draft).sort()).toEqual([
      'amount',
      'categoryId',
      'currency',
      'merchant',
      'note',
      'occurredAt',
      'tags',
      'time',
      'type',
      'walletId',
    ]);

    expect(Object.keys(meta).sort()).toEqual([
      'accountLast4',
      'balance',
      'clue',
      'explicitFields',
      'importId',
      'merchantKey',
      'needsAmount',
      'notPayment',
      'sheet',
      'source',
      'templateId',
      'trusted',
    ]);

    expect(meta.balance).toBeNull();
    expect(stored!.draft).not.toContain('leak-me');
    expect(stored!.draft).not.toContain('OTP 123456');
    expect(stored!.meta).not.toContain('leak-me');
    expect(stored!.meta).not.toContain('OTP 123456');
  });
});
