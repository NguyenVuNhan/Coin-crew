import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import {
  headerFingerprint,
  readRows,
  templateMapping,
  type ImportMapping,
  type ImportMappingResponse,
  type ImportRowsResult,
  type ImportView,
} from '@cc/core-capture';
import {
  parseDelimited,
  type CaptureDraft,
  type CaptureMeta,
  type CategoriesResponse,
  type ImportRow,
  type WalletDetailResponse,
} from '@cc/core';
import geminiCsv from './fixtures/gemini-sheet.csv?raw';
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

async function createWallet(sid: string, name: string) {
  return (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name,
        currency: 'VND',
        startAmount: 10_000_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;
}

function todayWindow(): string {
  return `d:${new Date().toISOString().slice(0, 10)}`;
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

describe('POST /api/me/personal/imports & /:id/rows', () => {
  it('creates an import and sends the 68-row fixture in 2 parts within the query budget', async () => {
    const userId = 'u-send-full';
    const { sid } = await setupUser(userId, 'FullSend');
    const { rows, fingerprint, firstDate, lastDate } = loadFixture();
    expect(rows).toHaveLength(68);

    const createRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-fixture-68',
      rowCount: rows.length,
      unreadableCount: 0,
      firstDate,
      lastDate,
      mapping: null,
    });
    expect(createRes.status).toBe(201);
    const created = await json<ImportView>(createRes);
    expect(created.status).toBe('sending');
    expect(created.sentCount).toBe(0);
    expect(created.waiting).toBe(0);
    expect(created.confirmed).toBe(0);

    // Part 1: 50 rows, measure query count <= 50
    const spyPart1 = vi.spyOn(env.DB, 'prepare');
    const part1Res = await postJson(`/api/me/personal/imports/${created.id}/rows`, sid, {
      rows: rows.slice(0, 50),
      last: false,
    });
    const part1Queries = spyPart1.mock.calls.length;
    spyPart1.mockRestore();

    expect(part1Res.status).toBe(200);
    const part1 = await json<ImportRowsResult>(part1Res);
    expect(part1.sent).toBe(50);
    expect(part1.skippedSeen).toBe(0);
    expect(part1.import.status).toBe('sending');
    expect(part1.import.sentCount).toBe(50);
    expect(part1.import.waiting).toBe(50);
    expect(part1Queries).toBeLessThanOrEqual(50);

    // Part 2: remaining 18 rows, last: true
    const spyPart2 = vi.spyOn(env.DB, 'prepare');
    const part2Res = await postJson(`/api/me/personal/imports/${created.id}/rows`, sid, {
      rows: rows.slice(50),
      last: true,
    });
    const part2Queries = spyPart2.mock.calls.length;
    spyPart2.mockRestore();

    expect(part2Res.status).toBe(200);
    const part2 = await json<ImportRowsResult>(part2Res);
    expect(part2.sent).toBe(18);
    expect(part2.skippedSeen).toBe(0);
    expect(part2.import.status).toBe('done');
    expect(part2.import.sentCount).toBe(68);
    expect(part2.import.waiting).toBe(68);
    expect(part2.import.confirmed).toBe(0);
    expect(part2Queries).toBeLessThanOrEqual(50);

    // Verify all 68 planned items are waiting with tags ['import', 'gemini'] and source 'sheet'
    const items = await env.DB.prepare(
      `SELECT id, status, draft, meta FROM personal_planned_items WHERE user_id = ? AND kind = 'capture'`,
    )
      .bind(userId)
      .all<{ id: string; status: string; draft: string; meta: string }>();

    expect(items.results).toHaveLength(68);
    for (const row of items.results) {
      expect(row.status).toBe('waiting');
      const draft = JSON.parse(row.draft) as CaptureDraft;
      const meta = JSON.parse(row.meta) as CaptureMeta;
      expect(draft.tags).toEqual(['import', 'gemini']);
      expect(meta.source).toBe('sheet');
      expect(meta.explicitFields).toBe(true);
      expect(meta.trusted).toBe(true);
      expect(meta.importId).toBe(created.id);
    }

    // Only one import exists
    const importCount = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM personal_imports WHERE user_id = ?`,
    )
      .bind(userId)
      .first<{ n: number }>();
    expect(importCount?.n).toBe(1);

    // Sending the same file again returns 409 ALREADY_IMPORTED with its id
    const dupRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-fixture-68',
      rowCount: rows.length,
      unreadableCount: 0,
      firstDate,
      lastDate,
      mapping: null,
    });
    expect(dupRes.status).toBe(409);
    const dupErr = await json<{ error: { code: string; id: string } }>(dupRes);
    expect(dupErr.error.code).toBe('ALREADY_IMPORTED');
    expect(dupErr.error.id).toBe(created.id);
  });

  it('resumes a sending import with the same rowsHash and skips already-sent rows (Review Focus 3)', async () => {
    const userId = 'u-send-resume';
    const { sid } = await setupUser(userId, 'Resume');
    const { rows, fingerprint, firstDate, lastDate } = loadFixture();

    const firstCreate = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'gemini',
        headerFingerprint: fingerprint,
        rowsHash: 'hash-resume-1',
        rowCount: rows.length,
        unreadableCount: 0,
        firstDate,
        lastDate,
        mapping: null,
      }),
    );

    // Send part 1 (30 rows) and drop before finishing
    const p1 = await json<ImportRowsResult>(
      await postJson(`/api/me/personal/imports/${firstCreate.id}/rows`, sid, {
        rows: rows.slice(0, 30),
        last: false,
      }),
    );
    expect(p1.sent).toBe(30);
    expect(p1.skippedSeen).toBe(0);

    // Re-create with same hash -> returns same import id, status sending
    const resumeRes = await postJson('/api/me/personal/imports', sid, {
      provider: 'gemini',
      headerFingerprint: fingerprint,
      rowsHash: 'hash-resume-1',
      rowCount: rows.length,
      unreadableCount: 0,
      firstDate,
      lastDate,
      mapping: null,
    });
    expect(resumeRes.status).toBe(200);
    const resumed = await json<ImportView>(resumeRes);
    expect(resumed.id).toBe(firstCreate.id);
    expect(resumed.status).toBe('sending');
    expect(resumed.waiting).toBe(30);

    // Re-send all 68 rows in 2 parts (50 + 18)
    const r1 = await json<ImportRowsResult>(
      await postJson(`/api/me/personal/imports/${resumed.id}/rows`, sid, {
        rows: rows.slice(0, 50),
        last: false,
      }),
    );
    expect(r1.skippedSeen).toBe(30);
    expect(r1.sent).toBe(20);

    const r2 = await json<ImportRowsResult>(
      await postJson(`/api/me/personal/imports/${resumed.id}/rows`, sid, {
        rows: rows.slice(50),
        last: true,
      }),
    );
    expect(r2.skippedSeen).toBe(0);
    expect(r2.sent).toBe(18);
    expect(r2.import.status).toBe('done');
    expect(r2.import.waiting).toBe(68);
    expect(r2.import.sentCount).toBe(68);

    const importCount = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM personal_imports WHERE user_id = ?`,
    )
      .bind(userId)
      .first<{ n: number }>();
    expect(importCount?.n).toBe(1);
  });

  it('creates asset SSISCA from answers and sets assetId and quantity 2530 (decimals 2) on the buy item', async () => {
    const userId = 'u-send-answers';
    const { sid } = await setupUser(userId, 'Answers');
    const vcbWallet = await createWallet(sid, 'VCB chính');
    const ssiWallet = await createWallet(sid, 'SSI');
    const infinaWallet = await createWallet(sid, 'Infina');

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const expenseCat = cats.find((c) => c.type === 'expense')!;

    const { rows, fingerprint, firstDate, lastDate } = loadFixture();
    // Pick the SSISCA buy row, one VCB expense row with category, one walletless row, and one Infina transfer with no to_wallet
    const ssiscaRow = rows.find((r) => r.type === 'buy' && r.asset === 'SSISCA')!;
    const vcbRow = rows.find((r) => r.wallet === 'VCB 1111' && r.type === 'expense' && r.category)!;
    const noWalletRow = rows.find((r) => r.wallet === null)!;
    const infinaRow = rows.find((r) => r.wallet === 'Infina' && r.type === 'transfer' && !r.toWallet)!;

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'gemini',
        headerFingerprint: fingerprint,
        rowsHash: 'hash-answers-1',
        rowCount: 4,
        unreadableCount: 0,
        firstDate,
        lastDate,
        mapping: null,
      }),
    );

    const res = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: [ssiscaRow, vcbRow, noWalletRow, infinaRow],
      answers: {
        wallets: {
          'VCB 1111': vcbWallet.id,
          SSI: ssiWallet.id,
          INFINA: infinaWallet.id,
        },
        noWallet: vcbWallet.id,
        transferDestinations: {
          INFINA: vcbWallet.id,
        },
        categories: {
          [vcbRow.category!.toUpperCase()]: expenseCat.id,
        },
        assets: {
          SSISCA: {
            create: {
              name: 'SSISCA',
              unit: 'CCQ',
              decimals: 2,
              groupName: 'ETF',
            },
          },
        },
      },
      last: true,
    });
    expect(res.status).toBe(200);
    const body = await json<ImportRowsResult>(res);
    expect(body.sent).toBe(4);
    expect(body.import.status).toBe('done');

    // Asset created in personal_assets
    const assetRow = await env.DB.prepare(
      `SELECT id, name, unit, decimals, group_name FROM personal_assets WHERE user_id = ? AND name = 'SSISCA'`,
    )
      .bind(userId)
      .first<{ id: string; name: string; unit: string; decimals: number; group_name: string }>();
    expect(assetRow).toBeDefined();
    expect(assetRow!.decimals).toBe(2);
    expect(assetRow!.unit).toBe('CCQ');

    const planned = await env.DB.prepare(
      `SELECT draft FROM personal_planned_items WHERE user_id = ? AND kind = 'capture'`,
    )
      .bind(userId)
      .all<{ draft: string }>();
    const drafts = planned.results.map((r) => JSON.parse(r.draft) as CaptureDraft);

    const buyDraft = drafts.find((d) => d.type === 'buy')!;
    expect(buyDraft.assetId).toBe(assetRow!.id);
    expect(buyDraft.quantity).toBe(2530);

    const transferDraft = drafts.find((d) => d.type === 'transfer')!;
    expect(transferDraft.walletId).toBe(infinaWallet.id);
    expect(transferDraft.toWalletId).toBe(vcbWallet.id);

    const noWalletDraft = drafts.find((d) => d.amount === noWalletRow.amount && d.currency === noWalletRow.currency)!;
    expect(noWalletDraft.walletId).toBe(vcbWallet.id);

    const vcbDraft = drafts.find((d) => d.amount === vcbRow.amount && d.merchant === vcbRow.description)!;
    expect(vcbDraft.walletId).toBe(vcbWallet.id);
    expect(vcbDraft.categoryId).toBe(expenseCat.id);

    // Remembered names persisted in personal_import_names
    const names = await env.DB.prepare(
      `SELECT kind, name_key, target_id FROM personal_import_names WHERE user_id = ?`,
    )
      .bind(userId)
      .all<{ kind: string; name_key: string; target_id: string }>();
    expect(names.results.some((n) => n.kind === 'wallet' && n.name_key === 'VCB 1111' && n.target_id === vcbWallet.id)).toBe(true);
    expect(names.results.some((n) => n.kind === 'to_wallet_default' && n.name_key === 'INFINA' && n.target_id === vcbWallet.id)).toBe(true);
  });

  it('refuses with 429 IMPORT_LIMIT and writes nothing when user daily allowance is exceeded', async () => {
    const userId = 'u-send-user-limit';
    const { sid } = await setupUser(userId, 'UserLimit');
    const { rows, fingerprint, firstDate, lastDate } = loadFixture();

    await env.DB.prepare(
      `INSERT INTO personal_capture_counters (scope, window, count) VALUES (?, ?, 2490)`,
    )
      .bind(`import:user:${userId}`, todayWindow())
      .run();

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'gemini',
        headerFingerprint: fingerprint,
        rowsHash: 'hash-user-limit',
        rowCount: 50,
        unreadableCount: 0,
        firstDate,
        lastDate,
        mapping: null,
      }),
    );

    const res = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: rows.slice(0, 50),
      last: true,
    });
    expect(res.status).toBe(429);
    const err = await json<{ error: { code: string; userLeft: number; appLeft: number } }>(res);
    expect(err.error.code).toBe('IMPORT_LIMIT');
    expect(err.error.userLeft).toBe(10);
    expect(err.error.appLeft).toBe(6000);

    const itemCount = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM personal_planned_items WHERE user_id = ?`,
    )
      .bind(userId)
      .first<{ n: number }>();
    expect(itemCount?.n).toBe(0);
  });

  it('refuses with 429 IMPORT_LIMIT and writes nothing when app-wide daily allowance is exceeded', async () => {
    const userId = 'u-send-app-limit';
    const { sid } = await setupUser(userId, 'AppLimit');
    const { rows, fingerprint, firstDate, lastDate } = loadFixture();

    await env.DB.prepare(
      `INSERT INTO personal_capture_counters (scope, window, count) VALUES ('import:all', ?, 5990)`,
    )
      .bind(todayWindow())
      .run();

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'gemini',
        headerFingerprint: fingerprint,
        rowsHash: 'hash-app-limit',
        rowCount: 50,
        unreadableCount: 0,
        firstDate,
        lastDate,
        mapping: null,
      }),
    );

    const res = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: rows.slice(0, 50),
      last: true,
    });
    expect(res.status).toBe(429);
    const err = await json<{ error: { code: string; userLeft: number; appLeft: number } }>(res);
    expect(err.error.code).toBe('IMPORT_LIMIT');
    expect(err.error.userLeft).toBe(2500);
    expect(err.error.appLeft).toBe(10);

    const itemCount = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM personal_planned_items WHERE user_id = ?`,
    )
      .bind(userId)
      .first<{ n: number }>();
    expect(itemCount?.n).toBe(0);
  });

  it('rejects a part with 51 rows with 413 TOO_LARGE', async () => {
    const userId = 'u-send-51';
    const { sid } = await setupUser(userId, 'TooMany');
    const { rows, fingerprint, firstDate, lastDate } = loadFixture();

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'gemini',
        headerFingerprint: fingerprint,
        rowsHash: 'hash-too-many',
        rowCount: 51,
        unreadableCount: 0,
        firstDate,
        lastDate,
        mapping: null,
      }),
    );

    const res = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: rows.slice(0, 51),
      last: true,
    });
    expect(res.status).toBe(413);
    const err = await json<{ error: { code: string } }>(res);
    expect(err.error.code).toBe('TOO_LARGE');
  });

  it('saves mapping on create, enforces user isolation, and writes duplicate flags', async () => {
    const ownerId = 'u-send-map-owner';
    const otherId = 'u-send-map-other';
    const { sid: ownerSid } = await setupUser(ownerId, 'Owner');
    const { sid: otherSid } = await setupUser(otherId, 'Other');
    const vcbWallet = await createWallet(ownerSid, 'VCB chính');

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(ownerSid)))
    ).categories;
    const cat = cats.find((c) => c.type === 'expense')!;

    // Seed a confirmed transaction matching line 2 (2026-11-16 19:24 expense 120000 VCB 1111)
    const txRes = await postJson('/api/me/personal/transactions', ownerSid, {
      type: 'expense',
      walletId: vcbWallet.id,
      categoryId: cat.id,
      amount: 120_000,
      date: '2026-11-16',
      time: '19:24',
      note: 'Thay nhớt xe',
      tags: [],
    });
    expect(txRes.status).toBe(201);
    const txId = (await json<{ entries: { id: string }[] }>(txRes)).entries[0]!.id;

    const { rows } = loadFixture();
    const mapping: ImportMapping = {
      columns: { date: 0, description: 1, reference: 4 },
      amountStyle: 'in_out',
      outColumn: 2,
      inColumn: 3,
      numberStyle: 'vi',
      dateOrder: 'dmy',
      walletForAll: null,
    };
    const fp = 'ngay|mo ta|no|co|ref';

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', ownerSid, {
        provider: 'sheet',
        headerFingerprint: fp,
        rowsHash: 'hash-map-iso',
        rowCount: 1,
        unreadableCount: 0,
        firstDate: '2026-11-16',
        lastDate: '2026-11-16',
        mapping,
      }),
    );

    // Owner gets saved mapping; other user gets null
    const ownerMap = await json<ImportMappingResponse>(
      await call(`/api/me/personal/imports/mapping/${encodeURIComponent(fp)}`, as(ownerSid)),
    );
    expect(ownerMap.mapping).toEqual(mapping);

    const otherMap = await json<ImportMappingResponse>(
      await call(`/api/me/personal/imports/mapping/${encodeURIComponent(fp)}`, as(otherSid)),
    );
    expect(otherMap.mapping).toBeNull();

    // Other user cannot send rows to owner's import
    const otherSend = await postJson(`/api/me/personal/imports/${imp.id}/rows`, otherSid, {
      rows: [rows[0]!],
      last: true,
    });
    expect(otherSend.status).toBe(404);

    // Owner sends line 2 -> sheet provider gets ['import'] tag and duplicate flag
    const sendRes = await postJson(`/api/me/personal/imports/${imp.id}/rows`, ownerSid, {
      rows: [rows[0]!],
      answers: {
        wallets: { 'VCB 1111': vcbWallet.id },
        noWallet: null,
        transferDestinations: {},
        categories: {},
        assets: {},
      },
      last: true,
    });
    expect(sendRes.status).toBe(200);
    const sendBody = await json<ImportRowsResult>(sendRes);
    expect(sendBody.sent).toBe(1);

    const planned = await env.DB.prepare(
      `SELECT id, draft FROM personal_planned_items WHERE user_id = ? AND kind = 'capture'`,
    )
      .bind(ownerId)
      .first<{ id: string; draft: string }>();
    expect(planned).toBeDefined();
    expect((JSON.parse(planned!.draft) as CaptureDraft).tags).toEqual(['import']);

    const flags = await env.DB.prepare(
      `SELECT match_kind, match_id FROM personal_capture_flags WHERE item_id = ?`,
    )
      .bind(planned!.id)
      .all<{ match_kind: string; match_id: string }>();
    expect(flags.results).toEqual([{ match_kind: 'transaction', match_id: txId }]);
  });

  it('creates wallets and categories inline on part 1, remembers them, and stores meta.sheet names', async () => {
    const userId = 'u-send-inline-create';
    const { sid } = await setupUser(userId, 'InlineCreate');
    const { rows, fingerprint, firstDate, lastDate } = loadFixture();

    const expenseRow = rows.find((r) => r.wallet === 'VCB 1111' && r.type === 'expense' && r.category)!;
    const transferRow = rows.find((r) => r.type === 'transfer' && r.wallet === 'VCB 1111' && r.toWallet === 'ACB 3333')!;
    const buyRow = rows.find((r) => r.type === 'buy' && r.asset === 'SSISCA')!;

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'gemini',
        headerFingerprint: fingerprint,
        rowsHash: 'hash-inline-create-1',
        rowCount: 3,
        unreadableCount: 0,
        firstDate,
        lastDate,
        mapping: null,
      }),
    );

    const spy = vi.spyOn(env.DB, 'prepare');
    const res = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows: [expenseRow, transferRow, buyRow],
      answers: {
        wallets: {
          'VCB 1111': { create: { name: 'VCB Mới', currency: 'VND', kind: 'everyday' } },
          'ACB 3333': { create: { name: 'ACB Mới' } },
          SSI: { create: { name: 'SSI Chứng khoán', currency: 'VND', kind: 'investment' } },
        },
        noWallet: null,
        transferDestinations: {},
        categories: {
          [`expense:${expenseRow.category!.toUpperCase()}`]: {
            create: { name: 'Xe cộ mới', type: 'expense' },
          },
        },
        assets: {},
      },
      last: true,
    });
    const queryCount = spy.mock.calls.length;
    spy.mockRestore();

    expect(res.status).toBe(200);
    expect(queryCount).toBeLessThanOrEqual(50);

    // Wallets created with startAmount = 0 and startDate = import.firstDate
    const wallets = await env.DB.prepare(
      `SELECT w.id, w.name, w.currency, w.start_amount, w.start_date, w.is_default, s.kind
       FROM personal_wallets w
       LEFT JOIN personal_wallet_settings s ON s.wallet_id = w.id
       WHERE w.user_id = ?
       ORDER BY s.sort_order ASC`,
    )
      .bind(userId)
      .all<{
        id: string;
        name: string;
        currency: string;
        start_amount: number;
        start_date: string;
        is_default: number;
        kind: string;
      }>();
    expect(wallets.results).toHaveLength(3);
    expect(wallets.results[0]).toMatchObject({
      name: 'VCB Mới',
      currency: 'VND',
      start_amount: 0,
      start_date: firstDate,
      is_default: 1,
      kind: 'everyday',
    });
    expect(wallets.results[2]).toMatchObject({
      name: 'SSI Chứng khoán',
      currency: 'VND',
      start_amount: 0,
      start_date: firstDate,
      is_default: 0,
      kind: 'investment',
    });

    // Category created
    const createdCat = await env.DB.prepare(
      `SELECT id, name, type FROM personal_categories WHERE user_id = ? AND name = 'Xe cộ mới'`,
    )
      .bind(userId)
      .first<{ id: string; name: string; type: string }>();
    expect(createdCat).toBeDefined();
    expect(createdCat!.type).toBe('expense');

    // Remembered in personal_import_names
    const names = await env.DB.prepare(
      `SELECT kind, name_key, target_id FROM personal_import_names WHERE user_id = ?`,
    )
      .bind(userId)
      .all<{ kind: string; name_key: string; target_id: string }>();
    expect(
      names.results.some(
        (n) => n.kind === 'wallet' && n.name_key === 'VCB 1111' && n.target_id === wallets.results[0]!.id,
      ),
    ).toBe(true);
    expect(
      names.results.some(
        (n) => n.kind === 'category' && n.target_id === createdCat!.id,
      ),
    ).toBe(true);

    // Items have draft fields set and meta.sheet populated
    const planned = await env.DB.prepare(
      `SELECT draft, meta FROM personal_planned_items WHERE user_id = ? AND kind = 'capture'`,
    )
      .bind(userId)
      .all<{ draft: string; meta: string }>();
    expect(planned.results).toHaveLength(3);

    const parsed = planned.results.map((r) => ({
      draft: JSON.parse(r.draft) as CaptureDraft,
      meta: JSON.parse(r.meta) as CaptureMeta,
    }));

    const expItem = parsed.find((p) => p.draft.type === 'expense')!;
    expect(expItem.draft.walletId).toBe(wallets.results[0]!.id);
    expect(expItem.draft.categoryId).toBe(createdCat!.id);
    expect(expItem.meta.sheet).toEqual({
      wallet: 'VCB 1111',
      toWallet: null,
      category: expenseRow.category,
      asset: null,
    });

    const trItem = parsed.find((p) => p.draft.type === 'transfer')!;
    expect(trItem.draft.walletId).toBe(wallets.results[0]!.id);
    expect(trItem.draft.toWalletId).toBe(wallets.results[1]!.id);
    expect(trItem.meta.sheet).toEqual({
      wallet: 'VCB 1111',
      toWallet: 'ACB 3333',
      category: null,
      asset: null,
    });

    const buyItem = parsed.find((p) => p.draft.type === 'buy')!;
    expect(buyItem.draft.walletId).toBe(wallets.results[2]!.id);
    expect(buyItem.meta.sheet).toEqual({
      wallet: 'SSI',
      toWallet: null,
      category: null,
      asset: 'SSISCA',
      quantity: '25.3',
    });
  });
});
