import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { getDb } from '@cc/api-db/client';
import { personalTransactionFx } from '@cc/api-db/schema';
import { seedUser } from './helpers';

const NOW = '2026-12-02T00:00:00.000Z';

interface PragmaCol {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

describe('personal entry fx schema and migration 0044', () => {
  it('creates personal_transaction_fx table with expected columns, NOT NULLs, pk, and index', async () => {
    expect(personalTransactionFx.transactionId).toBeDefined();
    expect(personalTransactionFx.userId).toBeDefined();
    expect(personalTransactionFx.currency).toBeDefined();
    expect(personalTransactionFx.amount).toBeDefined();
    expect(personalTransactionFx.rate).toBeDefined();
    expect(personalTransactionFx.rateMode).toBeDefined();
    expect(personalTransactionFx.rateSource).toBeDefined();
    expect(personalTransactionFx.createdAt).toBeDefined();

    const res = await env.DB.prepare('PRAGMA table_info(personal_transaction_fx)').all<PragmaCol>();
    const byName = Object.fromEntries(res.results.map((r) => [r.name, r]));

    expect(Object.keys(byName)).toEqual([
      'transaction_id',
      'user_id',
      'currency',
      'amount',
      'rate',
      'rate_mode',
      'rate_source',
      'created_at',
    ]);

    expect(byName.transaction_id?.pk).toBe(1);
    expect(byName.user_id?.notnull).toBe(1);
    expect(byName.currency?.notnull).toBe(1);
    expect(byName.amount?.notnull).toBe(1);
    expect(byName.rate?.notnull).toBe(1);
    expect(byName.rate_mode?.notnull).toBe(1);
    expect(byName.rate_source?.notnull).toBe(1);
    expect(byName.created_at?.notnull).toBe(1);

    const idxRes = await env.DB.prepare('PRAGMA index_list(personal_transaction_fx)').all<{ name: string }>();
    expect(idxRes.results.map((r) => r.name)).toContain('personal_tx_fx_user_cur_idx');
  });

  it('cascades delete from personal_transactions and enforces rate_mode / rate_source CHECK constraints', async () => {
    const uid = 'u-fx-cas';
    await seedUser(uid, 'FX User');

    await env.DB.prepare(
      "INSERT INTO personal_wallets (id, user_id, name, currency, start_amount, start_date, is_default, created_at, updated_at) VALUES ('w-fx', ?, 'VND Cash', 'VND', 0, '2026-01-01', 1, ?, ?)",
    )
      .bind(uid, NOW, NOW)
      .run();

    await env.DB.prepare(
      "INSERT INTO personal_transactions (id, user_id, wallet_id, type, amount, asset_id, quantity, date, created_at, updated_at) VALUES ('tx-fx-1', ?, 'w-fx', 'expense', 250000, NULL, NULL, '2026-12-02', ?, ?)",
    )
      .bind(uid, NOW, NOW)
      .run();

    await expect(
      env.DB.prepare(
        "INSERT INTO personal_transaction_fx (transaction_id, user_id, currency, amount, rate, rate_mode, rate_source, created_at) VALUES ('tx-fx-1', ?, 'USD', 1000, 25000, 'x', 'manual', ?)",
      )
        .bind(uid, NOW)
        .run(),
    ).rejects.toThrow();

    await expect(
      env.DB.prepare(
        "INSERT INTO personal_transaction_fx (transaction_id, user_id, currency, amount, rate, rate_mode, rate_source, created_at) VALUES ('tx-fx-1', ?, 'USD', 1000, 25000, 'rate', 'x', ?)",
      )
        .bind(uid, NOW)
        .run(),
    ).rejects.toThrow();

    const db = getDb(env);
    await db.insert(personalTransactionFx).values({
      transactionId: 'tx-fx-1',
      userId: uid,
      currency: 'USD',
      amount: 1000,
      rate: 25000,
      rateMode: 'rate',
      rateSource: 'online',
      createdAt: NOW,
    });

    const row = await db
      .select()
      .from(personalTransactionFx)
      .where(eq(personalTransactionFx.transactionId, 'tx-fx-1'))
      .get();

    expect(row).toEqual({
      transactionId: 'tx-fx-1',
      userId: uid,
      currency: 'USD',
      amount: 1000,
      rate: 25000,
      rateMode: 'rate',
      rateSource: 'online',
      createdAt: NOW,
    });

    await env.DB.prepare("DELETE FROM personal_transactions WHERE id = 'tx-fx-1'").run();

    const afterDel = await env.DB.prepare(
      "SELECT count(*) AS n FROM personal_transaction_fx WHERE transaction_id = 'tx-fx-1'",
    ).first<{ n: number }>();
    expect(afterDel?.n).toBe(0);
  });
});
