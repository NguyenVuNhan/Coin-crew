import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  AllocKindResponse,
  AllocKindsResponse,
  AllocWalletResponse,
  AllocWalletsResponse,
  CategoriesResponse,
  WalletDetailResponse,
  WalletDetailView,
  WalletRateResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

function setVnDate(ymd: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${ymd}T08:00:00.000Z`));
}

async function setupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  return { sid };
}

async function createAsset(
  sid: string,
  input: { name: string; unit: string; groupName: string; decimals?: number },
) {
  const res = await postJson('/api/me/personal/assets', sid, {
    name: input.name,
    unit: input.unit,
    groupName: input.groupName,
    decimals: input.decimals ?? 2,
  });
  expect(res.status).toBe(201);
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_wallet_rates').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_services').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_lines').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plans').run();
  await env.DB.prepare('DELETE FROM personal_alloc_wallets').run();
  await env.DB.prepare('DELETE FROM personal_alloc_kinds').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_asset_counts').run();
  await env.DB.prepare('DELETE FROM personal_assets').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('personal allocation settings & wallet rate routes', () => {
  it('lazily creates kinds matching distinct personal_assets.group_name on first read and stays idempotent', async () => {
    const { sid } = await setupUser('u-alloc-lazy', 'Lazy');
    await createAsset(sid, { name: 'Bitcoin', unit: 'BTC', groupName: 'Crypto', decimals: 8 });
    await createAsset(sid, { name: 'Ethereum', unit: 'ETH', groupName: 'Crypto', decimals: 8 });
    await createAsset(sid, { name: 'VNM', unit: 'cp', groupName: 'Cổ phiếu', decimals: 0 });
    await createAsset(sid, { name: 'E1VFVN30', unit: 'ccq', groupName: 'ETF', decimals: 2 });

    const first = await call('/api/me/personal/allocation/kinds', as(sid));
    expect(first.status).toBe(200);
    const body1 = await json<AllocKindsResponse>(first);
    expect(body1.kinds.map((k) => ({ name: k.name, assetGroupName: k.assetGroupName }))).toEqual([
      { name: 'Crypto', assetGroupName: 'Crypto' },
      { name: 'Cổ phiếu', assetGroupName: 'Cổ phiếu' },
      { name: 'ETF', assetGroupName: 'ETF' },
    ]);

    const second = await call('/api/me/personal/allocation/kinds', as(sid));
    expect(second.status).toBe(200);
    const body2 = await json<AllocKindsResponse>(second);
    expect(body2.kinds).toEqual(body1.kinds);
  });

  it('creates custom kind, renames keeping id without duplicating asset group, and refuses delete while a plan uses it', async () => {
    const userId = 'u-alloc-crud';
    const { sid } = await setupUser(userId, 'Crud');
    await createAsset(sid, { name: 'Bitcoin', unit: 'BTC', groupName: 'Crypto', decimals: 8 });

    const initial = await json<AllocKindsResponse>(
      await call('/api/me/personal/allocation/kinds', as(sid)),
    );
    const cryptoKind = initial.kinds.find((k) => k.assetGroupName === 'Crypto')!;
    expect(cryptoKind).toBeDefined();

    // Rename keeps id and assetGroupName; subsequent GET does not recreate 'Crypto'
    const renameRes = await postJson(
      `/api/me/personal/allocation/kinds/${cryptoKind.id}`,
      sid,
      { name: 'Tiền số' },
      'PATCH',
    );
    expect(renameRes.status).toBe(200);
    const renamed = (await json<AllocKindResponse>(renameRes)).kind;
    expect(renamed.id).toBe(cryptoKind.id);
    expect(renamed.name).toBe('Tiền số');
    expect(renamed.assetGroupName).toBe('Crypto');

    const afterRename = await json<AllocKindsResponse>(
      await call('/api/me/personal/allocation/kinds', as(sid)),
    );
    expect(afterRename.kinds).toHaveLength(1);
    expect(afterRename.kinds[0]!.id).toBe(cryptoKind.id);

    // Create custom cash kind
    const createRes = await postJson('/api/me/personal/allocation/kinds', sid, {
      name: 'Tiết kiệm',
    });
    expect(createRes.status).toBe(201);
    const savingsKind = (await json<AllocKindResponse>(createRes)).kind;
    expect(savingsKind.name).toBe('Tiết kiệm');
    expect(savingsKind.assetGroupName).toBeNull();

    // Duplicate name (case-insensitive) -> 409
    const dupRes = await postJson('/api/me/personal/allocation/kinds', sid, {
      name: 'tiết kiệm',
    });
    expect(dupRes.status).toBe(409);

    // Reference savingsKind in a plan line -> DELETE returns 409
    const now = '2026-11-29T00:00:00.000Z';
    await env.DB.prepare(
      "INSERT INTO personal_alloc_plans (id, user_id, name, is_current, created_at, updated_at) VALUES ('plan-1', ?, 'Mặc định', 1, ?, ?)",
    )
      .bind(userId, now, now)
      .run();
    await env.DB.prepare(
      "INSERT INTO personal_alloc_plan_lines (id, plan_id, user_id, line_type, sort_order, kind_id, bps) VALUES ('line-1', 'plan-1', ?, 'kind', 0, ?, 10000)",
    )
      .bind(userId, savingsKind.id)
      .run();

    const delInUse = await call(`/api/me/personal/allocation/kinds/${savingsKind.id}`, {
      method: 'DELETE',
      ...as(sid),
    });
    expect(delInUse.status).toBe(409);

    // Unused kind can be deleted
    const delUnused = await call(`/api/me/personal/allocation/kinds/${cryptoKind.id}`, {
      method: 'DELETE',
      ...as(sid),
    });
    expect(delUnused.status).toBe(200);
  });

  it('saves and updates wallet allocation kind and fund settings', async () => {
    const { sid } = await setupUser('u-alloc-wallet', 'AllocWallet');

    const wallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Tiết kiệm nhà',
          currency: 'VND',
          startAmount: 100_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const kind = (
      await json<AllocKindResponse>(
        await postJson('/api/me/personal/allocation/kinds', sid, { name: 'Tiết kiệm' }),
      )
    ).kind;

    const putRes = await postJson(
      `/api/me/personal/allocation/wallets/${wallet.id}`,
      sid,
      {
        kindId: kind.id,
        fund: {
          target: 480_000_000,
          targetCurrency: 'VND',
          dueMmdd: '12-25',
          priority: false,
        },
      },
      'PUT',
    );
    expect(putRes.status).toBe(200);
    const saved = (await json<AllocWalletResponse>(putRes)).wallet;
    expect(saved).toEqual({
      walletId: wallet.id,
      kindId: kind.id,
      fund: {
        target: 480_000_000,
        targetCurrency: 'VND',
        dueMmdd: '12-25',
        priority: false,
      },
    });

    const listRes = await call('/api/me/personal/allocation/wallets', as(sid));
    expect(listRes.status).toBe(200);
    const listBody = await json<AllocWalletsResponse>(listRes);
    expect(listBody.wallets).toEqual([saved]);

    // Invalid dueMmdd -> 422
    const badDate = await postJson(
      `/api/me/personal/allocation/wallets/${wallet.id}`,
      sid,
      {
        kindId: kind.id,
        fund: {
          target: 60_000_000,
          targetCurrency: 'VND',
          dueMmdd: '02-30',
          priority: true,
        },
      },
      'PUT',
    );
    expect(badDate.status).toBe(422);

    // Clear fund and kind
    const clearRes = await postJson(
      `/api/me/personal/allocation/wallets/${wallet.id}`,
      sid,
      { kindId: null, fund: null },
      'PUT',
    );
    expect(clearRes.status).toBe(200);
    expect((await json<AllocWalletResponse>(clearRes)).wallet).toEqual({
      walletId: wallet.id,
      kindId: null,
      fund: null,
    });
  });

  it('sets a rate on an unrated USDT wallet so it appears in GET /me/personal/wallets with vndValue, and rejects 409 if already rated', async () => {
    setVnDate('2026-11-29');
    const { sid } = await setupUser('u-alloc-rate', 'RateUser');

    // Create a USDT wallet with startAmount 0 (no rate) and add 1250.00 USDT via income
    const usdtWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'Binance USDT',
          currency: 'USDT',
          kind: 'investment',
          startAmount: 0,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const cats = (
      await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
    ).categories;
    const incomeCat = cats.find((c) => c.type === 'income')!;

    const incomeRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'income',
      walletId: usdtWallet.id,
      amount: 125_000, // 1250.00 USDT
      categoryId: incomeCat.id,
      date: '2026-11-20',
    });
    expect(incomeRes.status).toBe(201);

    // Before rate: vndValue is null
    const beforeWallets = (
      await json<{ wallets: WalletDetailView[] }>(await call('/api/me/personal/wallets', as(sid)))
    ).wallets;
    const beforeUsdt = beforeWallets.find((w) => w.id === usdtWallet.id)!;
    expect(beforeUsdt.balance).toBe(125_000);
    expect(beforeUsdt.vndValue).toBeNull();

    // Set rate: 1250 USDT = 32_500_000 VND
    const rateRes = await postJson(
      `/api/me/personal/wallets/${usdtWallet.id}/rate`,
      sid,
      { vndAmount: 32_500_000 },
      'PUT',
    );
    expect(rateRes.status).toBe(200);
    const rateBody = await json<WalletRateResponse>(rateRes);
    expect(rateBody.rate).toEqual({
      walletId: usdtWallet.id,
      forAmount: 125_000,
      vndAmount: 32_500_000,
      setOn: '2026-11-29',
    });

    // After rate: GET /me/personal/wallets returns vndValue = 32_500_000
    const afterWallets = (
      await json<{ wallets: WalletDetailView[] }>(await call('/api/me/personal/wallets', as(sid)))
    ).wallets;
    const afterUsdt = afterWallets.find((w) => w.id === usdtWallet.id)!;
    expect(afterUsdt.vndValue).toBe(32_500_000);

    // Setting rate again on already-rated wallet -> 409
    const secondRateRes = await postJson(
      `/api/me/personal/wallets/${usdtWallet.id}/rate`,
      sid,
      { vndAmount: 33_000_000 },
      'PUT',
    );
    expect(secondRateRes.status).toBe(409);

    // Wallet already rated via startCostVnd -> 409
    const alreadyRatedWallet = (
      await json<WalletDetailResponse>(
        await addWallet(sid, {
          name: 'USD có tỷ giá',
          currency: 'USD',
          startAmount: 10_000,
          startDate: '2026-01-01',
          startCostVnd: 2_500_000,
        }),
      )
    ).wallet;
    const ratedViaStartRes = await postJson(
      `/api/me/personal/wallets/${alreadyRatedWallet.id}/rate`,
      sid,
      { vndAmount: 2_600_000 },
      'PUT',
    );
    expect(ratedViaStartRes.status).toBe(409);
  });

  it('returns 403/404 on every new route when the personal switch is off (rule 5)', async () => {
    const sid = await memberSid('u-alloc-off', 'OffUser');
    await switchOn('u-alloc-off', 0);

    const responses = await Promise.all([
      call('/api/me/personal/allocation/kinds', as(sid)),
      postJson('/api/me/personal/allocation/kinds', sid, { name: 'Tiết kiệm' }),
      postJson('/api/me/personal/allocation/kinds/any-id', sid, { name: 'Sửa' }, 'PATCH'),
      call('/api/me/personal/allocation/kinds/any-id', { method: 'DELETE', ...as(sid) }),
      call('/api/me/personal/allocation/wallets', as(sid)),
      postJson(
        '/api/me/personal/allocation/wallets/any-wallet',
        sid,
        { kindId: null, fund: null },
        'PUT',
      ),
      postJson('/api/me/personal/wallets/any-wallet/rate', sid, { vndAmount: 1_000_000 }, 'PUT'),
    ]);

    for (const res of responses) {
      expect([403, 404]).toContain(res.status);
    }
  });

  it('returns 404 when a second account accesses another user kind, wallet setting, or rate (rule 6)', async () => {
    const { sid: sidA } = await setupUser('u-alloc-owner-a', 'OwnerA');
    const { sid: sidB } = await setupUser('u-alloc-other-b', 'OtherB');

    const kindA = (
      await json<AllocKindResponse>(
        await postJson('/api/me/personal/allocation/kinds', sidA, { name: 'Quỹ A' }),
      )
    ).kind;

    const walletA = (
      await json<WalletDetailResponse>(
        await addWallet(sidA, {
          name: 'Ví USDT A',
          currency: 'USDT',
          startAmount: 0,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    const walletB = (
      await json<WalletDetailResponse>(
        await addWallet(sidB, {
          name: 'Ví VND B',
          currency: 'VND',
          startAmount: 5_000_000,
          startDate: '2026-01-01',
        }),
      )
    ).wallet;

    // B's kinds list does not include A's kind
    const listB = await json<AllocKindsResponse>(
      await call('/api/me/personal/allocation/kinds', as(sidB)),
    );
    expect(listB.kinds.some((k) => k.id === kindA.id)).toBe(false);

    // B cannot PATCH or DELETE A's kind
    expect(
      (await postJson(`/api/me/personal/allocation/kinds/${kindA.id}`, sidB, { name: 'Hack' }, 'PATCH'))
        .status,
    ).toBe(404);
    expect(
      (await call(`/api/me/personal/allocation/kinds/${kindA.id}`, { method: 'DELETE', ...as(sidB) }))
        .status,
    ).toBe(404);

    // B cannot PUT allocation settings on A's wallet
    expect(
      (
        await postJson(
          `/api/me/personal/allocation/wallets/${walletA.id}`,
          sidB,
          { kindId: null, fund: null },
          'PUT',
        )
      ).status,
    ).toBe(404);

    // B cannot assign A's kind to B's own wallet
    expect(
      (
        await postJson(
          `/api/me/personal/allocation/wallets/${walletB.id}`,
          sidB,
          { kindId: kindA.id, fund: null },
          'PUT',
        )
      ).status,
    ).toBe(404);

    // B cannot set a rate on A's wallet
    expect(
      (
        await postJson(
          `/api/me/personal/wallets/${walletA.id}/rate`,
          sidB,
          { vndAmount: 10_000_000 },
          'PUT',
        )
      ).status,
    ).toBe(404);
  });
});
