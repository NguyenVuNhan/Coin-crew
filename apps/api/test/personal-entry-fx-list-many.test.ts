import { describe, it, expect, afterEach } from 'vitest';
import { env } from 'cloudflare:test';
import type { ListResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });

afterEach(async () => {
  await env.DB.prepare('DELETE FROM personal_transaction_fx').run();
  await env.DB.prepare('DELETE FROM personal_sync_deletions').run();
  await env.DB.prepare('DELETE FROM personal_sync_state').run();
  await env.DB.prepare('DELETE FROM personal_transaction_tags').run();
  await env.DB.prepare('DELETE FROM personal_transactions').run();
  await env.DB.prepare('DELETE FROM personal_tags').run();
  await env.DB.prepare('DELETE FROM personal_categories').run();
  await env.DB.prepare('DELETE FROM personal_wallet_settings').run();
  await env.DB.prepare('DELETE FROM personal_wallets').run();
  await env.DB.prepare('DELETE FROM user_personal_settings').run();
});

describe('GET /api/me/personal/transactions — single-query fx join', () => {
  it('returns all fx rows for a date range with 300 foreign entries', async () => {
    const userId = 'u-fx-list-300';
    const sid = await memberSid(userId, userId);
    await switchOn(userId);

    const walletId = 'w-fx-list-300';
    const now = '2026-11-19T00:00:00.000Z';
    await env.DB.prepare(
      "INSERT INTO personal_wallets (id, user_id, name, currency, start_amount, start_date, is_default, created_at, updated_at) VALUES (?, ?, 'Cash', 'VND', 0, '2026-01-01', 1, ?, ?)",
    )
      .bind(walletId, userId, now, now)
      .run();

    const total = 300;
    const batchSize = 50;
    for (let i = 0; i < total; i += batchSize) {
      const stmts = [];
      const end = Math.min(i + batchSize, total);
      for (let j = i; j < end; j++) {
        const id = `tx-range-${String(j + 1).padStart(4, '0')}`;
        const day = String((j % 28) + 1).padStart(2, '0');
        const month = j < 150 ? '2026-10' : '2026-11';
        stmts.push(
          env.DB.prepare(
            "INSERT INTO personal_transactions (id, user_id, wallet_id, type, amount, date, created_at, updated_at, sync_version) VALUES (?, ?, ?, 'expense', 360000, ?, ?, ?, 0)",
          ).bind(id, userId, walletId, `${month}-${day}`, now, now),
          env.DB.prepare(
            "INSERT INTO personal_transaction_fx (transaction_id, user_id, currency, amount, rate, rate_mode, rate_source, created_at) VALUES (?, ?, 'CNY', ?, 3600, 'rate', 'manual', ?)",
          ).bind(id, userId, 10_000 + j, now),
        );
      }
      await env.DB.batch(stmts);
    }

    const res = await call(
      '/api/me/personal/transactions?from=2026-10-01&to=2026-11-30',
      as(sid),
    );
    expect(res.status).toBe(200);
    const body = await json<ListResponse>(res);
    const entries = body.rows.filter((r) => r.kind === 'entry').map((r) => r.entry);
    expect(entries).toHaveLength(total);
    for (const e of entries) {
      expect(e.fx).toBeDefined();
      expect(e.fx?.currency).toBe('CNY');
      expect(e.fx?.rate).toBe(3600);
    }
  });
});
