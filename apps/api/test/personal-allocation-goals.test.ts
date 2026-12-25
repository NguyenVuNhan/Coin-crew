import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import type { AllocPlanInput, AllocPlanResponse, AllocPlansResponse, SuggestResponse } from '@cc/core-allocation';
import type { WalletDetailResponse, WalletSavingGoalInput } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const M = 1_000_000;
const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });
type Kind = NonNullable<AllocPlanInput['kinds']>[number];

let sid = '';
let userNo = 0;
let source = '';
let other = '';

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-05T03:00:00.000Z'));
  const userId = `u-alloc-goal-${++userNo}`;
  sid = await memberSid(userId, userId);
  await switchOn(userId);
  await seedLegacyStarters(userId);
  source = await wallet({ name: 'Lương', startAmount: 100 * M });
  other = await wallet({ name: 'Khác' });
});

afterEach(async () => {
  vi.useRealTimers();
  for (const table of ['personal_planned_items', 'personal_recurring_rules', 'personal_alloc_plan_services', 'personal_alloc_plan_lines', 'personal_alloc_plans', 'personal_term_deposits', 'personal_transactions', 'personal_wallets']) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

async function wallet(body: Record<string, unknown>): Promise<string> {
  const res = await addWallet(sid, { startAmount: 0, startDate: '2026-01-01', ...body });
  expect(res.status, await res.clone().text()).toBe(201);
  return (await json<WalletDetailResponse>(res)).wallet.id;
}

const saving = (savingGoal: WalletSavingGoalInput | null, startAmount = 0, o: Record<string, unknown> = {}) =>
  wallet({ name: 'Mục tiêu', kind: 'saving', startAmount, savingGoal, ...o });

const share = (walletId: string, pct: number): Kind => ({
  targetType: 'wallet', targetId: walletId, targetBps: pct * 100, services: [{ walletId, bps: 10_000 }],
});

async function makePlan(kinds: Kind[], o: Partial<AllocPlanInput> = {}): Promise<string> {
  const res = await postJson('/api/me/personal/allocation/plans', sid, {
    name: 'Kế hoạch', leanPreset: 'none', roundStep: 10_000,
    trigger: { walletId: source, dayOfMonth: 5 }, kinds, ...o,
  });
  expect(res.status, await res.clone().text()).toBe(201);
  return (await json<AllocPlanResponse>(res)).plan.id;
}

async function suggest(amount = 20 * M, body: Record<string, unknown> = {}): Promise<SuggestResponse> {
  const res = await postJson('/api/me/personal/allocation/suggest', sid, { amount, ...body });
  expect(res.status, await res.clone().text()).toBe(200);
  return json<SuggestResponse>(res);
}

const into = (s: SuggestResponse, walletId: string) =>
  s.lines.filter((l) => l.walletId === walletId).reduce((sum, l) => sum + l.amount, 0);

const DATED = { targetAmount: 12 * M, targetDate: '2027-06-05' };

describe('payday suggestion follows saving goals', () => {
  it('a dated goal gets its need, in the plan or not', async () => {
    const goal = await saving(DATED);
    const plan = await makePlan([share(other, 100)]);
    const outside = await suggest();
    expect(outside.lines.find((l) => l.key === `goal:${goal}`)).toMatchObject({ amount: 2 * M, reason: 'goal' });
    expect(into(outside, other)).toBe(18 * M);

    await call(`/api/me/personal/allocation/plans/${plan}`, { method: 'DELETE', ...as(sid) });
    await makePlan([share(other, 50), share(goal, 50)]);
    expect(into(await suggest(), goal)).toBe(2 * M);
  });

  it('an undated goal follows its plan share until full, and gets nothing outside the plan', async () => {
    const inPlan = await saving({ targetAmount: 5 * M, targetDate: null }, 2 * M);
    const outside = await saving({ targetAmount: 5 * M, targetDate: null });
    await makePlan([share(other, 50), share(inPlan, 50)]);
    const small = await suggest(4 * M);
    expect([into(small, inPlan), into(small, outside)]).toEqual([2 * M, 0]);
    const big = await suggest(20 * M);
    expect([into(big, inPlan), into(big, other), big.unallocated]).toEqual([3 * M, 17 * M, 0]);
  });

  it('a goal whose date has passed follows the plan share, up to what is missing', async () => {
    const goal = await saving({ targetAmount: 5 * M, targetDate: '2027-01-04' });
    await makePlan([share(other, 50), share(goal, 50)]);
    expect(into(await suggest(4 * M), goal)).toBe(2 * M);
    expect(into(await suggest(20 * M), goal)).toBe(5 * M);
  });

  it('an emergency fund kept in a bank deposit is not refilled', async () => {
    const goal = await saving({ targetAmount: 50 * M, targetDate: null }, 50 * M);
    const dep = await postJson('/api/me/personal/deposits', sid, {
      walletId: goal, amount: 40 * M, rateBps: 500, startDate: '2027-01-05', endDate: '2027-07-05',
    });
    expect(dep.status).toBe(201);
    await makePlan([share(other, 50), share(goal, 50)]);
    const s = await suggest();
    expect([into(s, goal), into(s, other)]).toEqual([0, 20 * M]);
  });

  it('a finished goal gets nothing after its money is spent', async () => {
    const goal = await saving(DATED, 12 * M);
    const spend = await postJson('/api/me/personal/transactions', sid, {
      type: 'transfer', fromWalletId: goal, toWalletId: source, amountSent: 12 * M, date: '2027-01-05',
    });
    expect(spend.status).toBe(201);
    await makePlan([share(other, 50), share(goal, 50)]);
    const s = await suggest();
    expect([into(s, goal), into(s, other)]).toEqual([0, 20 * M]);
  });

  it('skips the goal of an archived wallet and of the wallet the payday comes from', async () => {
    const archived = await saving(DATED);
    expect((await postJson(`/api/me/personal/wallets/${archived}`, sid, { archived: true }, 'PATCH')).status).toBe(200);
    const paying = await saving(DATED);
    await makePlan([share(other, 100)]);
    const s = await suggest(20 * M, { sourceWalletId: paying });
    expect(s.lines.some((l) => l.key.startsWith('goal:'))).toBe(false);
    expect(into(s, other)).toBe(20 * M);
  });

  it('ignores a goal that cannot be converted to VND', async () => {
    const usd = await saving({ targetAmount: 1_000_00, targetDate: '2027-06-05' }, 0, { currency: 'USD' });
    await makePlan([share(other, 100)]);
    const s = await suggest();
    expect(into(s, usd)).toBe(0);
    expect(s.lines.every((l) => Number.isInteger(l.amount))).toBe(true);
    expect(s.total).toBe(20 * M);
  });

  it('counts a recurring transfer into the goal wallet', async () => {
    const goal = await saving(DATED);
    const rule = await postJson('/api/me/personal/recurring/rules', sid, {
      type: 'transfer',
      draft: { type: 'transfer', walletId: source, toWalletId: goal, amount: 1_500_000, tags: [], note: null },
      schedule: { unit: 'month', every: 1, monthDay: 20, startDate: '2027-01-20', end: { kind: 'never' } },
      askMe: false,
    });
    expect(rule.status, await rule.clone().text()).toBe(201);
    await makePlan([share(other, 100)]);
    expect(into(await suggest(), goal)).toBe(500_000);
  });

  it('accepts a payday with money left over', async () => {
    const goal = await saving({ targetAmount: 5 * M, targetDate: null }, 2 * M);
    const planId = await makePlan([share(goal, 100)]);
    const s = await suggest(10 * M);
    expect([s.total, s.unallocated]).toEqual([3 * M, 7 * M]);
    const res = await postJson('/api/me/personal/allocation/accept', sid, {
      planId, amount: 10 * M, sourceWalletId: source, lines: s.transfers,
    });
    expect(res.status).toBe(200);
    expect(await json<{ created: number }>(res)).toMatchObject({ created: 1 });
  });

  it('the plans list names every wallet a plan can give money to', async () => {
    const goal = await saving(null);
    const fixedInto = await wallet({ name: 'Cố định' });
    const category = await env.DB.prepare(
      "SELECT id FROM personal_categories WHERE id LIKE ? AND type = 'expense' LIMIT 1",
    ).bind(`u-alloc-goal-${userNo}:invest%`).first<{ id: string }>();
    await makePlan(
      [share(goal, 50), { targetType: 'category', targetId: category!.id, targetBps: 5000 }],
      { fixed: [{ walletId: fixedInto, amount: M }] },
    );
    const { plans } = await json<AllocPlansResponse>(await call('/api/me/personal/allocation/plans', as(sid)));
    expect(plans[0]!.walletIds).toEqual(expect.arrayContaining([goal, fixedInto]));
    expect(new Set(plans[0]!.walletIds).size).toBe(plans[0]!.walletIds!.length);
  });

  it('the old fund endpoints are gone', async () => {
    expect((await call('/api/me/personal/allocation/wallets', as(sid))).status).toBe(404);
    expect((await postJson(`/api/me/personal/allocation/wallets/${other}`, sid, { fund: null }, 'PUT')).status).toBe(404);
  });
});
