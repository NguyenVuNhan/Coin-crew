import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import {
  headerFingerprint,
  readRows,
  templateMapping,
  type ImportCheckResult,
  type ImportMapping,
  type ImportMappingResponse,
} from '@cc/core-capture';
import { parseDelimited, type CategoriesResponse, type ImportRow, type WalletDetailResponse } from '@cc/core';
import geminiCsv from './fixtures/gemini-sheet.csv?raw';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function loadFixture(): { rows: ImportRow[]; fingerprint: string } {
  const grid = parseDelimited(geminiCsv);
  const { rows } = readRows(grid, templateMapping(), { headerRow: 0 });
  return { rows, fingerprint: headerFingerprint(grid[0]!) };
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

const PERSONAL_TABLES = [
  'personal_imports',
  'personal_import_items',
  'personal_import_replaced',
  'personal_import_mappings',
  'personal_import_names',
  'personal_capture_flags',
  'personal_capture_raw',
  'personal_capture_seen',
  'personal_capture_counters',
  'personal_planned_items',
  'personal_transactions',
  'personal_assets',
  'personal_wallets',
  'personal_categories',
] as const;

async function snapshotTableCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of PERSONAL_TABLES) {
    const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>();
    counts[table] = row?.n ?? 0;
  }
  return counts;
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
  await env.DB.prepare('DELETE FROM transaction_shares').run();
  await env.DB.prepare('DELETE FROM transactions').run();
  await env.DB.prepare('DELETE FROM participants').run();
  await env.DB.prepare('DELETE FROM trips').run();
});

describe('POST /api/me/personal/imports/check', () => {
  it('(a) checks all 68 fixture rows on a fresh account within query budget', async () => {
    const { sid } = await setupUser('u-imp-fresh', 'Fresh');
    const { rows, fingerprint } = loadFixture();
    expect(rows).toHaveLength(68);

    const prepareSpy = vi.spyOn(env.DB, 'prepare');
    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rows,
    });

    expect(res.status).toBe(200);
    const body = await json<ImportCheckResult>(res);

    expect(body.rows).toHaveLength(68);
    // Within-file likely duplicates on a fresh account (unmapped wallets):
    // - line 51 (buy 1M no time) matches line 50 (transfer 1M 15:12, same day)
    // - line 53 (expense 500k 17:23 VCB 1111) matches line 52 (expense 500k 17:22 VCB 1111, 1 min apart)
    // - line 68 (expense 1M 18:45) matches line 67 (transfer 1M 18:40, 5 min apart)
    const withinFileDups = body.rows.filter((r) => r.status === 'duplicate');
    expect(withinFileDups.map((r) => ({ line: r.line, dupLine: r.duplicateOf?.line }))).toEqual([
      { line: 51, dupLine: 50 },
      { line: 53, dupLine: 52 },
      { line: 68, dupLine: 67 },
    ]);
    expect(
      body.rows
        .filter((r) => ![51, 53, 68].includes(r.line))
        .every((r) => r.status === 'new'),
    ).toBe(true);

    // VCB 1111 appears in 44 rows as wallet + 1 row as to_wallet (Tikop -> VCB 1111) = 45
    const vcb = body.unknown.wallets.find((w) => w.nameKey === 'VCB 1111');
    expect(vcb).toBeDefined();
    expect(vcb!.count).toBe(45);
    expect(vcb!.suggestedWalletId).toBeNull();

    // Destination-only wallets from transfers are also listed so the user can map them
    expect(body.unknown.wallets.find((w) => w.nameKey === 'CASH')).toBeDefined();
    expect(body.unknown.wallets.find((w) => w.nameKey === 'ACB 4444')).toBeDefined();

    expect(body.unknown.noWalletCount).toBe(5);
    expect(body.unknown.transferNoDestination).toEqual([
      { fromNameKey: 'INFINA', count: 6, suggestedWalletId: null },
    ]);

    const ssisca = body.unknown.assets.find((a) => a.name === 'SSISCA');
    expect(ssisca).toEqual({ name: 'SSISCA', count: 1, suggestedAssetId: null });

    expect(body.allowance).toEqual({ userLeft: 2500, appLeft: 6000 });
    expect(prepareSpy.mock.calls.length).toBeLessThanOrEqual(15);
  });

  it('(b) flags a confirmed expense on the linked VCB wallet as duplicate transaction', async () => {
    const userId = 'u-imp-dup-tx';
    const { sid } = await setupUser(userId, 'DupTx');
    const vcbWallet = await createVcbWallet(sid, userId);

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const cat = cats.find((c) => c.type === 'expense')!;

    const createRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: vcbWallet.id,
      categoryId: cat.id,
      amount: 120_000,
      date: '2026-11-16',
      time: '19:24',
      note: 'Thay nhớt xe',
      tags: [],
    });
    expect(createRes.status).toBe(201);
    const created = await json<{ entries: { id: string }[] }>(createRes);
    const createdId = created.entries[0]!.id;

    const { rows, fingerprint } = loadFixture();
    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rows,
    });
    expect(res.status).toBe(200);
    const body = await json<ImportCheckResult>(res);

    // Row line 2 is 2026-11-16 19:24 expense 120000 VCB 1111
    const oilRow = body.rows.find((r) => r.line === 2)!;
    expect(oilRow.status).toBe('duplicate');
    expect(oilRow.duplicateOf).toEqual({
      kind: 'transaction',
      id: createdId,
      conflict: false,
    });

    // VCB 1111 should be suggested to the bank-linked VCB wallet
    const vcbUnknown = body.unknown.wallets.find((w) => w.nameKey === 'VCB 1111');
    expect(vcbUnknown?.suggestedWalletId).toBe(vcbWallet.id);
  });

  it('(c) flags a group payment the owner made of 42000 on 2026-11-19 as group_payment', async () => {
    const userId = 'u-imp-group-pay';
    const { sid } = await setupUser(userId, 'GroupPay');

    await env.DB.prepare(
      `INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at)
       VALUES ('t-badminton', '5AM Badminton', 'VND', 1, ?, 'gtok-bad', 'vtok-bad', 0, '2026-11-01T00:00:00.000Z')`,
    )
      .bind(userId)
      .run();
    await env.DB.prepare(
      `INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at)
       VALUES ('p-me', 't-badminton', 'Me', 'me', ?, 'active', 0, '2026-11-01T00:00:00.000Z'),
              ('p-friend', 't-badminton', 'Friend', 'friend', NULL, 'active', 1, '2026-11-01T00:00:00.000Z')`,
    )
      .bind(userId)
      .run();
    await env.DB.prepare(
      `INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, amount_confirmed, currency, spent_on, payer_id, to_id, split_mode, status, created_by_participant_id, created_at, updated_at)
       VALUES ('gp-1', 'gp-1', NULL, 1, 't-badminton', 'payment', 'Badminton settle', 42000, 42000, 'VND', '2026-11-19', 'p-me', 'p-friend', 'equal', 'confirmed', 'p-me', '2026-11-19T08:00:00.000Z', '2026-11-19T08:00:00.000Z')`,
    ).run();

    const { rows, fingerprint } = loadFixture();
    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rows,
    });
    expect(res.status).toBe(200);
    const body = await json<ImportCheckResult>(res);

    // Line 8: 2026-11-19 08:07 expense 42000 VND VCB 1111 "Payee - 5AM badminton settle"
    const badmintonRow = body.rows.find((r) => r.line === 8)!;
    expect(badmintonRow.status).toBe('duplicate');
    expect(badmintonRow.duplicateOf).toEqual({
      kind: 'group_payment',
      id: 'gp-1',
      conflict: false,
    });
  });

  it('(d) flags a confirmed expense 2000000 on VCB 2026-11-19 as conflict against VCB->ACB transfer', async () => {
    const userId = 'u-imp-conflict';
    const { sid } = await setupUser(userId, 'Conflict');
    const vcbWallet = await createVcbWallet(sid, userId);

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const cat = cats.find((c) => c.type === 'expense')!;

    const createRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: vcbWallet.id,
      categoryId: cat.id,
      amount: 2_000_000,
      date: '2026-11-19',
      time: '08:13',
      note: 'Chuyển khoản ACB',
      tags: [],
    });
    expect(createRes.status).toBe(201);
    const created = await json<{ entries: { id: string }[] }>(createRes);
    const createdId = created.entries[0]!.id;

    const { rows, fingerprint } = loadFixture();
    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rows,
    });
    expect(res.status).toBe(200);
    const body = await json<ImportCheckResult>(res);

    // Line 10: 2026-11-19 08:13 transfer 2000000 VND VCB 1111 -> ACB 3333
    const transferRow = body.rows.find((r) => r.line === 10)!;
    expect(transferRow.status).toBe('duplicate');
    expect(transferRow.duplicateOf).toEqual({
      kind: 'transaction',
      id: createdId,
      conflict: true,
    });
  });

  it('(e) marks the second of two identical rows as in_file_repeat', async () => {
    const { sid } = await setupUser('u-imp-repeat', 'Repeat');
    const { rows, fingerprint } = loadFixture();
    const first = rows[0]!;
    const duplicateRow: ImportRow = { ...first, line: 99 };

    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rows: [first, duplicateRow],
    });
    expect(res.status).toBe(200);
    const body = await json<ImportCheckResult>(res);

    expect(body.rows).toHaveLength(2);
    expect(body.rows[0]!.status).toBe('new');
    expect(body.rows[1]!.status).toBe('in_file_repeat');
    expect(body.rows[1]!.refKey).toBe(body.rows[0]!.refKey);
  });

  it('(f) rejects more than 200 rows with 413 TOO_LARGE', async () => {
    const { sid } = await setupUser('u-imp-large', 'Large');
    const { rows, fingerprint } = loadFixture();
    const base = rows[0]!;
    const tooMany: ImportRow[] = Array.from({ length: 201 }, (_, idx) => ({
      ...base,
      line: idx + 2,
      reference: `REF-${idx}`,
    }));

    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rows: tooMany,
    });
    expect(res.status).toBe(413);
    const err = await json<{ error: { code: string } }>(res);
    expect(err.error.code).toBe('TOO_LARGE');
  });

  it('(g) writes nothing to any personal table', async () => {
    const { sid } = await setupUser('u-imp-ro', 'ReadOnly');
    const { rows, fingerprint } = loadFixture();

    const before = await snapshotTableCounts();
    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rows,
    });
    expect(res.status).toBe(200);
    const after = await snapshotTableCounts();

    expect(after).toEqual(before);
  });

  it('marks rows already in personal_capture_seen as seen and omits remembered wallets from unknown', async () => {
    const userId = 'u-imp-seen';
    const { sid } = await setupUser(userId, 'Seen');
    const vcbWallet = await createVcbWallet(sid, userId);

    const { rows, fingerprint } = loadFixture();
    const first = rows[0]!; // VCB 1111, ref 40309535656
    await env.DB.prepare(
      `INSERT INTO personal_capture_seen (user_id, ref_key, seen_at)
       VALUES (?, ?, '2026-11-20T00:00:00.000Z')`,
    )
      .bind(userId, 'sheet:VCB 1111:40309535656')
      .run();

    await env.DB.prepare(
      `INSERT INTO personal_import_names (user_id, kind, name_key, target_id, updated_at)
       VALUES (?, 'wallet', 'VCB 1111', ?, '2026-11-20T00:00:00.000Z')`,
    )
      .bind(userId, vcbWallet.id)
      .run();

    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rows: [first, rows[1]!],
    });
    expect(res.status).toBe(200);
    const body = await json<ImportCheckResult>(res);

    expect(body.rows[0]!.status).toBe('seen');
    expect(body.rows[1]!.status).toBe('new');
    // VCB 1111 is remembered in personal_import_names so it is not in unknown.wallets
    expect(body.unknown.wallets.find((w) => w.nameKey === 'VCB 1111')).toBeUndefined();
  });

  it('flags within-file likely duplicates (5 min apart, different refs) with duplicateOf.kind item and line', async () => {
    const userId = 'u-imp-within-5m';
    const { sid } = await setupUser(userId, 'Within5m');
    await createVcbWallet(sid, userId);

    const baseRow: ImportRow = {
      line: 2,
      date: '2026-11-26',
      time: '17:20',
      type: 'expense',
      amount: 500_000,
      currency: 'VND',
      wallet: 'VCB 1111',
      toWallet: null,
      category: 'Other',
      description: 'Wedding gift',
      asset: null,
      quantity: null,
      reference: 'REF-AAA',
      warnings: [],
    };
    const secondRow: ImportRow = {
      ...baseRow,
      line: 3,
      time: '17:25',
      reference: 'REF-BBB',
    };

    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'gemini',
      headerFingerprint: 'date|time|type|amount',
      rows: [baseRow, secondRow],
    });
    expect(res.status).toBe(200);
    const body = await json<ImportCheckResult>(res);

    expect(body.rows).toHaveLength(2);
    expect(body.rows[0]!.status).toBe('new');
    expect(body.rows[1]!.status).toBe('duplicate');
    expect(body.rows[1]!.duplicateOf).toEqual({
      kind: 'item',
      id: 'line:2',
      conflict: false,
      line: 2,
    });
  });

  it('flags within-file likely duplicates without times on the same day', async () => {
    const userId = 'u-imp-within-notime';
    const { sid } = await setupUser(userId, 'WithinNoTime');
    await createVcbWallet(sid, userId);

    const row1: ImportRow = {
      line: 2,
      date: '2026-11-26',
      time: null,
      type: 'expense',
      amount: 250_000,
      currency: 'VND',
      wallet: 'VCB 1111',
      toWallet: null,
      category: 'Food',
      description: 'Lunch',
      asset: null,
      quantity: null,
      reference: 'REF-1',
      warnings: [],
    };
    const row2: ImportRow = {
      ...row1,
      line: 3,
      reference: 'REF-2',
    };

    const res = await postJson('/api/me/personal/imports/check', sid, {
      provider: 'sheet',
      headerFingerprint: 'date|amount',
      rows: [row1, row2],
    });
    expect(res.status).toBe(200);
    const body = await json<ImportCheckResult>(res);

    expect(body.rows).toHaveLength(2);
    expect(body.rows[0]!.status).toBe('new');
    expect(body.rows[1]!.status).toBe('duplicate');
    expect(body.rows[1]!.duplicateOf).toEqual({
      kind: 'item',
      id: 'line:2',
      conflict: false,
      line: 2,
    });
  });
});

describe('GET /api/me/personal/imports/mapping/:fingerprint', () => {
  it('returns the saved mapping for the owner and null for another user', async () => {
    const ownerId = 'u-imp-map-owner';
    const otherId = 'u-imp-map-other';
    const { sid: ownerSid } = await setupUser(ownerId, 'Owner');
    const { sid: otherSid } = await setupUser(otherId, 'Other');

    const fp = 'ngay giao dich|noi dung|ghi no|ghi co|so tham chieu';
    const saved: ImportMapping = {
      columns: { date: 0, description: 1, reference: 4 },
      amountStyle: 'in_out',
      outColumn: 2,
      inColumn: 3,
      numberStyle: 'vi',
      dateOrder: 'dmy',
      walletForAll: null,
    };

    const beforeRes = await call(
      `/api/me/personal/imports/mapping/${encodeURIComponent(fp)}`,
      as(ownerSid),
    );
    expect(beforeRes.status).toBe(200);
    expect(await json<ImportMappingResponse>(beforeRes)).toEqual({ mapping: null });

    await env.DB.prepare(
      `INSERT INTO personal_import_mappings (user_id, header_fingerprint, mapping, updated_at)
       VALUES (?, ?, ?, '2026-11-20T00:00:00.000Z')`,
    )
      .bind(ownerId, fp, JSON.stringify(saved))
      .run();

    const ownerRes = await call(
      `/api/me/personal/imports/mapping/${encodeURIComponent(fp)}`,
      as(ownerSid),
    );
    expect(ownerRes.status).toBe(200);
    expect(await json<ImportMappingResponse>(ownerRes)).toEqual({ mapping: saved });

    const otherRes = await call(
      `/api/me/personal/imports/mapping/${encodeURIComponent(fp)}`,
      as(otherSid),
    );
    expect(otherRes.status).toBe(200);
    expect(await json<ImportMappingResponse>(otherRes)).toEqual({ mapping: null });
  });
});
