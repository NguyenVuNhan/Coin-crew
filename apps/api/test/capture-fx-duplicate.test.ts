import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type {
  CaptureDraft,
  CategoriesResponse,
  EntriesResponse,
  InboxResponse,
  ListResponse,
  WalletDetailResponse,
} from '@cc/core';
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

async function setupFxDupUser(userId: string, name: string) {
  const sid = await memberSid(userId, name);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);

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

  const cats = (
    await json<CategoriesResponse>(await call('/api/me/personal/categories', as(sid)))
  ).categories;
  const food = cats.find((c) => c.type === 'expense' && c.name === 'Ăn uống')!;

  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'iPhone Shortcut' }),
  );

  return { sid, wallet, food, secret: keyCreated.secret };
}

async function patchCaptureDraft(itemId: string, patch: Partial<CaptureDraft>): Promise<void> {
  const row = await env.DB.prepare('SELECT draft FROM personal_planned_items WHERE id = ?')
    .bind(itemId)
    .first<{ draft: string }>();
  const current = JSON.parse(row!.draft) as CaptureDraft;
  const next: CaptureDraft = { ...current, ...patch };
  await env.DB.prepare('UPDATE personal_planned_items SET draft = ? WHERE id = ?')
    .bind(JSON.stringify(next), itemId)
    .run();
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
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

describe('capture duplicate detection by foreign amount', () => {
  it('flags CNY 120 capture as duplicate of logged ¥120 fx entry in VND wallet, and does not flag CNY 121', async () => {
    const { sid, wallet, food, secret } = await setupFxDupUser('u-cap-fx-1', 'CapFx1');

    const fx = {
      currency: 'CNY' as const,
      amount: 12000,
      rate: 3600,
      rateMode: 'rate' as const,
      rateSource: 'manual' as const,
    };

    const txRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 432_000,
      categoryId: food.id,
      date: '2026-11-28',
      note: 'Taobao',
      fx,
    });
    expect(txRes.status).toBe(201);
    const txBody = await json<EntriesResponse>(txRes);
    const entryId = txBody.entries[0]!.id;

    // Within 2 days (2026-11-29 vs 2026-11-28) -> flagged duplicate
    const dupRes = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'cny-120',
      amount: 12000,
      currency: 'CNY',
      merchant: 'Taobao',
      walletHint: 'VCB chính',
      occurredAt: '2026-11-29T10:00',
    });
    expect(dupRes.status).toBe(200);
    const dupBody = await json<CaptureItemResult>(dupRes);

    // ¥121 -> not flagged duplicate
    const nonDupRes = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'cny-121',
      amount: 12100,
      currency: 'CNY',
      merchant: 'Taobao',
      walletHint: 'VCB chính',
      occurredAt: '2026-11-29T10:05',
    });
    expect(nonDupRes.status).toBe(200);
    const nonDupBody = await json<CaptureItemResult>(nonDupRes);

    const inbox = await json<InboxResponse>(await call('/api/me/personal/inbox', as(sid)));
    const items = inbox.days.flatMap((d) => d.items);

    const flaggedItem = items.find((i) => i.id === dupBody.id);
    expect(flaggedItem).toBeDefined();
    expect(
      flaggedItem!.capture?.flags.some((f) => f.kind === 'transaction' && f.id === entryId),
    ).toBe(true);

    const nonDupItem = items.find((i) => i.id === nonDupBody.id);
    expect(nonDupItem).toBeDefined();
    expect(nonDupItem!.capture?.flags).toEqual([]);
  });

  it('recomputes D3 duplicate flag in inbox when ¥120 fx entry is logged after CNY 120 capture', async () => {
    const { sid, wallet, food, secret } = await setupFxDupUser('u-cap-fx-d3', 'CapFxD3');

    const capRes = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'cny-d3-120',
      amount: 12000,
      currency: 'CNY',
      merchant: 'Alipay',
      walletHint: 'VCB chính',
      occurredAt: '2026-11-29T10:00',
    });
    expect(capRes.status).toBe(200);
    const capBody = await json<CaptureItemResult>(capRes);
    expect(capBody.duplicate).toBe(false);

    const txRes = await postJson('/api/me/personal/transactions', sid, {
      type: 'expense',
      walletId: wallet.id,
      amount: 432_000,
      categoryId: food.id,
      date: '2026-11-29',
      note: 'Alipay',
      fx: {
        currency: 'CNY',
        amount: 12000,
        rate: 3600,
        rateMode: 'rate',
        rateSource: 'manual',
      },
    });
    expect(txRes.status).toBe(201);
    const txBody = await json<EntriesResponse>(txRes);
    const entryId = txBody.entries[0]!.id;

    const inbox = await json<InboxResponse>(await call('/api/me/personal/inbox', as(sid)));
    const item = inbox.days.flatMap((d) => d.items).find((i) => i.id === capBody.id);
    expect(item).toBeDefined();
    expect(
      item!.capture?.flags.some((f) => f.kind === 'transaction' && f.id === entryId),
    ).toBe(true);
  });

  it('one-tap confirm of CNY draft without entry throws 422 NEEDS_AMOUNT; confirm with entry + fx stores fx', async () => {
    const { sid, wallet, food, secret } = await setupFxDupUser('u-cap-fx-confirm', 'CapFxConfirm');

    const created = await json<CaptureItemResult>(
      await postCapture(secret, {
        source: 'shortcut',
        externalRef: 'cny-confirm-1',
        amount: 12000,
        currency: 'CNY',
        merchant: 'Meituan',
        occurredAt: '2026-11-29T12:00',
      }),
    );

    await patchCaptureDraft(created.id, {
      walletId: wallet.id,
      categoryId: food.id,
      currency: 'CNY',
      amount: 12000,
    });

    const refused = await postJson(`/api/me/personal/planned/${created.id}/confirm`, sid, {});
    expect(refused.status).toBe(422);
    const errBody = await json<{ error: { code: string } }>(refused);
    expect(errBody.error.code).toBe('NEEDS_AMOUNT');

    const fx = {
      currency: 'CNY' as const,
      amount: 12000,
      rate: 3600,
      rateMode: 'rate' as const,
      rateSource: 'manual' as const,
    };

    const confirmed = await postJson(`/api/me/personal/planned/${created.id}/confirm`, sid, {
      entry: {
        type: 'expense',
        walletId: wallet.id,
        categoryId: food.id,
        amount: 432_000,
        date: '2026-11-29',
        time: '12:00',
        note: 'Meituan',
        fx,
      },
    });
    expect(confirmed.status).toBe(200);

    const listRes = await json<ListResponse>(
      await call('/api/me/personal/transactions?month=2026-11', as(sid)),
    );
    const listEntries = listRes.rows
      .filter((r) => r.kind === 'entry')
      .map((r) => r.entry);
    expect(listEntries).toHaveLength(1);
    expect(listEntries[0]!.fx).toEqual(fx);
  });

  it('does not query personal_transaction_fx on the plain VND path', async () => {
    const { sid, secret } = await setupFxDupUser('u-cap-vnd-no-fx', 'CapVndNoFx');
    const prepareSpy = vi.spyOn(env.DB, 'prepare');

    const capRes = await postCapture(secret, {
      source: 'shortcut',
      externalRef: 'vnd-plain-1',
      amount: 85_000,
      currency: 'VND',
      merchant: 'GrabFood',
      walletHint: 'VCB chính',
      occurredAt: '2026-11-29T10:00',
    });
    expect(capRes.status).toBe(200);

    const inboxRes = await call('/api/me/personal/inbox', as(sid));
    expect(inboxRes.status).toBe(200);

    const queries = prepareSpy.mock.calls.map((c) => String(c[0]));
    expect(queries.some((sql) => sql.includes('personal_transaction_fx'))).toBe(false);
  });
});
