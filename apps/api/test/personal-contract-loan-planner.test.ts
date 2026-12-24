import { describe, it, expect, afterEach, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { AllocPlanInput, AllocPlanResponse, AllocPlansResponse } from '@cc/core-allocation';
import type { PlannedItemsResponse, WalletDetailResponse } from '@cc/core';
import { runAllocDayTriggers } from '../src/personal/allocationDayTrigger';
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
    currency?: string;
    kind?: 'everyday' | 'investment' | 'saving';
    startAmount?: number;
    startDate?: string;
  },
): Promise<string> {
  const res = await addWallet(sid, {
    name: input.name,
    currency: input.currency ?? 'VND',
    kind: input.kind ?? 'everyday',
    startAmount: input.startAmount ?? 0,
    startDate: input.startDate ?? '2026-01-01',
  });
  expect(res.status).toBe(201);
  return (await json<WalletDetailResponse>(res)).wallet.id;
}

async function createKind(sid: string, name: string): Promise<string> {
  const res = await postJson('/api/me/personal/categories', sid, {
    type: 'expense',
    name,
    icon: 'tag',
    parentId: null,
  });
  expect(res.status).toBe(201);
  return (await json<{ category: { id: string } }>(res)).category.id;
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

describe('retired contract loan planner', () => {
  it('removes the planner and the legacy fund configuration routes', async () => {
    const { sid } = await setupUser('u-planner-retired', 'Owner');
    const wallet = await createWallet(sid, { name: 'Savings', kind: 'saving' });
    const prefix = '/api/me/personal/loans';
    expect((await call(`${prefix}/planner`, as(sid))).status).toBe(404);
    expect((await call(`${prefix}/funds/${wallet}`, as(sid))).status).toBe(404);
    expect((await call(`${prefix}/funds/${wallet}`, { method: 'PUT', ...as(sid) })).status).toBe(404);
  });

  it('provides the allocation income estimate without loading the loan planner', async () => {
    setVnDate('2026-06-05');
    const { sid } = await setupUser('u-allocation-estimate', 'Owner');
    const res = await call('/api/me/personal/allocation/income-estimate', as(sid));
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ amount: 0 });
  });

  it('fixed-day trigger queues one suggestion on that day, not twice, and skips personal-off users', async () => {
    setVnDate('2026-12-05');
    const { sid } = await setupUser('u-lp-day', 'Owner');
    const wSalary = await createWallet(sid, { name: 'Lương' });
    const kEtf = await createKind(sid, 'ETF');

    const plan = await createPlan(sid, {
      name: 'Ngày 5 hàng tháng',
      trigger: { walletId: wSalary, dayOfMonth: 5 },
      kinds: [{ targetType: 'category', targetId: kEtf, targetBps: 10000 }],
    });
    expect(plan.trigger.dayOfMonth).toBe(5);

    const listed = (
      await json<AllocPlansResponse>(await call('/api/me/personal/allocation/plans', as(sid)))
    ).plans;
    expect(listed[0]!.trigger.dayOfMonth).toBe(5);

    const rWrongDay = await runAllocDayTriggers(env, new Date('2026-12-04T08:00:00.000Z'));
    expect(rWrongDay.queued).toBe(0);

    const rDay1 = await runAllocDayTriggers(env, new Date('2026-12-05T08:00:00.000Z'));
    expect(rDay1.queued).toBe(1);

    const rDay2 = await runAllocDayTriggers(env, new Date('2026-12-05T12:00:00.000Z'));
    expect(rDay2.queued).toBe(0);

    const planned = (
      await json<PlannedItemsResponse>(await call('/api/me/personal/planned', as(sid)))
    ).items;
    const suggestions = planned.filter((i) => i.kind === 'alloc_suggestion');
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]!.dueOn).toBe('2026-12-05');

    const row = await env.DB.prepare('SELECT ref_key FROM personal_planned_items WHERE id = ?')
      .bind(suggestions[0]!.id)
      .first<{ ref_key: string }>();
    expect(row?.ref_key).toBe(`${plan.id}:day:2026-12-05`);

    // Personal switch off -> skips
    await switchOn('u-lp-day', 0);
    setVnDate('2026-12-07');
    const resOff = await runAllocDayTriggers(env, new Date('2026-12-07T08:00:00.000Z'));
    expect(resOff.queued).toBe(0);
  });

});
