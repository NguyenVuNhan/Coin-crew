import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import {
  personalAllocWallets,
  personalAllocPlans,
  personalAllocPlanLines,
  personalAllocPlanServices,
  personalWalletRates,
} from '@cc/api-db/schema';
import { seedUser } from './helpers';

const NOW = '2026-11-29T00:00:00.000Z';

async function colsOf(table: string): Promise<string[]> {
  const res = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  return res.results.map((r) => r.name);
}

async function seedCategory(id: string, userId: string, name: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO personal_categories (id, user_id, parent_id, type, name, icon, hidden, sort_order, created_at, updated_at)
     VALUES (?, ?, NULL, 'expense', ?, 'tag', 0, 0, ?, ?)`,
  )
    .bind(id, userId, name, NOW, NOW)
    .run();
}

async function seedWallet(id: string, userId: string, name: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO personal_wallets
     (id, user_id, name, currency, start_amount, start_date, is_default, created_at, updated_at)
     VALUES (?, ?, ?, 'VND', 0, '2026-11-01', 0, ?, ?)`,
  )
    .bind(id, userId, name, NOW, NOW)
    .run();
}

describe('personal allocation tables (0042)', () => {
  it('all five tables exist with their columns in order, and personal_alloc_kinds is gone', async () => {
    expect(personalAllocWallets.walletId).toBeDefined();
    expect(personalAllocPlans.id).toBeDefined();
    expect(personalAllocPlanLines.id).toBeDefined();
    expect(personalAllocPlanServices.planId).toBeDefined();
    expect(personalWalletRates.walletId).toBeDefined();

    expect(await colsOf('personal_alloc_kinds')).toEqual([]);

    expect(await colsOf('personal_alloc_wallets')).toEqual([
      'wallet_id',
      'user_id',
      'fund_target',
      'fund_target_currency',
      'fund_due_mmdd',
      'fund_priority',
      'updated_at',
    ]);

    expect(await colsOf('personal_alloc_plans')).toEqual([
      'id',
      'user_id',
      'name',
      'is_current',
      'lean_preset',
      'round_step',
      'priority_cap_pct',
      'trigger_rule_id',
      'trigger_category_id',
      'trigger_wallet_id',
      'sort_order',
      'created_at',
      'updated_at',
    ]);

    expect(await colsOf('personal_alloc_plan_lines')).toEqual([
      'id',
      'plan_id',
      'user_id',
      'line_type',
      'sort_order',
      'category_id',
      'wallet_id',
      'rule_id',
      'amount',
      'bps',
    ]);

    expect(await colsOf('personal_alloc_plan_services')).toEqual([
      'plan_id',
      'user_id',
      'category_id',
      'wallet_id',
      'bps',
    ]);

    expect(await colsOf('personal_wallet_rates')).toEqual([
      'wallet_id',
      'user_id',
      'for_amount',
      'vnd_amount',
      'set_on',
    ]);
  });

  it('applies exact defaults on personal_alloc_plans', async () => {
    await seedUser('u-alloc-def', 'Alloc Defaults User');

    await env.DB.prepare(
      `INSERT INTO personal_alloc_plans (id, user_id, name, created_at, updated_at)
       VALUES ('pl-def-1', 'u-alloc-def', 'Kế hoạch chính', ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();

    const row = await env.DB.prepare(
      `SELECT is_current, lean_preset, round_step, priority_cap_pct, sort_order
       FROM personal_alloc_plans WHERE id = 'pl-def-1'`,
    ).first<{
      is_current: number;
      lean_preset: string;
      round_step: number;
      priority_cap_pct: number;
      sort_order: number;
    }>();

    expect(row).toEqual({
      is_current: 0,
      lean_preset: 'normal',
      round_step: 10000,
      priority_cap_pct: 50,
      sort_order: 0,
    });
  });

  it('rejects a second current plan for the same user, while allowing multiple non-current plans', async () => {
    await seedUser('u-alloc-cur-1', 'Alloc Current 1');
    await seedUser('u-alloc-cur-2', 'Alloc Current 2');

    await env.DB.prepare(
      `INSERT INTO personal_alloc_plans (id, user_id, name, is_current, created_at, updated_at)
       VALUES ('pl-cur-1', 'u-alloc-cur-1', 'Plan A', 1, ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_alloc_plans (id, user_id, name, is_current, created_at, updated_at)
         VALUES ('pl-cur-2', 'u-alloc-cur-1', 'Plan B', 1, ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow();

    // Multiple non-current plans for the same user are allowed
    await env.DB.prepare(
      `INSERT INTO personal_alloc_plans (id, user_id, name, is_current, created_at, updated_at)
       VALUES ('pl-cur-3', 'u-alloc-cur-1', 'Plan C', 0, ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();
    await env.DB.prepare(
      `INSERT INTO personal_alloc_plans (id, user_id, name, is_current, created_at, updated_at)
       VALUES ('pl-cur-4', 'u-alloc-cur-1', 'Plan D', 0, ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();

    // Another user can have their own current plan
    await env.DB.prepare(
      `INSERT INTO personal_alloc_plans (id, user_id, name, is_current, created_at, updated_at)
       VALUES ('pl-cur-5', 'u-alloc-cur-2', 'Plan Other', 1, ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();
  });

  it('deleting a category cascades the plan lines and services that use it as a kind', async () => {
    await seedUser('u-alloc-k1', 'Alloc Kind 1');
    await seedWallet('w-alloc-k1', 'u-alloc-k1', 'SSI');
    await seedCategory('c-alloc-k1', 'u-alloc-k1', 'ETF');

    await env.DB.prepare(
      `INSERT INTO personal_alloc_plans (id, user_id, name, is_current, created_at, updated_at)
       VALUES ('pl-k1', 'u-alloc-k1', 'Main', 1, ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();
    await env.DB.prepare(
      `INSERT INTO personal_alloc_plan_lines (id, plan_id, user_id, line_type, sort_order, category_id, bps)
       VALUES ('ln-k1', 'pl-k1', 'u-alloc-k1', 'kind', 0, 'c-alloc-k1', 10000)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO personal_alloc_plan_services (plan_id, user_id, category_id, wallet_id, bps)
       VALUES ('pl-k1', 'u-alloc-k1', 'c-alloc-k1', 'w-alloc-k1', 10000)`,
    ).run();

    await env.DB.prepare("DELETE FROM personal_categories WHERE id = 'c-alloc-k1'").run();

    for (const table of ['personal_alloc_plan_lines', 'personal_alloc_plan_services']) {
      const row = await env.DB.prepare(
        `SELECT count(*) AS n FROM ${table} WHERE category_id = 'c-alloc-k1'`,
      ).first<{ n: number }>();
      expect(row?.n, `${table} should cascade on category delete`).toBe(0);
    }
  });

  it('enforces CHECK constraints on lean_preset, line_type and bps', async () => {
    await seedUser('u-alloc-chk', 'Alloc Check User');
    await seedWallet('w-alloc-chk', 'u-alloc-chk', 'SSI');

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_alloc_plans (id, user_id, name, lean_preset, created_at, updated_at)
         VALUES ('pl-bad-lean', 'u-alloc-chk', 'Bad', 'extreme', ?, ?)`,
      )
        .bind(NOW, NOW)
        .run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await env.DB.prepare(
      `INSERT INTO personal_alloc_plans (id, user_id, name, created_at, updated_at)
       VALUES ('pl-chk-1', 'u-alloc-chk', 'Good', ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();

    await seedCategory('k-chk-1', 'u-alloc-chk', 'ETF');

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_alloc_plan_lines (id, plan_id, user_id, line_type, sort_order)
         VALUES ('ln-bad-type', 'pl-chk-1', 'u-alloc-chk', 'other', 0)`,
      ).run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_alloc_plan_lines (id, plan_id, user_id, line_type, sort_order, category_id, bps)
         VALUES ('ln-bad-bps', 'pl-chk-1', 'u-alloc-chk', 'kind', 0, 'k-chk-1', 10001)`,
      ).run(),
    ).rejects.toThrow(/CHECK constraint failed/);

    await expect(
      env.DB.prepare(
        `INSERT INTO personal_alloc_plan_services (plan_id, user_id, category_id, wallet_id, bps)
         VALUES ('pl-chk-1', 'u-alloc-chk', 'k-chk-1', 'w-alloc-chk', -1)`,
      ).run(),
    ).rejects.toThrow(/CHECK constraint failed/);
  });

  it('deleting a wallet cascades its alloc rows', async () => {
    await seedUser('u-alloc-cas', 'Alloc Cascade User');
    await seedWallet('w-alloc-cas', 'u-alloc-cas', 'Savings');

    await seedCategory('k-cas-1', 'u-alloc-cas', 'Tiết kiệm');

    await env.DB.prepare(
      `INSERT INTO personal_alloc_plans (id, user_id, name, is_current, created_at, updated_at)
       VALUES ('pl-cas-1', 'u-alloc-cas', 'Main', 1, ?, ?)`,
    )
      .bind(NOW, NOW)
      .run();

    await env.DB.prepare(
      `INSERT INTO personal_alloc_wallets (wallet_id, user_id, fund_target, fund_target_currency, fund_priority, updated_at)
       VALUES ('w-alloc-cas', 'u-alloc-cas', 100000000, 'VND', 1, ?)`,
    )
      .bind(NOW)
      .run();

    await env.DB.prepare(
      `INSERT INTO personal_alloc_plan_lines (id, plan_id, user_id, line_type, sort_order, wallet_id, amount)
       VALUES ('ln-cas-1', 'pl-cas-1', 'u-alloc-cas', 'fixed', 0, 'w-alloc-cas', 40000000)`,
    ).run();

    await env.DB.prepare(
      `INSERT INTO personal_alloc_plan_services (plan_id, user_id, category_id, wallet_id, bps)
       VALUES ('pl-cas-1', 'u-alloc-cas', 'k-cas-1', 'w-alloc-cas', 10000)`,
    ).run();

    await env.DB.prepare(
      `INSERT INTO personal_wallet_rates (wallet_id, user_id, for_amount, vnd_amount, set_on)
       VALUES ('w-alloc-cas', 'u-alloc-cas', 1250, 32500000, '2026-11-29')`,
    ).run();

    await env.DB.prepare("DELETE FROM personal_wallets WHERE id = 'w-alloc-cas'").run();

    const tables = [
      'personal_alloc_wallets',
      'personal_alloc_plan_lines',
      'personal_alloc_plan_services',
      'personal_wallet_rates',
    ];
    for (const table of tables) {
      const row = await env.DB.prepare(
        `SELECT count(*) AS n FROM ${table} WHERE wallet_id = 'w-alloc-cas'`,
      ).first<{ n: number }>();
      expect(row?.n, `${table} should cascade on wallet delete`).toBe(0);
    }
  });
});
