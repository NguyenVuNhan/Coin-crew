import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { CAPTURE_LINE_MAGIC, type CaptureKeyCreated } from '@cc/core-capture';
import { type CaptureDraft, type CaptureMeta, type InboxResponse } from '@cc/core';
import { type CaptureItemResult } from '@cc/api-domain';
import type { Env } from '@cc/api-db/env';
import { runCaptureAi } from '../src/capture/ai/runner';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });
const ACCOUNT = '0011001234567';
const aiEnv = { ...env, GEMINI_API_KEY: 'test-gemini', GROQ_API_KEY: 'test-groq' } as Env;

function body(epochMs: number, text: string): string {
  return [CAPTURE_LINE_MAGIC, 'com.VCB', String(epochMs), 'VCB Digibank', text].join('\n');
}
const unreadable = (n: number) =>
  body(Date.UTC(2026, 11, 9, 2, 0, n), `Tai khoan ${ACCOUNT} vua co bien dong so ${n}. Mo ung dung de xem chi tiet`);

async function setupUser(userId: string, consent: 'yes' | 'no' | null) {
  const sid = await memberSid(userId, userId);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  await addWallet(sid, { name: 'VCB chính', currency: 'VND', startAmount: 10_000_000, startDate: '2026-01-01' });
  if (consent !== null) {
    expect((await postJson('/api/me/personal/capture/consent', sid, { choice: consent }, 'PUT')).status).toBe(200);
  }
  const key = await json<CaptureKeyCreated>(
    await postJson('/api/me/personal/capture/keys', sid, { name: 'MacroDroid · 09/12' }),
  );
  return { sid, secret: key.secret };
}

async function capture(secret: string, text: string): Promise<string> {
  const res = await call('/api/capture/items', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'text/plain' },
    body: text,
  });
  expect(res.status).toBe(200);
  return (await json<CaptureItemResult>(res)).id!;
}

type Entry = Record<string, unknown>;
const entry = (i: number, extra: Entry = {}): Entry => ({
  i,
  amount: '50000',
  currency: 'VND',
  direction: 'out',
  merchant: 'GRAB FOOD',
  occurred_at: null,
  account_last4: '4567',
  not_payment: false,
  ...extra,
});
const geminiOk = (items: Entry[]) =>
  Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] });
const groqOk = (items: Entry[]) =>
  Response.json({ choices: [{ message: { content: JSON.stringify({ items }) } }] });

type Handler = { gemini: () => Response; groq: () => Response };
function mockFetch(h: Handler) {
  const bodies: { url: string; body: string }[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    bodies.push({ url, body: String(init?.body ?? '') });
    return url.includes('generativelanguage') ? h.gemini() : h.groq();
  });
  return { spy, bodies };
}

const later = (ms = 60_000) => new Date(Date.now() + ms);

async function count(table: string, where = ''): Promise<number> {
  const row = await env.DB.prepare(`SELECT count(*) AS n FROM ${table} ${where}`).first<{ n: number }>();
  return row?.n ?? 0;
}
async function itemRow(id: string) {
  const row = await env.DB.prepare('SELECT draft, meta FROM personal_planned_items WHERE id = ?')
    .bind(id)
    .first<{ draft: string; meta: string }>();
  return {
    draft: JSON.parse(row!.draft) as CaptureDraft,
    meta: JSON.parse(row!.meta) as CaptureMeta & { ai?: boolean },
  };
}
async function queueRow(id: string) {
  return env.DB.prepare('SELECT attempts, last_error FROM personal_capture_ai_queue WHERE item_id = ?')
    .bind(id)
    .first<{ attempts: number; last_error: string | null }>();
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const table of [
    'personal_capture_ai_calls',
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
    'personal_wallets',
    'personal_sync_deletions',
    'personal_sync_state',
    'user_personal_settings',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

describe('runCaptureAi', () => {
  it('fills the draft of an unknown-layout item, sets meta.ai, stays not fine, and clears the queue row', async () => {
    const { sid, secret } = await setupUser('u-ai-fill', 'yes');
    const id = await capture(secret, unreadable(1));
    const { spy } = mockFetch({ gemini: () => geminiOk([entry(0)]), groq: () => groqOk([]) });

    await runCaptureAi(aiEnv, later());

    expect(spy).toHaveBeenCalledTimes(1);
    const { draft, meta } = await itemRow(id);
    expect(draft.amount).toBe(50_000);
    expect(draft.type).toBe('expense');
    expect(draft.merchant).toBe('GRAB FOOD');
    expect(meta.ai).toBe(true);
    expect(meta.trusted).toBe(false);
    expect(meta.needsAmount).toBe(false);
    expect(meta.read).toMatchObject({ amount: 50_000, direction: 'out', merchant: 'GRAB FOOD' });
    expect(await count('personal_capture_ai_queue')).toBe(0);

    const inbox = await json<InboxResponse>(await call('/api/me/personal/inbox', as(sid)));
    const view = inbox.days.flatMap((d) => d.items).find((i) => i.id === id);
    expect(view?.capture?.looksFine).toBe(false);
    expect((view?.capture?.meta as CaptureMeta & { ai?: boolean }).ai).toBe(true);
  });

  it('masks the prompt: no account digits beyond the last 4, no balance, no name', async () => {
    const { secret } = await setupUser('u-ai-mask', 'yes');
    await capture(
      secret,
      body(
        Date.UTC(2026, 11, 9, 3, 20, 0),
        `TK ${ACCOUNT} -50,000VND luc 10:20 09/12/2026. SD 23,456,789VND. ND: NGUYEN VAN AN chuyen tien`,
      ),
    );
    const { bodies } = mockFetch({ gemini: () => geminiOk([entry(0)]), groq: () => groqOk([]) });

    await runCaptureAi(aiEnv, later());

    expect(bodies).toHaveLength(1);
    const sent = bodies[0]!.body;
    for (let i = 0; i + 5 <= ACCOUNT.length; i++) expect(sent).not.toContain(ACCOUNT.slice(i, i + 5));
    expect(sent).not.toContain('23,456,789');
    expect(sent).not.toContain('23456789');
    expect(sent).not.toContain('NGUYEN');
    expect(sent).not.toContain('u-ai-mask');
  });

  it('falls back to Groq on a Gemini 429 and records both attempts with no user id', async () => {
    const { secret } = await setupUser('u-ai-fallback', 'yes');
    const id = await capture(secret, unreadable(2));
    const { bodies } = mockFetch({
      gemini: () => new Response('Too many requests', { status: 429 }),
      groq: () => groqOk([entry(0, { amount: '75000' })]),
    });

    await runCaptureAi(aiEnv, later());

    expect(bodies.map((b) => (b.url.includes('groq') ? 'groq' : 'gemini'))).toEqual(['gemini', 'groq']);
    expect((await itemRow(id)).draft.amount).toBe(75_000);
    const calls = await env.DB.prepare(
      'SELECT provider, ok, error_code, items FROM personal_capture_ai_calls ORDER BY ok',
    ).all<{ provider: string; ok: number; error_code: string | null; items: number }>();
    expect(calls.results).toEqual([
      { provider: 'gemini', ok: 0, error_code: 'rate_limit', items: 1 },
      { provider: 'groq', ok: 1, error_code: null, items: 1 },
    ]);
    const cols = await env.DB.prepare('PRAGMA table_info(personal_capture_ai_calls)').all<{ name: string }>();
    expect(cols.results.map((c) => c.name)).not.toContain('user_id');
  });

  it('all providers failing bumps attempts, leaves the item alone, and drops the row after the third run', async () => {
    const { secret } = await setupUser('u-ai-fail', 'yes');
    const id = await capture(secret, unreadable(3));
    const before = await itemRow(id);
    mockFetch({
      gemini: () => new Response('boom', { status: 500 }),
      groq: () => new Response('boom', { status: 500 }),
    });

    await runCaptureAi(aiEnv, later());
    expect(await queueRow(id)).toMatchObject({ attempts: 1, last_error: 'other' });
    expect(await itemRow(id)).toEqual(before);

    await runCaptureAi(aiEnv, later(2 * 3_600_000));
    expect((await queueRow(id))!.attempts).toBe(2);
    await runCaptureAi(aiEnv, later(4 * 3_600_000));
    expect(await queueRow(id)).toBeNull();
    expect(await itemRow(id)).toEqual(before);
  });

  it('consent revoked mid-queue: no fetch and the row is deleted', async () => {
    const { secret } = await setupUser('u-ai-revoked', 'yes');
    await capture(secret, unreadable(4));
    expect(await count('personal_capture_ai_queue')).toBe(1);
    await env.DB.prepare("UPDATE personal_capture_consent SET choice = 'no' WHERE user_id = ?")
      .bind('u-ai-revoked')
      .run();
    const { spy } = mockFetch({ gemini: () => geminiOk([entry(0)]), groq: () => groqOk([entry(0)]) });

    await runCaptureAi(aiEnv, later());

    expect(spy).not.toHaveBeenCalled();
    expect(await count('personal_capture_ai_queue')).toBe(0);
  });

  it('partial batch output: the matched item is applied and the rest count as a failed attempt', async () => {
    const { secret } = await setupUser('u-ai-partial', 'yes');
    const ids = [await capture(secret, unreadable(5)), await capture(secret, unreadable(6)), await capture(secret, unreadable(7))];
    mockFetch({ gemini: () => geminiOk([entry(0), entry(7)]), groq: () => groqOk([]) });

    await runCaptureAi(aiEnv, later());

    const applied: string[] = [];
    const failed: string[] = [];
    for (const id of ids) {
      if ((await itemRow(id)).meta.ai) applied.push(id);
      else failed.push(id);
    }
    expect(applied).toHaveLength(1);
    expect(await queueRow(applied[0]!)).toBeNull();
    expect(failed).toHaveLength(2);
    for (const id of failed) expect((await queueRow(id))!.attempts).toBe(1);
  });

  it('skips confirmed or dismissed items and deletes their rows', async () => {
    const { secret } = await setupUser('u-ai-skip', 'yes');
    const a = await capture(secret, unreadable(8));
    const b = await capture(secret, unreadable(9));
    await env.DB.prepare("UPDATE personal_planned_items SET status = 'dismissed' WHERE id = ?").bind(a).run();
    await env.DB.prepare("UPDATE personal_planned_items SET status = 'confirmed' WHERE id = ?").bind(b).run();
    const { spy } = mockFetch({ gemini: () => geminiOk([entry(0), entry(1)]), groq: () => groqOk([]) });

    await runCaptureAi(aiEnv, later());

    expect(spy).not.toHaveBeenCalled();
    expect(await count('personal_capture_ai_queue')).toBe(0);
  });

  it('processes 10 of 40 queued items for one user', async () => {
    const { secret } = await setupUser('u-ai-many', 'yes');
    for (let n = 0; n < 40; n++) {
      if (n === 25) await env.DB.prepare('DELETE FROM personal_capture_counters').run();
      await capture(secret, unreadable(10 + n));
    }
    expect(await count('personal_capture_ai_queue')).toBe(40);
    const { spy } = mockFetch({
      gemini: () => geminiOk(Array.from({ length: 10 }, (_, i) => entry(i))),
      groq: () => groqOk([]),
    });

    await runCaptureAi(aiEnv, later());

    expect(spy).toHaveBeenCalledTimes(1);
    expect(await count('personal_capture_ai_queue')).toBe(30);
    expect(await count('personal_planned_items', `WHERE json_extract(meta, '$.ai') = 1`)).toBe(10);
  });
});
