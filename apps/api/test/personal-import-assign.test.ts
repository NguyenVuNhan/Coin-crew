import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { CaptureDraft, CategoriesResponse, ImportRow, WalletDetailResponse } from '@cc/core';
import type { ImportAssignResult, ImportView } from '@cc/core-capture';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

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
        startAmount: 1_000_000,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;
}

afterEach(async () => {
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
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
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

describe('POST /api/me/personal/imports/:id/assign', () => {
  it('assigns wallet, to_wallet, and category on matching waiting items with empty fields, remembers names, and stays within query budget', async () => {
    const ownerId = 'u-imp-assign-owner';
    const otherId = 'u-imp-assign-other';
    const { sid: ownerSid } = await setupUser(ownerId, 'Owner');
    const { sid: otherSid } = await setupUser(otherId, 'Other');

    const vcb = await createWallet(ownerSid, 'VCB chính');
    const acb = await createWallet(ownerSid, 'ACB phụ');
    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(ownerSid)))
    ).categories;
    const foodCat = cats.find((c) => c.type === 'expense')!;

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', ownerSid, {
        provider: 'sheet',
        headerFingerprint: 'date|amount',
        rowsHash: 'hash-assign-1',
        rowCount: 4,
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
        wallet: 'vcb 1111',
        toWallet: null,
        category: 'An uong',
        description: 'Cơm',
        asset: null,
        quantity: null,
        reference: 'A-2',
        warnings: [],
      },
      {
        line: 4,
        date: '2026-11-22',
        time: '15:00',
        type: 'transfer',
        amount: 200_000,
        currency: 'VND',
        wallet: 'VCB 1111',
        toWallet: 'ACB 3333',
        category: null,
        description: 'Chuyển khoản',
        asset: null,
        quantity: null,
        reference: 'A-3',
        warnings: [],
      },
      {
        line: 5,
        date: '2026-11-22',
        time: '16:00',
        type: 'expense',
        amount: 70_000,
        currency: 'VND',
        wallet: 'Other Bank',
        toWallet: null,
        category: 'Khác',
        description: 'Khác',
        asset: null,
        quantity: null,
        reference: 'A-4',
        warnings: [],
      },
    ];

    const sendRes = await postJson(`/api/me/personal/imports/${imp.id}/rows`, ownerSid, {
      rows,
      last: true,
    });
    expect(sendRes.status).toBe(200);

    // Other user gets 404
    const otherRes = await postJson(`/api/me/personal/imports/${imp.id}/assign`, otherSid, {
      kind: 'wallet',
      nameKey: 'VCB 1111',
      targetId: vcb.id,
    });
    expect(otherRes.status).toBe(404);

    // Assign wallet 'VCB 1111' -> updates 3 items (lines 2, 3, 4)
    const spy = vi.spyOn(env.DB, 'prepare');
    const walletRes = await postJson(`/api/me/personal/imports/${imp.id}/assign`, ownerSid, {
      kind: 'wallet',
      nameKey: 'VCB 1111',
      targetId: vcb.id,
    });
    const queryCount = spy.mock.calls.length;
    spy.mockRestore();

    expect(walletRes.status).toBe(200);
    expect(await json<ImportAssignResult>(walletRes)).toEqual({ updated: 3 });
    expect(queryCount).toBeLessThanOrEqual(50);

    // Re-running wallet assign updates 0 because walletId is no longer empty
    const walletRes2 = await postJson(`/api/me/personal/imports/${imp.id}/assign`, ownerSid, {
      kind: 'wallet',
      nameKey: 'VCB 1111',
      targetId: acb.id,
    });
    expect(walletRes2.status).toBe(200);
    expect(await json<ImportAssignResult>(walletRes2)).toEqual({ updated: 0 });

    // Assign to_wallet 'ACB 3333' -> updates 1 transfer item (line 4)
    const toWalletRes = await postJson(`/api/me/personal/imports/${imp.id}/assign`, ownerSid, {
      kind: 'to_wallet',
      nameKey: 'ACB 3333',
      targetId: acb.id,
    });
    expect(toWalletRes.status).toBe(200);
    expect(await json<ImportAssignResult>(toWalletRes)).toEqual({ updated: 1 });

    // Assign category 'AN UONG' -> updates 2 expense items (lines 2, 3)
    const catRes = await postJson(`/api/me/personal/imports/${imp.id}/assign`, ownerSid, {
      kind: 'category',
      nameKey: 'AN UONG',
      targetId: foodCat.id,
    });
    expect(catRes.status).toBe(200);
    expect(await json<ImportAssignResult>(catRes)).toEqual({ updated: 2 });

    // Verify drafts in DB
    const items = await env.DB.prepare(
      `SELECT draft FROM personal_planned_items WHERE user_id = ? AND kind = 'capture' ORDER BY due_on ASC`,
    )
      .bind(ownerId)
      .all<{ draft: string }>();
    const drafts = items.results.map((r) => JSON.parse(r.draft) as CaptureDraft);

    expect(drafts.filter((d) => d.walletId === vcb.id)).toHaveLength(3);
    expect(drafts.find((d) => d.type === 'transfer')?.toWalletId).toBe(acb.id);
    expect(drafts.filter((d) => d.categoryId === foodCat.id)).toHaveLength(2);
    expect(drafts.find((d) => d.amount === 70_000)?.walletId).toBeNull();

    // Verify personal_import_names remembered entries
    const names = await env.DB.prepare(
      `SELECT kind, name_key, target_id FROM personal_import_names WHERE user_id = ?`,
    )
      .bind(ownerId)
      .all<{ kind: string; name_key: string; target_id: string }>();
    expect(
      names.results.some((n) => n.kind === 'wallet' && n.name_key === 'ACB 3333' && n.target_id === acb.id),
    ).toBe(true);
    expect(
      names.results.some(
        (n) => n.kind === 'category' && n.name_key === 'expense:AN UONG' && n.target_id === foodCat.id,
      ),
    ).toBe(true);
  });

  it('assigns asset (and parses sheet quantity) on matching waiting buy/sell items', async () => {
    const ownerId = 'u-imp-assign-asset';
    const { sid } = await setupUser(ownerId, 'AssetOwner');

    const assetRes = await postJson('/api/me/personal/assets', sid, {
      name: 'E1VFVN30',
      unit: 'CCQ',
      groupName: 'Quỹ',
      decimals: 2,
    });
    expect(assetRes.status).toBe(201);
    const { asset } = await json<{ asset: { id: string } }>(assetRes);

    const imp = await json<ImportView>(
      await postJson('/api/me/personal/imports', sid, {
        provider: 'sheet',
        headerFingerprint: 'date|amount|asset',
        rowsHash: 'hash-assign-asset-1',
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
        time: '09:30',
        type: 'buy',
        amount: 5_000_000,
        currency: 'VND',
        wallet: 'SSI',
        toWallet: null,
        category: null,
        description: 'Mua quỹ',
        asset: 'VN30 ETF',
        quantity: '25.5',
        reference: 'TR-1',
        warnings: [],
      },
      {
        line: 3,
        date: '2026-11-21',
        time: '10:00',
        type: 'sell',
        amount: 2_000_000,
        currency: 'VND',
        wallet: 'SSI',
        toWallet: null,
        category: null,
        description: 'Bán quỹ',
        asset: 'vn30 etf',
        quantity: null,
        reference: 'TR-2',
        warnings: [],
      },
    ];

    const sendRes = await postJson(`/api/me/personal/imports/${imp.id}/rows`, sid, {
      rows,
      last: true,
    });
    expect(sendRes.status).toBe(200);

    const assignRes = await postJson(`/api/me/personal/imports/${imp.id}/assign`, sid, {
      kind: 'asset',
      nameKey: 'VN30 ETF',
      targetId: asset.id,
    });
    expect(assignRes.status).toBe(200);
    expect(await json<ImportAssignResult>(assignRes)).toEqual({ updated: 2 });

    const items = await env.DB.prepare(
      `SELECT draft FROM personal_planned_items WHERE user_id = ? AND kind = 'capture' ORDER BY due_on ASC`,
    )
      .bind(ownerId)
      .all<{ draft: string }>();
    const drafts = items.results.map((r) => JSON.parse(r.draft) as CaptureDraft);
    expect(drafts).toHaveLength(2);
    expect(drafts[0]!.assetId).toBe(asset.id);
    expect(drafts[0]!.quantity).toBe(2550);
    expect(drafts[1]!.assetId).toBe(asset.id);
    expect(drafts[1]!.quantity).toBeNull();
  });

  it('rejects requests when personal mode is off', async () => {
    const sid = await memberSid('u-imp-assign-off', 'OffUser');
    const res = await postJson('/api/me/personal/imports/imp-missing/assign', sid, {
      kind: 'wallet',
      nameKey: 'VCB 1111',
      targetId: 'w-1',
    });
    expect(res.status).toBe(403);
  });
});
