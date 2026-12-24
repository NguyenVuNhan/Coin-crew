import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { CaptureItemResult } from '@cc/api-domain';
import type { CaptureKeyCreated } from '@cc/core-capture';
import type {
  CategoriesResponse,
  EntryView,
  GroupRow,
  InboxItemView,
  InboxResponse,
  LearnedResponse,
  WalletDetailResponse,
  WalletsResponse,
} from '@cc/core';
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

async function setupUser(userId: string, name: string, startAmount = 10_000_000) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

  const defaultWallet = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'Tiền mặt',
        currency: 'VND',
        startAmount,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;

  const vcbWallet = (
    await json<WalletDetailResponse>(
      await addWallet(sid, {
        name: 'VCB chính',
        currency: 'VND',
        startAmount,
        startDate: '2026-01-01',
      }),
    )
  ).wallet;

  const cats = (
    await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
  ).categories;
  const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'iPhone Shortcut' }),
  );

  return {
    sid,
    defaultWallet,
    vcbWallet,
    food,
    keyId: keyCreated.key.id,
    secret: keyCreated.secret,
  };
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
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
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_group_link_tags').run();
  await env.DB.prepare('DELETE FROM personal_group_links').run();
  await env.DB.prepare('DELETE FROM personal_trip_cache').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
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

describe('personal inbox dismiss, restore, resolve, learned data and dismissed-match', () => {
  it('dismiss moves item to dismissed, removes raw text, leaves balance unchanged, and excludes non-capture dismissed items', async () => {
    const userId = 'u-res-dismiss';
    const { sid, defaultWallet, vcbWallet, secret } = await setupUser(userId, 'ResDismiss');

    const rawText =
      'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM';
    const created = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        externalRef: 'dis-1',
        rawText,
      }),
    );

    // Seed a dismissed non-capture planned item to verify it never appears in inbox.dismissed
    await env.DB.prepare(
      "INSERT INTO personal_planned_items (id, user_id, kind, ref_key, rule_id, due_on, draft, meta, status, transaction_id, created_on, resolved_at) VALUES ('pi-non-cap-dis', ?, 'rule_suggestion', 'sug:1', NULL, '2026-11-29', NULL, NULL, 'dismissed', NULL, '2026-11-29', ?)",
    )
      .bind(userId, new Date().toISOString())
      .run();

    const dismissRes = await postJson(
      `/api/me/personal/inbox/${created.id}/dismiss`,
      sid,
      {},
    );
    expect(dismissRes.status).toBe(200);

    // In dismissed list, not in days; non-capture dismissed row excluded
    const inbox = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    expect(inbox.days).toHaveLength(0);
    expect(inbox.dismissed.map((i) => i.id)).toEqual([created.id]);
    expect(inbox.dismissed.every((i) => i.kind === 'capture')).toBe(true);

    // Raw text deleted
    const rawAfter = await call(`/api/me/personal/inbox/${created.id}/raw`, as(sid));
    expect(rawAfter.status).toBe(404);
    const rawRow = await env.DB.prepare(
      'SELECT item_id FROM personal_capture_raw WHERE item_id = ?',
    )
      .bind(created.id)
      .first();
    expect(rawRow).toBeNull();

    // No balance change
    const wallets = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    expect(wallets.wallets.find((w) => w.id === defaultWallet.id)!.balance).toBe(10_000_000);
    expect(wallets.wallets.find((w) => w.id === vcbWallet.id)!.balance).toBe(10_000_000);
  });

  it('restore returns a dismissed item back to its day', async () => {
    const { sid, secret } = await setupUser('u-res-restore', 'ResRestore');

    const created = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'rest-1',
        amount: 65_000,
        currency: 'VND',
        merchant: 'Highlands Coffee',
        occurredAt: '2026-11-29T09:15',
      }),
    );

    expect(
      (await postJson(`/api/me/personal/inbox/${created.id}/dismiss`, sid, {})).status,
    ).toBe(200);

    const inboxBefore = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    expect(inboxBefore.days).toHaveLength(0);
    expect(inboxBefore.dismissed.map((i) => i.id)).toEqual([created.id]);

    const restoreRes = await postJson(
      `/api/me/personal/inbox/${created.id}/restore`,
      sid,
      {},
    );
    expect(restoreRes.status).toBe(200);

    const inboxAfter = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    expect(inboxAfter.dismissed).toHaveLength(0);
    expect(inboxAfter.days).toHaveLength(1);
    expect(inboxAfter.days[0]!.date).toBe('2026-11-29');
    expect(inboxAfter.days[0]!.items.map((i) => i.id)).toEqual([created.id]);
  });

  it('dismiss with not_payment teaches template so next message of same shape lands in notPayment', async () => {
    const { sid, secret } = await setupUser('u-res-notpay', 'ResNotPay');

    const first = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        externalRef: 'np-1',
        rawText:
          'Thong bao phi dich vu 55,000VND tai TK 0011****1234 luc 10:00 29/11/2026',
      }),
    );

    // Initially lands in days (not in static blocklist)
    const inboxFirst = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    expect(inboxFirst.days.flatMap((d) => d.items).map((i) => i.id)).toContain(first.id);
    expect(inboxFirst.notPayment).toHaveLength(0);

    // Dismiss with reason: 'not_payment'
    const dismissRes = await postJson(
      `/api/me/personal/inbox/${first.id}/dismiss`,
      sid,
      { reason: 'not_payment' },
    );
    expect(dismissRes.status).toBe(200);

    // Next message with the same shape lands in notPayment
    const second = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        externalRef: 'np-2',
        rawText:
          'Thong bao phi dich vu 66,000VND tai TK 0011****5678 luc 11:30 29/11/2026',
      }),
    );

    const inboxSecond = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    expect(inboxSecond.days).toHaveLength(0);
    expect(inboxSecond.notPayment.map((i) => i.id)).toEqual([second.id]);
    expect(inboxSecond.notPayment[0]!.capture?.meta.notPayment).toBe(true);
  });

  it('resolve same for transaction copies time, note and wallet from default wallet with balance changed once', async () => {
    const { sid, defaultWallet, vcbWallet, food, secret } = await setupUser(
      'u-res-tx',
      'ResTx',
      10_000_000,
    );

    // Manual expense on the default wallet with no time and no note
    const txRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: defaultWallet.id,
      categoryId: food.id,
      amount: 85_000,
      date: '2026-11-29',
      time: null,
      note: null,
      tags: [],
    });
    expect(txRes.status).toBe(201);
    const tx = (await json<{ entries: EntryView[] }>(txRes)).entries[0]!;

    // Capture item on VCB wallet with exact time and merchant
    const cap = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'apple_pay',
        externalRef: 'res-tx-1',
        amount: 85_000,
        currency: 'VND',
        merchant: 'GrabFood',
        walletHint: 'VCB chính',
        occurredAt: '2026-11-29T19:40',
      }),
    );

    const resolveRes = await postJson(
      `/api/me/personal/inbox/${cap.id}/resolve`,
      sid,
      { matchKind: 'transaction', matchId: tx.id, same: true },
    );
    expect(resolveRes.status).toBe(200);

    // Transaction updated with time, note, and VCB wallet
    const updatedTx = await env.DB.prepare(
      'SELECT wallet_id, time, note, amount FROM personal_transactions WHERE id = ?',
    )
      .bind(tx.id)
      .first<{ wallet_id: string; time: string | null; note: string | null; amount: number }>();
    expect(updatedTx).toEqual({
      wallet_id: vcbWallet.id,
      time: '19:40',
      note: 'GrabFood',
      amount: 85_000,
    });

    // Item dismissed
    const itemRow = await env.DB.prepare(
      'SELECT status FROM personal_planned_items WHERE id = ?',
    )
      .bind(cap.id)
      .first<{ status: string }>();
    expect(itemRow?.status).toBe('dismissed');

    // Balance changed exactly once across wallets: default restored, VCB down by 85,000
    const wallets = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    expect(wallets.wallets.find((w) => w.id === defaultWallet.id)!.balance).toBe(10_000_000);
    expect(wallets.wallets.find((w) => w.id === vcbWallet.id)!.balance).toBe(
      10_000_000 - 85_000,
    );
  });

  it('resolve same for item keeps the older item and dismisses the newer', async () => {
    const { sid, vcbWallet, food, secret } = await setupUser(
      'u-res-item',
      'ResItem',
      10_000_000,
    );

    const older = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'apple_pay',
        externalRef: 'dup-item-old',
        amount: 85_000,
        currency: 'VND',
        merchant: 'GrabFood',
        walletHint: 'VCB chính',
        occurredAt: '2026-11-29T19:30',
      }),
    );

    const newer = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'dup-item-new',
        amount: 85_000,
        currency: 'VND',
        merchant: 'GrabFood',
        walletHint: 'VCB chính',
        occurredAt: '2026-11-29T19:35',
      }),
    );

    const resolveRes = await postJson(
      `/api/me/personal/inbox/${newer.id}/resolve`,
      sid,
      { matchKind: 'item', matchId: older.id, same: true },
    );
    expect(resolveRes.status).toBe(200);

    const inbox = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    const waitingIds = inbox.days.flatMap((d) => d.items).map((i) => i.id);
    expect(waitingIds).toEqual([older.id]);
    expect(inbox.dismissed.map((i) => i.id)).toEqual([newer.id]);

    // Confirming the kept older item moves balance exactly once
    expect(
      (
        await postJson(`/api/me/personal/planned/${older.id}/confirm`, sid, {
          entry: {
            type: 'expense',
            walletId: vcbWallet.id,
            categoryId: food.id,
            amount: 85_000,
            date: '2026-11-29',
            time: '19:30',
          },
        })
      ).status,
    ).toBe(200);

    const wallets = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    expect(wallets.wallets.find((w) => w.id === vcbWallet.id)!.balance).toBe(
      10_000_000 - 85_000,
    );
  });

  it('resolve same for group_expense dismisses with alreadyInGroup and moves group row to item wallet without changing group expense', async () => {
    const userId = 'u-res-grp';
    const { sid, vcbWallet, secret } = await setupUser(userId, 'ResGrp', 10_000_000);

    const tripId = 't-res-grp';
    const myPid = 'p-res-me';
    const otherPid = 'p-res-other';
    const groupTxId = 'gx-res-1';

    await env.DB.prepare(
      "INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at) VALUES (?, 'Nhóm ăn trưa', 'VND', 1, ?, 'gt-res', 'vt-res', 0, '2026-11-01T00:00:00.000Z')",
    )
      .bind(tripId, userId)
      .run();
    await env.DB.prepare(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES (?, ?, 'Owner', 'owner', ?, 'active', 0, '2026-11-01T00:00:00.000Z')",
    )
      .bind(myPid, tripId, userId)
      .run();
    await env.DB.prepare(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES (?, ?, 'Bạn', 'ban', NULL, 'active', 1, '2026-11-01T00:00:00.000Z')",
    )
      .bind(otherPid, tripId)
      .run();
    await env.DB.prepare(
      "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, created_at, updated_at) VALUES (?, ?, NULL, 1, ?, 'expense', 'Ăn trưa nhóm', 300000, 'VND', '2026-11-28', ?, 'equal', 'approved', ?, '2026-11-28T05:00:00.000Z', '2026-11-28T05:00:00.000Z')",
    )
      .bind(groupTxId, groupTxId, tripId, myPid, myPid)
      .run();
    await env.DB.prepare(
      'INSERT INTO transaction_shares (transaction_id, participant_id, input_value, amount) VALUES (?, ?, 1, 150000), (?, ?, 1, 150000)',
    )
      .bind(groupTxId, myPid, groupTxId, otherPid)
      .run();

    const cap = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'res-grp-1',
        amount: 300_000,
        currency: 'VND',
        walletHint: 'VCB chính',
        occurredAt: '2026-11-29T10:00',
      }),
    );

    const resolveRes = await postJson(
      `/api/me/personal/inbox/${cap.id}/resolve`,
      sid,
      { matchKind: 'group_expense', matchId: groupTxId, same: true },
    );
    expect(resolveRes.status).toBe(200);

    // Item dismissed with meta.alreadyInGroup = true
    const itemRow = await env.DB.prepare(
      'SELECT status, meta FROM personal_planned_items WHERE id = ?',
    )
      .bind(cap.id)
      .first<{ status: string; meta: string }>();
    expect(itemRow?.status).toBe('dismissed');
    expect(JSON.parse(itemRow!.meta).alreadyInGroup).toBe(true);

    // Group expense itself unchanged
    const grpTx = await env.DB.prepare(
      'SELECT description, amount, spent_on FROM transactions WHERE id = ?',
    )
      .bind(groupTxId)
      .first<{ description: string; amount: number; spent_on: string }>();
    expect(grpTx).toEqual({
      description: 'Ăn trưa nhóm',
      amount: 300_000,
      spent_on: '2026-11-28',
    });

    // Group row moved to the item's wallet via personal_group_links
    const groupRowsRes = await json<{ status: string; rows: GroupRow[] }>(
      await call('/api/me/personal/group-rows', as(sid)),
    );
    const matchedGroupRow = groupRowsRes.rows.find((r) => r.rootId === groupTxId);
    expect(matchedGroupRow?.link?.walletId).toBe(vcbWallet.id);

    // No personal transaction created (balance changes only through the group row, once)
    const txCount = await env.DB.prepare(
      'SELECT COUNT(*) as c FROM personal_transactions WHERE user_id = ?',
    )
      .bind(userId)
      .first<{ c: number }>();
    expect(txCount?.c).toBe(0);
  });

  it('resolve different keeps both and clears the flag', async () => {
    const { sid, vcbWallet, food, secret } = await setupUser('u-res-diff', 'ResDiff');

    const txRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: vcbWallet.id,
      categoryId: food.id,
      amount: 85_000,
      date: '2026-11-29',
      time: '19:30',
      note: 'GrabFood',
      tags: [],
    });
    expect(txRes.status).toBe(201);
    const txId = (await json<{ entries: EntryView[] }>(txRes)).entries[0]!.id;

    const cap = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'apple_pay',
        externalRef: 'res-diff-1',
        amount: 85_000,
        currency: 'VND',
        walletHint: 'VCB chính',
        occurredAt: '2026-11-29T19:40',
      }),
    );

    const resolveRes = await postJson(
      `/api/me/personal/inbox/${cap.id}/resolve`,
      sid,
      { matchKind: 'transaction', matchId: txId, same: false },
    );
    expect(resolveRes.status).toBe(200);

    // Flag cleared and stays cleared even after reading inbox (D3 does not re-flag)
    const inbox = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    const item = inbox.days.flatMap((d) => d.items).find((i) => i.id === cap.id);
    expect(item).toBeDefined();
    expect(item!.status).toBe('waiting');
    expect(item!.capture?.flags).toEqual([]);

    // Transaction still exists
    const txRow = await env.DB.prepare(
      'SELECT id FROM personal_transactions WHERE id = ?',
    )
      .bind(txId)
      .first<{ id: string }>();
    expect(txRow?.id).toBe(txId);
  });

  it('learned list shows and deletes each kind', async () => {
    const { sid, vcbWallet, food, secret } = await setupUser('u-res-learn', 'ResLearn');

    const cap = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        externalRef: 'lrn-1',
        rawText:
          'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM',
      }),
    );

    expect(
      (
        await postJson(`/api/me/personal/planned/${cap.id}/confirm`, sid, {
          entry: {
            type: 'expense',
            walletId: vcbWallet.id,
            categoryId: food.id,
            amount: 85_000,
            date: '2026-11-29',
            time: '19:40',
          },
        })
      ).status,
    ).toBe(200);

    const learned = await json<LearnedResponse>(
      await call('/api/me/personal/inbox/learned', as(sid)),
    );
    expect(learned.templates).toHaveLength(1);
    expect(learned.templates[0]).toMatchObject({
      source: 'android:com.VCB',
      kind: 'payment',
      uses: 1,
      trusted: false,
    });
    expect(learned.accounts).toEqual([
      { source: 'android:com.VCB', last4: '1234', walletId: vcbWallet.id },
    ]);
    expect(learned.merchants).toEqual([
      {
        merchantKey: 'GRAB FOOD',
        categoryId: food.id,
        walletId: vcbWallet.id,
        count: 1,
      },
    ]);

    // Delete template
    const delTpl = await call(
      `/api/me/personal/inbox/learned/templates/${learned.templates[0]!.id}`,
      { method: 'DELETE', ...as(sid) },
    );
    expect(delTpl.status).toBe(204);

    // Delete account
    const delAcc = await call(
      `/api/me/personal/inbox/learned/accounts/${encodeURIComponent('android:com.VCB')}/1234`,
      { method: 'DELETE', ...as(sid) },
    );
    expect(delAcc.status).toBe(204);

    // Delete merchant
    const delMer = await call(
      `/api/me/personal/inbox/learned/merchants/${encodeURIComponent('GRAB FOOD')}`,
      { method: 'DELETE', ...as(sid) },
    );
    expect(delMer.status).toBe(204);

    const learnedAfter = await json<LearnedResponse>(
      await call('/api/me/personal/inbox/learned', as(sid)),
    );
    expect(learnedAfter).toEqual({
      templates: [],
      accounts: [],
      merchants: [],
    });
  });

  it('dismissed-match finds a dismissed 85000 within +-1 day and not at 2 days', async () => {
    const { sid, secret } = await setupUser('u-res-dmatch', 'ResDMatch');

    const cap = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'dm-1',
        amount: 85_000,
        currency: 'VND',
        merchant: 'GrabFood',
        occurredAt: '2026-11-29T19:40',
      }),
    );

    expect(
      (await postJson(`/api/me/personal/inbox/${cap.id}/dismiss`, sid, {})).status,
    ).toBe(200);

    // Same day -> match
    const sameDay = await json<{ item: InboxItemView | null }>(
      await call(
        '/api/me/personal/inbox/dismissed-match?amount=85000&currency=VND&at=2026-11-29',
        as(sid),
      ),
    );
    expect(sameDay.item?.id).toBe(cap.id);

    // +1 day -> match
    const plusOne = await json<{ item: InboxItemView | null }>(
      await call(
        '/api/me/personal/inbox/dismissed-match?amount=85000&currency=VND&at=2026-11-30',
        as(sid),
      ),
    );
    expect(plusOne.item?.id).toBe(cap.id);

    // -1 day -> match
    const minusOne = await json<{ item: InboxItemView | null }>(
      await call(
        '/api/me/personal/inbox/dismissed-match?amount=85000&currency=VND&at=2026-11-28',
        as(sid),
      ),
    );
    expect(minusOne.item?.id).toBe(cap.id);

    // +2 days -> null
    const plusTwo = await json<{ item: InboxItemView | null }>(
      await call(
        '/api/me/personal/inbox/dismissed-match?amount=85000&currency=VND&at=2026-12-01',
        as(sid),
      ),
    );
    expect(plusTwo.item).toBeNull();

    // -2 days -> null
    const minusTwo = await json<{ item: InboxItemView | null }>(
      await call(
        '/api/me/personal/inbox/dismissed-match?amount=85000&currency=VND&at=2026-11-27',
        as(sid),
      ),
    );
    expect(minusTwo.item).toBeNull();
  });

  it('second account gets 404 on every route', async () => {
    const a = await setupUser('u-res-priv-a', 'PrivA');
    const b = await setupUser('u-res-priv-b', 'PrivB');

    // Create a waiting item, a dismissed item, and learned data for user A
    const waitingA = await json<CaptureItemResult>(
      await postCapture(a.secret, {
        source: 'shortcut',
        externalRef: 'priv-wait',
        amount: 50_000,
        currency: 'VND',
        occurredAt: '2026-11-29T10:00',
      }),
    );

    const dismissedA = await json<CaptureItemResult>(
      await postCapture(a.secret, {
        source: 'shortcut',
        externalRef: 'priv-dis',
        amount: 85_000,
        currency: 'VND',
        occurredAt: '2026-11-29T11:00',
      }),
    );
    expect(
      (await postJson(`/api/me/personal/inbox/${dismissedA.id}/dismiss`, a.sid, {}))
        .status,
    ).toBe(200);

    const confirmedA = await json<CaptureItemResult>(
      await postCapture(a.secret, {
        source: 'android:com.VCB',
        externalRef: 'priv-conf',
        rawText:
          'TK 0011****1234 -90,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM',
      }),
    );
    expect(
      (
        await postJson(`/api/me/personal/planned/${confirmedA.id}/confirm`, a.sid, {
          entry: {
            type: 'expense',
            walletId: a.vcbWallet.id,
            categoryId: a.food.id,
            amount: 90_000,
            date: '2026-11-29',
            time: '19:40',
          },
        })
      ).status,
    ).toBe(200);

    const learnedA = await json<LearnedResponse>(
      await call('/api/me/personal/inbox/learned', as(a.sid)),
    );
    const tplIdA = learnedA.templates[0]!.id;

    // User B gets 404 on every write/delete route targeting User A's records
    expect(
      (await postJson(`/api/me/personal/inbox/${waitingA.id}/dismiss`, b.sid, {}))
        .status,
    ).toBe(404);
    expect(
      (await postJson(`/api/me/personal/inbox/${dismissedA.id}/restore`, b.sid, {}))
        .status,
    ).toBe(404);
    expect(
      (
        await postJson(`/api/me/personal/inbox/${waitingA.id}/resolve`, b.sid, {
          matchKind: 'transaction',
          matchId: 'tx-any',
          same: false,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(`/api/me/personal/inbox/learned/templates/${tplIdA}`, {
          method: 'DELETE',
          ...as(b.sid),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(
          `/api/me/personal/inbox/learned/accounts/${encodeURIComponent('android:com.VCB')}/1234`,
          { method: 'DELETE', ...as(b.sid) },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await call(
          `/api/me/personal/inbox/learned/merchants/${encodeURIComponent('GRAB FOOD')}`,
          { method: 'DELETE', ...as(b.sid) },
        )
      ).status,
    ).toBe(404);

    // User B sees empty learned data and null dismissed-match
    expect(
      await json<LearnedResponse>(
        await call('/api/me/personal/inbox/learned', as(b.sid)),
      ),
    ).toEqual({ templates: [], accounts: [], merchants: [] });
    expect(
      await json<{ item: InboxItemView | null }>(
        await call(
          '/api/me/personal/inbox/dismissed-match?amount=85000&currency=VND&at=2026-11-29',
          as(b.sid),
        ),
      ),
    ).toEqual({ item: null });
  });
});
