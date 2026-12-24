import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { AssetView, EntriesResponse, InboxResponse, WalletDetailResponse, WalletDetailsResponse } from '@cc/core';
import type { CaptureKeyCreated } from '@cc/core-capture';
import type { CaptureItemResult } from '@cc/api-domain';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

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

async function balanceOf(sid: string, walletId: string): Promise<number> {
  const res = await call('/api/me/personal/wallets', as(sid));
  expect(res.status).toBe(200);
  const { wallets } = await json<WalletDetailsResponse>(res);
  return wallets.find((w) => w.id === walletId)!.balance;
}

async function setupFixture(userId: string) {
  const sid = await memberSid(userId, userId);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

  const bank = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Techcombank',
        currency: 'VND',
        kind: 'everyday',
        startAmount: 42_500_000,
        startDate: '2026-11-01',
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
        startDate: '2026-11-01',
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

  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'Bank Notif' }),
  );

  return { sid, bank, gold, assetId, secret: keyCreated.secret };
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_reservation_movements').run();
  await env.DB.prepare('DELETE FROM personal_reservation_holdings').run();
  await env.DB.prepare('DELETE FROM personal_reservations').run();
  await env.DB.prepare('DELETE FROM personal_write_receipts').run();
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
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_assets').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_balances').run();
  await env.DB.prepare('DELETE FROM personal_wallet_options').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('inbox duplicate matching for linked movements', () => {
  it('flags a captured expense on bank against a direct buy using the buy id and summary, and respects ignore', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T03:30:00.000Z'));

    const { sid, bank, gold, assetId, secret } = await setupFixture('u-inb-lnk-buy');

    const buyRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date: '2026-11-29',
      time: '10:30',
    });
    expect(buyRes.status).toBe(201);
    const { entries } = await json<EntriesResponse>(buyRes);
    const buyId = entries[0]!.id;
    const outLegId = entries[1]!.id;

    vi.setSystemTime(new Date('2026-11-29T03:35:00.000Z'));
    const cap = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'buy-notif-1',
        amount: 15_000_000,
        currency: 'VND',
        direction: 'out',
        merchant: 'MUA VANG',
        walletHint: 'Techcombank',
        occurredAt: '2026-11-29T10:35:00+07:00',
      }),
    );

    const inbox = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    const item = inbox.days.flatMap((d) => d.items).find((i) => i.id === cap.id);
    expect(item).toBeDefined();
    expect(item!.capture!.flags).toHaveLength(1);
    const flag = item!.capture!.flags[0]!;
    expect(flag.kind).toBe('transaction');
    expect(flag.id).toBe(buyId);
    expect(flag.id).not.toBe(outLegId);
    expect(flag.conflict).toBeFalsy();
    expect(flag.summary).toMatchObject({
      amount: 15_000_000,
      currency: 'VND',
      title: 'Vàng nhẫn',
      walletName: 'Vàng',
      groupName: null,
    });
    expect(flag.summary?.at).toContain('2026-11-29T10:30');

    // Marking "different" ignores by parent id and prevents re-flagging
    const diffRes = await postJson(
      `/api/me/personal/inbox/${cap.id}/resolve`,
      sid,
      { matchKind: 'transaction', matchId: buyId, same: false },
    );
    expect(diffRes.status).toBe(200);

    const inboxAfter = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    const itemAfter = inboxAfter.days.flatMap((d) => d.items).find((i) => i.id === cap.id);
    expect(itemAfter!.capture!.flags).toEqual([]);
  });

  it('flags a captured income on bank against a direct sale using the sale id', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T03:00:00.000Z'));

    const { sid, bank, gold, assetId, secret } = await setupFixture('u-inb-lnk-sell');

    // Buy first so we hold units to sell
    expect(
      (
        await postJson('/api/me/personal/transactions', sid, {
          type: 'buy',
          walletId: gold,
          cashWalletId: bank,
          assetId,
          quantity: 100,
          amount: 15_000_000,
          date: '2026-11-28',
          time: '10:00',
        })
      ).status,
    ).toBe(201);

    vi.setSystemTime(new Date('2026-11-29T07:00:00.000Z'));
    const sellRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'sell',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 16_000_000,
      date: '2026-11-29',
      time: '14:00',
    });
    expect(sellRes.status).toBe(201);
    const sellId = (await json<EntriesResponse>(sellRes)).entries[0]!.id;

    vi.setSystemTime(new Date('2026-11-29T07:05:00.000Z'));
    const cap = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'sell-notif-1',
        amount: 16_000_000,
        currency: 'VND',
        direction: 'in',
        merchant: 'BAN VANG',
        walletHint: 'Techcombank',
        occurredAt: '2026-11-29T14:05:00+07:00',
      }),
    );

    const inbox = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    const item = inbox.days.flatMap((d) => d.items).find((i) => i.id === cap.id);
    expect(item!.capture!.flags).toHaveLength(1);
    expect(item!.capture!.flags[0]).toMatchObject({
      kind: 'transaction',
      id: sellId,
      summary: {
        amount: 16_000_000,
        currency: 'VND',
        title: 'Vàng nhẫn',
        walletName: 'Vàng',
        groupName: null,
      },
    });
    expect(item!.capture!.flags[0]!.conflict).toBeFalsy();
  });

  it('does not flag an expense draft for an ordinary hand-recorded transfer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T04:00:00.000Z'));

    const { sid, bank, gold, secret } = await setupFixture('u-inb-lnk-ord');

    const trRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'transfer',
      fromWalletId: bank,
      toWalletId: gold,
      amountSent: 5_000_000,
      date: '2026-11-29',
      time: '11:00',
    });
    expect(trRes.status).toBe(201);

    vi.setSystemTime(new Date('2026-11-29T04:05:00.000Z'));
    const cap = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'ord-tr-1',
        amount: 5_000_000,
        currency: 'VND',
        direction: 'out',
        merchant: 'NAP VI',
        walletHint: 'Techcombank',
        occurredAt: '2026-11-29T11:05:00+07:00',
      }),
    );

    const inbox = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    const item = inbox.days.flatMap((d) => d.items).find((i) => i.id === cap.id);
    expect(item!.capture!.flags).toEqual([]);
  });

  it('does not match a transfer draft against a hidden leg', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T03:30:00.000Z'));

    const userId = 'u-inb-lnk-trdraft';
    const { sid, bank, gold, assetId } = await setupFixture(userId);

    expect(
      (
        await postJson('/api/me/personal/transactions', sid, {
          type: 'buy',
          walletId: gold,
          cashWalletId: bank,
          assetId,
          quantity: 100,
          amount: 15_000_000,
          date: '2026-11-29',
          time: '10:30',
        })
      ).status,
    ).toBe(201);

    const itemId = 'pi-tr-draft-1';
    const draft = JSON.stringify({
      type: 'transfer',
      walletId: bank,
      toWalletId: gold,
      amount: 15_000_000,
      currency: 'VND',
      merchant: null,
      categoryId: null,
      occurredAt: '2026-11-29T10:35:00+07:00',
      note: null,
      tags: [],
    });
    const meta = JSON.stringify({
      source: 'sheet',
      notPayment: false,
      trusted: false,
      explicitFields: [],
      clue: null,
      accountLast4: null,
      merchantKey: null,
      templateId: null,
    });
    await env.DB.prepare(
      "INSERT INTO personal_planned_items (id, user_id, kind, ref_key, rule_id, due_on, draft, meta, status, transaction_id, created_on, resolved_at) VALUES (?, ?, 'capture', 'sheet:tr-1', NULL, '2026-11-29', ?, ?, 'waiting', NULL, '2026-11-29', NULL)",
    )
      .bind(itemId, userId, draft, meta)
      .run();

    const inbox = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    const item = inbox.days.flatMap((d) => d.items).find((i) => i.id === itemId);
    expect(item!.capture!.flags).toEqual([]);
  });

  it('refuses replace on a flagged direct buy with 422 and changes nothing, while dismiss works', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-29T03:30:00.000Z'));

    const { sid, bank, gold, assetId, secret } = await setupFixture('u-inb-lnk-rep');

    const buyRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'buy',
      walletId: gold,
      cashWalletId: bank,
      assetId,
      quantity: 100,
      amount: 15_000_000,
      date: '2026-11-29',
      time: '10:30',
    });
    expect(buyRes.status).toBe(201);
    const buyId = (await json<EntriesResponse>(buyRes)).entries[0]!.id;

    vi.setSystemTime(new Date('2026-11-29T03:35:00.000Z'));
    const cap = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'buy-rep-1',
        amount: 15_000_000,
        currency: 'VND',
        direction: 'out',
        merchant: 'MUA VANG',
        walletHint: 'Techcombank',
        occurredAt: '2026-11-29T10:35:00+07:00',
      }),
    );

    // Ensure flag is created first
    const inboxBefore = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    const flagged = inboxBefore.days.flatMap((d) => d.items).find((i) => i.id === cap.id);
    expect(flagged!.capture!.flags.map((f) => f.id)).toEqual([buyId]);

    const replaceRes = await postJson(
      `/api/me/personal/inbox/${cap.id}/resolve`,
      sid,
      { matchKind: 'transaction', matchId: buyId, same: true, replace: true },
    );
    expect(replaceRes.status).toBe(422);

    // Nothing changed: 3 rows still present, bank balance unchanged, item still waiting
    const txCount = await env.DB.prepare(
      'SELECT COUNT(*) as c FROM personal_transactions',
    ).first<{ c: number }>();
    expect(txCount?.c).toBe(3);
    expect(await balanceOf(sid, bank)).toBe(27_500_000);
    const itemRow = await env.DB.prepare(
      'SELECT status FROM personal_planned_items WHERE id = ?',
    )
      .bind(cap.id)
      .first<{ status: string }>();
    expect(itemRow?.status).toBe('waiting');

    // Dismissing works as today
    const dismissRes = await postJson(
      `/api/me/personal/inbox/${cap.id}/dismiss`,
      sid,
      { reason: 'duplicate' },
    );
    expect(dismissRes.status).toBe(200);
    const inboxAfter = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    expect(inboxAfter.days).toHaveLength(0);
    expect(inboxAfter.dismissed.map((i) => i.id)).toEqual([cap.id]);
  });
});
