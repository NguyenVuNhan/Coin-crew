import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { AllocPlanInput, AllocPlanResponse, SuggestResponse } from '@cc/core-allocation';
import type { WalletDetailResponse } from '@cc/core';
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

async function createWallet(
  sid: string,
  input: {
    name: string;
    kind?: 'everyday' | 'investment' | 'saving';
    startAmount?: number;
    startDate?: string;
  },
): Promise<string> {
  const res = await addWallet(sid, {
    name: input.name,
    currency: 'VND',
    kind: input.kind ?? 'everyday',
    startAmount: input.startAmount ?? 0,
    startDate: input.startDate ?? '2026-01-01',
  });
  expect(res.status).toBe(201);
  return (await json<WalletDetailResponse>(res)).wallet.id;
}

async function createPlan(sid: string, input: AllocPlanInput) {
  const res = await postJson('/api/me/personal/allocation/plans', sid, input);
  expect(res.status).toBe(201);
  return (await json<AllocPlanResponse>(res)).plan;
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.DB.prepare('DELETE FROM personal_planned_items').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rule_tags').run();
  await env.DB.prepare('DELETE FROM personal_recurring_rules').run();
  await env.DB.prepare('DELETE FROM personal_wallet_rates').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_loans').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_day_triggers').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_services').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plan_lines').run();
  await env.DB.prepare('DELETE FROM personal_alloc_plans').run();
  await env.DB.prepare('DELETE FROM personal_alloc_wallets').run();
  await env.DB.prepare('DELETE FROM personal_loan_fund_settings').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_part_defaults').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_figures').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_payments').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_fees').run();
  await env.DB.prepare('DELETE FROM personal_contract_loan_rates').run();
  await env.DB.prepare('DELETE FROM personal_contract_loans').run();
  await env.DB.prepare('DELETE FROM personal_category_visibility').run();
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

describe('allocation loan cutover', () => {
  it('ignores historic loan lines and fund overrides while preserving ordinary suggestions', async () => {
    setVnDate('2026-06-05');
    const userId = 'u-alloc-cutover';
    const { sid } = await setupUser(userId, 'Owner');
    const salary = await createWallet(sid, { name: 'Salary', startAmount: 50_000_000 });
    const savings = await createWallet(sid, { name: 'Savings', kind: 'saving' });
    const plan = await createPlan(sid, {
      name: 'Payday',
      kinds: [{ targetType: 'wallet', targetId: savings, targetBps: 10_000 }],
    });
    const suggest = () => postJson('/api/me/personal/allocation/suggest', sid, {
      amount: 20_000_000, sourceWalletId: salary, basis: 'payday',
    });
    const before = await json<SuggestResponse>(await suggest());
    expect(before.lines).toHaveLength(1);

    await env.DB.prepare(
      `INSERT INTO personal_contract_loans
         (id, user_id, name, principal, start_date, end_date, interest_json, fund_wallet_id, created_at, updated_at)
       VALUES ('legacy-loan', ?, 'Home', 2000000000, '2026-01-01', '2036-01-01', ?, ?, '2026-01-01', '2026-01-01')`,
    ).bind(userId, JSON.stringify({ kind: 'yearly', mmdd: '12-25' }), savings).run();
    await env.DB.prepare(
      `INSERT INTO personal_contract_loan_rates (id, loan_id, user_id, from_date, part_a_micro, part_b_micro)
       VALUES ('legacy-rate', 'legacy-loan', ?, '2026-01-01', 70000, 25000)`,
    ).bind(userId).run();
    const legacyLine = { loanId: 'legacy-loan', mode: 'fixed', amount: 15_000_000, bps: null };
    await env.DB.prepare(
      `INSERT INTO personal_alloc_plan_loans (plan_id, loan_id, user_id, mode, amount)
       VALUES (?, ?, ?, ?, ?)`,
    ).bind(plan.id, legacyLine.loanId, userId, legacyLine.mode, legacyLine.amount).run();

    const res = await suggest();
    expect(res.status).toBe(200);
    const after = await json<SuggestResponse>(res);
    expect(after).toEqual({ ...before, plan: { ...before.plan, loans: [legacyLine] } });

    const update = await call(`/api/me/personal/allocation/plans/${plan.id}`, {
      method: 'PUT',
      headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Reviewed payday', kinds: plan.kinds, loans: [] }),
    });
    expect(update.status).toBe(200);
    expect((await json<AllocPlanResponse>(update)).plan.loans).toEqual([legacyLine]);

    const cleared = await call(`/api/me/personal/allocation/plans/${plan.id}`, {
      method: 'PUT',
      headers: { Cookie: `sid=${sid}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Reviewed payday', kinds: plan.kinds, clearLoanReview: true }),
    });
    expect(cleared.status).toBe(200);
    expect((await json<AllocPlanResponse>(cleared)).plan.loans).toEqual([]);
  });

  it('rejects saved suggestions with retired loan transfer parts', async () => {
    const { sid } = await setupUser('u-alloc-stale', 'Owner');
    const salary = await createWallet(sid, { name: 'Salary', startAmount: 50_000_000 });
    const savings = await createWallet(sid, { name: 'Savings', kind: 'saving' });
    const plan = await createPlan(sid, { name: 'Payday' });
    const response = await postJson('/api/me/personal/allocation/accept', sid, {
      planId: plan.id,
      amount: 1_000_000,
      sourceWalletId: salary,
      lines: [{ walletId: savings, amount: 1_000_000, parts: [
        { kindId: null, amount: 1_000_000, lineId: 'loan-cover:old-wallet' },
      ] }],
    });
    expect(response.status).toBe(422);
  });
});
