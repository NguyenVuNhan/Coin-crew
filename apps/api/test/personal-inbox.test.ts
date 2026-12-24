import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  BatchConfirmResult,
  CategoriesResponse,
  InboxResponse,
  PlannedItemsResponse,
  WalletDetailResponse,
  WalletsResponse,
} from '@cc/core';
import type { CaptureKeyCreated } from '@cc/core-capture';
import type { CaptureItemResult } from '@cc/api-domain';
import { runRecurring } from '../src/personal/recurringJob';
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

async function setupInboxUser(userId: string, name: string, startAmount = 10_000_000) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

  const wallet = (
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
  const otherExpense = cats.find((c) => c.type === 'expense' && c.id !== food.id)!;

  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'iPhone Shortcut' }),
  );

  return {
    sid,
    wallet,
    food,
    otherExpense,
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

describe('personal inbox routes and capture learning', () => {
  it('groups by day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-27T08:00:00.000Z'));

    const { sid, wallet, food, secret } = await setupInboxUser('u-inb-day', 'InbDay');

    // #117 recurring occurrence due on 2026-11-28
    const ruleRes = await postJson('/api/me/personal/recurring/rules', sid, {
      draft: {
        type: 'expense',
        walletId: wallet.id,
        categoryId: food.id,
        amount: 200_000,
        tags: [],
        note: 'Tiền mạng',
      },
      schedule: {
        unit: 'month',
        every: 1,
        monthDay: 28,
        startDate: '2026-11-28',
        end: { kind: 'never' },
      },
      askMe: true,
    });
    expect(ruleRes.status).toBe(201);

    vi.setSystemTime(new Date('2026-11-28T01:15:00.000Z'));
    await runRecurring(env, new Date('2026-11-28T01:15:00.000Z'));

    // Capture items on 2026-11-28 and 2026-11-29
    vi.setSystemTime(new Date('2026-11-29T13:00:00.000Z'));
    const cap28 = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'day-28',
        amount: 45_000,
        currency: 'VND',
        merchant: 'Highlands Coffee',
        occurredAt: '2026-11-28T10:15',
      }),
    );
    const cap29 = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'day-29',
        amount: 85_000,
        currency: 'VND',
        merchant: 'Grab Food',
        occurredAt: '2026-11-29T19:40',
      }),
    );

    const inboxRes = await call('/api/me/personal/inbox', as(sid));
    expect(inboxRes.status).toBe(200);
    const inbox = await json<InboxResponse>(inboxRes);

    expect(inbox.days).toHaveLength(2);
    expect(inbox.days[0]!.date).toBe('2026-11-29');
    expect(inbox.days[0]!.items.map((i) => i.id)).toEqual([cap29.id]);

    expect(inbox.days[1]!.date).toBe('2026-11-28');
    const day28Kinds = inbox.days[1]!.items.map((i) => i.kind).sort();
    expect(day28Kinds).toEqual(['capture', 'recurring_occurrence']);
    expect(inbox.days[1]!.items.some((i) => i.id === cap28.id)).toBe(true);
    const recurringInInbox = inbox.days[1]!.items.find(
      (i) => i.kind === 'recurring_occurrence',
    )!;
    expect(recurringInInbox.capture).toBeNull();
  });

  it('confirm one moves money once', async () => {
    const { sid, wallet, food, secret } = await setupInboxUser(
      'u-inb-one',
      'InbOne',
      10_000_000,
    );

    const rawText =
      'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM';
    const created = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        rawText,
      }),
    );

    // Raw text readable before confirm
    const rawBefore = await call(`/api/me/personal/inbox/${created.id}/raw`, as(sid));
    expect(rawBefore.status).toBe(200);
    expect(await json<{ text: string }>(rawBefore)).toEqual({ text: rawText });

    // Confirm via /me/personal/planned/:id/confirm
    const confirmRes = await postJson(
      `/api/me/personal/planned/${created.id}/confirm`,
      sid,
      {
        entry: {
          type: 'expense',
          walletId: wallet.id,
          categoryId: food.id,
          amount: 85_000,
          date: '2026-11-29',
          time: '19:40',
        },
      },
    );
    expect(confirmRes.status).toBe(200);

    // Wallet balance down 85,000
    const walletsAfter = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    const updatedWallet = walletsAfter.wallets.find((w) => w.id === wallet.id)!;
    expect(updatedWallet.balance).toBe(10_000_000 - 85_000);

    // Item status is confirmed
    const itemRow = await env.DB.prepare(
      'SELECT status, transaction_id FROM personal_planned_items WHERE id = ?',
    )
      .bind(created.id)
      .first<{ status: string; transaction_id: string | null }>();
    expect(itemRow?.status).toBe('confirmed');
    expect(itemRow?.transaction_id).toBeTruthy();

    // Raw row gone
    const rawAfterRow = await env.DB.prepare(
      'SELECT item_id FROM personal_capture_raw WHERE item_id = ?',
    )
      .bind(created.id)
      .first<{ item_id: string }>();
    expect(rawAfterRow).toBeNull();

    const rawAfter = await call(`/api/me/personal/inbox/${created.id}/raw`, as(sid));
    expect(rawAfter.status).toBe(404);

    // GET /planned no longer lists it
    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(planned.items).toHaveLength(0);
  });

  it('fix then confirm', async () => {
    const userId = 'u-inb-fix';
    const { sid, wallet, food, otherExpense, secret } = await setupInboxUser(
      userId,
      'InbFix',
    );

    // Seed an initial learned template from the first VCB message
    const first = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        externalRef: 'fix-1',
        rawText:
          'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM',
      }),
    );
    const firstConfirm = await postJson(
      `/api/me/personal/planned/${first.id}/confirm`,
      sid,
      {
        entry: {
          type: 'expense',
          walletId: wallet.id,
          categoryId: food.id,
          amount: 85_000,
          date: '2026-11-29',
          time: '19:40',
        },
      },
    );
    expect(firstConfirm.status).toBe(200);

    // Second VCB message: fix category and amount on confirm
    const second = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        externalRef: 'fix-2',
        rawText:
          'TK 0011****1234 -85,000VND luc 19:45 29/11/2026. SD 23,315,000VND. ND: GRAB*FOOD 9901 HCM',
      }),
    );

    const fixConfirm = await postJson(
      `/api/me/personal/planned/${second.id}/confirm`,
      sid,
      {
        entry: {
          type: 'expense',
          walletId: wallet.id,
          categoryId: otherExpense.id,
          amount: 92_000,
          date: '2026-11-29',
          time: '19:45',
        },
      },
    );
    expect(fixConfirm.status).toBe(200);
    const { transactionId } = await json<{ ok: boolean; transactionId: string }>(
      fixConfirm,
    );

    // Transaction has the fixed category and amount
    const tx = await env.DB.prepare(
      'SELECT amount, category_id, source FROM personal_transactions WHERE id = ?',
    )
      .bind(transactionId)
      .first<{ amount: number; category_id: string; source: string }>();
    expect(tx).toEqual({
      amount: 92_000,
      category_id: otherExpense.id,
      source: 'capture',
    });

    // Merchant memory has a row for GRAB FOOD with the new category
    const memRow = await env.DB.prepare(
      'SELECT category_id, count FROM personal_merchant_memory WHERE user_id = ? AND merchant_key = ? AND category_id = ?',
    )
      .bind(userId, 'GRAB FOOD', otherExpense.id)
      .first<{ category_id: string; count: number }>();
    expect(memRow).toEqual({
      category_id: otherExpense.id,
      count: 1,
    });

    // Template recorded 1 correction
    const tplRow = await env.DB.prepare(
      'SELECT corrections, streak FROM personal_capture_templates WHERE user_id = ? AND source = ?',
    )
      .bind(userId, 'android:com.VCB')
      .first<{ corrections: number; streak: number }>();
    expect(tplRow?.corrections).toBe(1);
    expect(tplRow?.streak).toBe(0);
  });

  it('learns', async () => {
    const { sid, wallet, food, secret } = await setupInboxUser(
      'u-inb-learn',
      'InbLearn',
    );

    const samples = [
      {
        ref: 'vcb-1',
        amount: 85_000,
        rawText:
          'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM',
      },
      {
        ref: 'vcb-2',
        amount: 90_000,
        rawText:
          'TK 0011****1234 -90,000VND luc 19:45 29/11/2026. SD 23,310,000VND. ND: GRAB*FOOD 9901 HCM',
      },
      {
        ref: 'vcb-3',
        amount: 95_000,
        rawText:
          'TK 0011****1234 -95,000VND luc 19:50 29/11/2026. SD 23,215,000VND. ND: GRAB*FOOD 7712 HCM',
      },
    ];

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i]!;
      const created = await json<CaptureItemResult>(
        await postCapture(secret, {
          source: 'android:com.VCB',
          externalRef: s.ref,
          rawText: s.rawText,
        }),
      );
      const confirmBody =
        i === 0
          ? {
              entry: {
                type: 'expense',
                walletId: wallet.id,
                categoryId: food.id,
                amount: s.amount,
                date: '2026-11-29',
                time: '19:40',
              },
            }
          : {};
      const res = await postJson(
        `/api/me/personal/planned/${created.id}/confirm`,
        sid,
        confirmBody,
      );
      expect(res.status).toBe(200);
    }

    // Fourth VCB POST should now be trusted and look fine
    const fourth = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'android:com.VCB',
        externalRef: 'vcb-4',
        rawText:
          'TK 0011****1234 -100,000VND luc 19:55 29/11/2026. SD 23,115,000VND. ND: GRAB*FOOD 5510 HCM',
      }),
    );

    const inbox = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(sid)),
    );
    const allItems = inbox.days.flatMap((d) => d.items);
    const fourthItem = allItems.find((i) => i.id === fourth.id)!;
    expect(fourthItem).toBeDefined();
    expect(fourthItem.capture?.meta.trusted).toBe(true);
    expect(fourthItem.capture?.looksFine).toBe(true);
  });

  it('batch confirm', async () => {
    const { sid, wallet, food, secret } = await setupInboxUser(
      'u-inb-batch',
      'InbBatch',
      10_000_000,
    );

    // Seed merchant memory so explicit-field items get category guessed automatically
    const seed = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'seed-0',
        amount: 10_000,
        currency: 'VND',
        merchant: 'Highlands Coffee',
        walletHint: 'VCB chính',
        occurredAt: '2026-11-29T19:00',
      }),
    );
    expect(
      (
        await postJson(`/api/me/personal/planned/${seed.id}/confirm`, sid, {
          entry: {
            type: 'expense',
            walletId: wallet.id,
            categoryId: food.id,
            amount: 10_000,
            date: '2026-11-29',
            time: '19:00',
          },
        })
      ).status,
    ).toBe(200);

    // Create 4 fine items and confirm one ahead of time
    const createdIds: string[] = [];
    for (let i = 1; i <= 4; i++) {
      const res = await json<CaptureItemResult>(
        await postCapture(secret, {
          source: 'shortcut',
          externalRef: `batch-${i}`,
          amount: i * 20_000,
          currency: 'VND',
          merchant: 'Highlands Coffee',
          walletHint: 'VCB chính',
          occurredAt: `2026-11-29T19:1${i}`,
        }),
      );
      createdIds.push(res.id);
    }

    const alreadyId = createdIds[1]!;
    expect(
      (await postJson(`/api/me/personal/planned/${alreadyId}/confirm`, sid, {}))
        .status,
    ).toBe(200);

    // Batch confirm all 4 (3 fine + 1 already confirmed)
    const batchRes = await postJson('/api/me/personal/inbox/confirm-batch', sid, {
      ids: createdIds,
    });
    expect(batchRes.status).toBe(200);
    const batch = await json<BatchConfirmResult>(batchRes);
    expect(batch.results).toEqual([
      { id: createdIds[0]!, ok: true },
      { id: alreadyId, ok: false, code: 'ALREADY_RESOLVED' },
      { id: createdIds[2]!, ok: true },
      { id: createdIds[3]!, ok: true },
    ]);

    // Total deducted: 10k + 20k + 40k + 60k + 80k = 210,000
    const walletsAfter = await json<WalletsResponse>(
      await call('/api/me/personal/wallets', as(sid)),
    );
    const w = walletsAfter.wallets.find((x) => x.id === wallet.id)!;
    expect(w.balance).toBe(10_000_000 - 210_000);

    // 16 ids -> 422
    const tooManyRes = await postJson('/api/me/personal/inbox/confirm-batch', sid, {
      ids: Array.from({ length: 16 }, (_, i) => `id-${i}`),
    });
    expect(tooManyRes.status).toBe(422);
  });

  it('#117 list still works', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-27T08:00:00.000Z'));

    const { sid, wallet, food } = await setupInboxUser('u-inb-117', 'Inb117');

    const ruleRes = await postJson('/api/me/personal/recurring/rules', sid, {
      draft: {
        type: 'expense',
        walletId: wallet.id,
        categoryId: food.id,
        amount: 350_000,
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
    await runRecurring(env, new Date('2026-12-05T01:15:00.000Z'));

    const planned = await json<PlannedItemsResponse>(
      await call('/api/me/personal/planned', as(sid)),
    );
    expect(planned.items).toHaveLength(1);
    expect(planned.items[0]!.kind).toBe('recurring_occurrence');
    expect(planned.items[0]!.status).toBe('waiting');
    expect(planned.items[0]!.dueOn).toBe('2026-12-05');
  });

  it('private', async () => {
    const userA = 'u-inb-priv-a';
    const userB = 'u-inb-priv-b';
    const a = await setupInboxUser(userA, 'PrivA');
    const b = await setupInboxUser(userB, 'PrivB');

    const itemA = await json<CaptureItemResult>(
      await postCapture(a.secret, {
        source: 'android:com.VCB',
        rawText:
          'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM',
      }),
    );

    // Second account sees empty inbox
    const inboxB = await json<InboxResponse>(
      await call('/api/me/personal/inbox', as(b.sid)),
    );
    expect(inboxB.days).toEqual([]);
    expect(inboxB.dismissed).toEqual([]);
    expect(inboxB.notPayment).toEqual([]);
    expect(inboxB.oldestWaitingDays).toBe(0);

    // Second account gets 404 on raw
    const rawB = await call(`/api/me/personal/inbox/${itemA.id}/raw`, as(b.sid));
    expect(rawB.status).toBe(404);

    // Second account batch confirm on user A's id -> NOT_FOUND
    const batchBRes = await postJson('/api/me/personal/inbox/confirm-batch', b.sid, {
      ids: [itemA.id],
    });
    expect(batchBRes.status).toBe(200);
    const batchB = await json<BatchConfirmResult>(batchBRes);
    expect(batchB.results).toEqual([
      { id: itemA.id, ok: false, code: 'NOT_FOUND' },
    ]);

    // Switch off -> 403 on all inbox routes
    await switchOn(userA, 0);
    expect((await call('/api/me/personal/inbox', as(a.sid))).status).toBe(403);
    expect(
      (await call(`/api/me/personal/inbox/${itemA.id}/raw`, as(a.sid))).status,
    ).toBe(403);
    expect(
      (
        await postJson('/api/me/personal/inbox/confirm-batch', a.sid, {
          ids: [itemA.id],
        })
      ).status,
    ).toBe(403);
  });
});
