import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, CAPTURE_TEST_SOURCE, type CaptureKeyCreated } from '@cc/core-capture';
import {
  type BatchConfirmResult,
  type CategoriesResponse,
  type InboxItemView,
  type InboxResponse,
  type WalletDetailResponse,
} from '@cc/core';
import { type CaptureItemResult } from '@cc/api-domain';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

const READABLE_TEXT =
  'TK 0011****1234 -85,000VND luc 19:40 29/11/2026. SD 23,400,000VND. ND: GRAB*FOOD 8821 HCM';

function lineBody(source: string, epochMs: number, title: string, text: string): string {
  return [CAPTURE_LINE_MAGIC, source, String(epochMs), title, text].join('\n');
}

const readableBody = () =>
  lineBody('com.VCB', Date.UTC(2026, 10, 29, 12, 40, 0), 'VCB Digibank', READABLE_TEXT);

const unreadableBody = () =>
  lineBody(
    'com.VCB',
    Date.UTC(2026, 11, 9, 2, 0, 0),
    'VCB Digibank',
    'Tai khoan 0011001234567 vua co bien dong. Mo ung dung de xem chi tiet',
  );

const testBody = () =>
  lineBody(CAPTURE_TEST_SOURCE, Date.UTC(2026, 11, 9, 2, 0, 0), 'CoinCrew', 'Thử kết nối MacroDroid');

function postLineCapture(secret: string, body: string): Promise<Response> {
  return call('/api/capture/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
    body,
  });
}

async function setupUser(userId: string, name: string, consent: 'yes' | 'no' | null) {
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
  if (consent !== null) {
    const res = await postJson('/api/me/personal/capture/consent', sid, { choice: consent }, 'PUT');
    expect(res.status).toBe(200);
  }
  const keyCreated = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid · 09/12' }),
  );
  return { sid, secret: keyCreated.secret, wallet, food };
}

async function ingest(secret: string, body: string): Promise<string> {
  const res = await postLineCapture(secret, body);
  expect(res.status).toBe(200);
  return (await json<CaptureItemResult>(res)).id;
}

async function count(table: string, where = ''): Promise<number> {
  const row = await env.DB.prepare(`SELECT count(*) AS n FROM ${table} ${where}`).first<{
    n: number;
  }>();
  return row?.n ?? 0;
}

async function inboxItem(sid: string, id: string): Promise<InboxItemView | undefined> {
  const inbox = await json<InboxResponse>(await call('/api/me/personal/inbox', as(sid)));
  return inbox.days.flatMap((d) => d.items).find((i) => i.id === id);
}

afterEach(async () => {
  for (const table of [
    'personal_capture_ai_queue',
    'capture_samples',
    'personal_capture_consent',
    'personal_capture_flags',
    'personal_capture_raw',
    'personal_capture_seen',
    'personal_capture_counters',
    'personal_capture_templates',
    'personal_capture_accounts',
    'personal_merchant_memory',
    'personal_capture_keys',
    'personal_planned_items',
    'personal_budget_excluded_wallets',
    'personal_budget_limits',
    'personal_budgets',
    'personal_transaction_tags',
    'personal_transactions',
    'personal_categories',
    'personal_wallet_balances',
    'personal_wallet_options',
    'personal_wallet_settings',
    'personal_wallet_credit',
    'personal_wallets',
    'personal_sync_deletions',
    'personal_sync_state',
    'user_personal_settings',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

describe('inbox: android test items and corrected samples', () => {
  it('a test item cannot be confirmed, is left out of confirm-batch, and can be dismissed', async () => {
    const { sid, secret, wallet, food } = await setupUser('u-ai-test', 'AiTest', 'yes');
    const id = await ingest(secret, testBody());

    const view = await inboxItem(sid, id);
    expect(view).toBeDefined();
    expect(view!.capture?.looksFine).toBe(false);

    const confirmRes = await postJson(`/api/me/personal/planned/${id}/confirm`, sid, {
      entry: {
        type: 'expense',
        walletId: wallet.id,
        categoryId: food.id,
        amount: 10_000,
        date: '2026-12-09',
        time: '09:00',
      },
    });
    expect(confirmRes.status).toBe(409);
    expect((await json<{ error: { code: string } }>(confirmRes)).error.code).toBe('TEST_ITEM');
    expect(await count('personal_transactions')).toBe(0);

    const batchRes = await postJson('/api/me/personal/inbox/confirm-batch', sid, { ids: [id] });
    expect(batchRes.status).toBe(200);
    const batch = await json<BatchConfirmResult>(batchRes);
    expect(batch.results).toEqual([{ id, ok: false, code: 'TEST_ITEM' }]);
    expect(await count('personal_transactions')).toBe(0);

    const dismissRes = await postJson(`/api/me/personal/inbox/${id}/dismiss`, sid, {});
    expect(dismissRes.status).toBe(200);
    const row = await env.DB.prepare('SELECT status FROM personal_planned_items WHERE id = ?')
      .bind(id)
      .first<{ status: string }>();
    expect(row!.status).toBe('dismissed');
    expect(await count('personal_transactions')).toBe(0);
    expect(await count('capture_samples')).toBe(0);
  });

  it('consent yes: a changed amount stores a corrected sample and the raw text is deleted', async () => {
    const { sid, secret, wallet, food } = await setupUser('u-ai-yes', 'AiYes', 'yes');
    const id = await ingest(secret, readableBody());
    expect(await count('capture_samples', "WHERE reason = 'corrected'")).toBe(0);

    const res = await postJson(`/api/me/personal/planned/${id}/confirm`, sid, {
      entry: {
        type: 'expense',
        walletId: wallet.id,
        categoryId: food.id,
        amount: 95_000,
        date: '2026-11-29',
        time: '19:40',
      },
    });
    expect(res.status).toBe(200);

    const samples = await env.DB.prepare(
      "SELECT source, reason, corrected_fields, masked_text FROM capture_samples WHERE reason = 'corrected'",
    ).all<{ source: string; reason: string; corrected_fields: string | null; masked_text: string }>();
    expect(samples.results).toHaveLength(1);
    const s = samples.results[0]!;
    expect(s.reason).toBe('corrected');
    expect(s.source).toBe('com.VCB');
    expect(JSON.parse(s.corrected_fields!)).toEqual(['amount']);
    expect(await count('personal_capture_raw')).toBe(0);
    expect(await count('personal_transactions')).toBe(1);
  });

  it('consent no: the same confirm stores no sample', async () => {
    const { sid, secret, wallet, food } = await setupUser('u-ai-no', 'AiNo', 'no');
    const id = await ingest(secret, readableBody());

    const res = await postJson(`/api/me/personal/planned/${id}/confirm`, sid, {
      entry: {
        type: 'expense',
        walletId: wallet.id,
        categoryId: food.id,
        amount: 95_000,
        date: '2026-11-29',
        time: '19:40',
      },
    });
    expect(res.status).toBe(200);
    expect(await count('capture_samples')).toBe(0);
    expect(await count('personal_capture_raw')).toBe(0);
  });

  it('filling an empty amount stores no corrected sample', async () => {
    const { sid, secret, wallet, food } = await setupUser('u-ai-fill', 'AiFill', 'yes');
    const id = await ingest(secret, unreadableBody());

    const res = await postJson(`/api/me/personal/planned/${id}/confirm`, sid, {
      entry: {
        type: 'expense',
        walletId: wallet.id,
        categoryId: food.id,
        amount: 50_000,
        date: '2026-12-09',
        time: '09:00',
      },
    });
    expect(res.status).toBe(200);
    expect(await count('capture_samples', "WHERE reason = 'corrected'")).toBe(0);
    expect(await count('personal_capture_raw')).toBe(0);
  });

  it('an item read by AI stays looksFine false while not trusted', async () => {
    const { sid, secret, wallet, food } = await setupUser('u-ai-read', 'AiRead', 'yes');
    const id = await ingest(secret, unreadableBody());

    const row = await env.DB.prepare('SELECT draft, meta FROM personal_planned_items WHERE id = ?')
      .bind(id)
      .first<{ draft: string; meta: string }>();
    const draft = JSON.parse(row!.draft) as Record<string, unknown>;
    const meta = JSON.parse(row!.meta) as Record<string, unknown>;
    const aiDraft = {
      ...draft,
      type: 'expense',
      amount: 50_000,
      currency: 'VND',
      walletId: wallet.id,
      categoryId: food.id,
      merchant: 'GRAB',
    };
    const aiMeta = {
      ...meta,
      trusted: false,
      needsAmount: false,
      ai: { provider: 'workers-ai', model: 'test-model', at: '2026-12-09T02:05:00.000Z' },
      read: { amount: 50_000, direction: 'out', merchant: 'GRAB', occurredAt: draft.occurredAt ?? null },
    };
    await env.DB.prepare('UPDATE personal_planned_items SET draft = ?, meta = ? WHERE id = ?')
      .bind(JSON.stringify(aiDraft), JSON.stringify(aiMeta), id)
      .run();

    const view = await inboxItem(sid, id);
    expect(view).toBeDefined();
    expect(view!.capture?.looksFine).toBe(false);
  });
});
