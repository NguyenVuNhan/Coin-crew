import { afterEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import {
  addMonthsClamped,
  vnDate,
  type TermDepositView,
  type WalletDetailResponse,
  type WalletDetailsResponse,
  type WalletSavingGoalInput,
} from '@cc/core';
import type { AllocPlanResponse } from '@cc/core-allocation';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });
const DATED = { targetAmount: 12_000_000, targetDate: '2099-06-20' };

afterEach(async () => {
  for (const table of ['personal_planned_items', 'personal_alloc_plan_services', 'personal_alloc_plan_lines', 'personal_alloc_plans', 'personal_term_deposits', 'personal_transactions', 'personal_wallets']) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
});

async function member(userId: string): Promise<string> {
  const sid = await memberSid(userId, userId);
  await switchOn(userId);
  return sid;
}

async function savingWallet(sid: string, savingGoal: WalletSavingGoalInput | null, startAmount = 0) {
  const res = await addWallet(sid, { name: 'Tiết kiệm', kind: 'saving', startAmount, startDate: '2026-01-01', savingGoal });
  expect(res.status).toBe(201);
  return (await json<WalletDetailResponse>(res)).wallet;
}

async function goalOf(sid: string, walletId: string) {
  const { wallets } = await json<WalletDetailsResponse>(await call('/api/me/personal/wallets', as(sid)));
  return wallets.find((w) => w.id === walletId)!.savingGoal;
}

const cashWallets = new Map<string, string>();

/** Moves money between the saving wallet and an everyday wallet, as people do with savings. */
async function entry(sid: string, userId: string, walletId: string, type: 'income' | 'expense', amount: number) {
  if (!cashWallets.has(userId)) {
    const res = await addWallet(sid, { name: 'Tiền mặt', startAmount: 100_000_000, startDate: '2026-01-01' });
    cashWallets.set(userId, (await json<WalletDetailResponse>(res)).wallet.id);
  }
  const cash = cashWallets.get(userId)!;
  const res = await postJson('/api/me/personal/transactions', sid, {
    type: 'transfer',
    fromWalletId: type === 'income' ? cash : walletId,
    toWalletId: type === 'income' ? walletId : cash,
    amountSent: amount,
    date: vnDate(new Date()),
  });
  expect(res.status, await res.clone().text()).toBe(201);
}

async function fillAndSpend(sid: string, userId: string, walletId: string, amount: number) {
  await entry(sid, userId, walletId, 'income', amount);
  await entry(sid, userId, walletId, 'expense', amount);
}

const patchGoal = (sid: string, walletId: string, body: unknown) =>
  postJson(`/api/me/personal/wallets/${walletId}`, sid, body, 'PATCH');

async function openDeposit(sid: string, walletId: string, amount: number): Promise<TermDepositView> {
  const startDate = vnDate(new Date());
  const res = await postJson('/api/me/personal/deposits', sid, {
    walletId, amount, rateBps: 500, startDate, endDate: addMonthsClamped(startDate, 6),
  });
  expect(res.status).toBe(201);
  return (await json<{ deposit: TermDepositView }>(res)).deposit;
}

describe('saving goals: optional date and finished goals', () => {
  it('creates a goal without a date', async () => {
    const sid = await member('u-goal-nodate');
    const goal = { targetAmount: 50_000_000, targetDate: null };
    const wallet = await savingWallet(sid, goal, 5_000_000);
    expect(wallet.savingGoal).toEqual({ ...goal, reached: false, saved: 5_000_000 });
    expect(await goalOf(sid, wallet.id)).toEqual(wallet.savingGoal);
  });

  it('rejects a zero amount and a missing date field', async () => {
    const sid = await member('u-goal-zero');
    for (const savingGoal of [{ targetAmount: 0, targetDate: null }, { targetAmount: 1000 }]) {
      const res = await addWallet(sid, { name: 'X', kind: 'saving', startAmount: 0, savingGoal });
      expect(res.status).toBe(422);
    }
  });

  it('counts active deposits as saved', async () => {
    const sid = await member('u-goal-deposit');
    const wallet = await savingWallet(sid, { targetAmount: 60_000_000, targetDate: null }, 50_000_000);
    await openDeposit(sid, wallet.id, 40_000_000);
    expect((await goalOf(sid, wallet.id))!.saved).toBe(50_000_000);
  });

  it('stays reached after the money is spent', async () => {
    const sid = await member('u-goal-spent');
    const wallet = await savingWallet(sid, DATED);
    await fillAndSpend(sid, 'u-goal-spent', wallet.id, 12_000_000);
    expect(await goalOf(sid, wallet.id)).toEqual({ ...DATED, reached: true, saved: 0 });
  });

  it('never marks a goal without a date', async () => {
    const sid = await member('u-goal-refill');
    const wallet = await savingWallet(sid, { targetAmount: 12_000_000, targetDate: null });
    await fillAndSpend(sid, 'u-goal-refill', wallet.id, 12_000_000);
    expect((await goalOf(sid, wallet.id))!.reached).toBe(false);
  });

  it('marks a goal that is already full when it is saved, on create and on edit', async () => {
    const sid = await member('u-goal-full');
    const created = await savingWallet(sid, DATED, 12_000_000);
    expect(created.savingGoal!.reached).toBe(true);
    const edited = await savingWallet(sid, null, 12_000_000);
    expect((await patchGoal(sid, edited.id, { savingGoal: DATED })).status).toBe(200);
    for (const { id } of [created, edited]) {
      await entry(sid, 'u-goal-full', id, 'expense', 12_000_000);
      expect(await goalOf(sid, id)).toEqual({ ...DATED, reached: true, saved: 0 });
    }
  });

  it('closing a deposit does not count its money twice', async () => {
    const sid = await member('u-goal-close');
    const wallet = await savingWallet(sid, { targetAmount: 60_000_000, targetDate: '2099-06-20' }, 40_000_000);
    const deposit = await openDeposit(sid, wallet.id, 40_000_000);
    const res = await postJson(`/api/me/personal/deposits/${deposit.id}/close`, sid, {});
    expect(res.status).toBe(200);
    const goal = (await goalOf(sid, wallet.id))!;
    expect(goal.reached).toBe(false);
    expect(goal.saved).toBeLessThan(60_000_000);
  });

  it('keeps the mark when the wallet is saved with the same goal, and clears it for a new amount or date', async () => {
    const sid = await member('u-goal-edit');
    for (const next of [{ ...DATED, targetAmount: 15_000_000 }, { ...DATED, targetDate: '2099-12-31' }]) {
      const wallet = await savingWallet(sid, DATED);
      await fillAndSpend(sid, 'u-goal-edit', wallet.id, 12_000_000);
      expect((await patchGoal(sid, wallet.id, { name: 'Tên mới', savingGoal: DATED })).status).toBe(200);
      expect((await goalOf(sid, wallet.id))!.reached).toBe(true);
      expect((await patchGoal(sid, wallet.id, { savingGoal: next })).status).toBe(200);
      expect((await goalOf(sid, wallet.id))!.reached).toBe(false);
    }
  });

  it('restart clears the mark with the same amount and date', async () => {
    const sid = await member('u-goal-restart');
    const wallet = await savingWallet(sid, DATED);
    await fillAndSpend(sid, 'u-goal-restart', wallet.id, 12_000_000);
    expect((await patchGoal(sid, wallet.id, { savingGoal: { ...DATED, restart: true } })).status).toBe(200);
    expect(await goalOf(sid, wallet.id)).toEqual({ ...DATED, reached: false, saved: 0 });
  });

  it('confirming a payday transfer can finish a goal', async () => {
    const userId = 'u-goal-payday';
    const sid = await member(userId);
    const source = (await json<WalletDetailResponse>(await addWallet(sid, { name: 'Lương', startAmount: 20_000_000 }))).wallet;
    const wallet = await savingWallet(sid, DATED);
    const planRes = await postJson('/api/me/personal/allocation/plans', sid, {
      name: 'Kế hoạch',
      kinds: [{ targetType: 'wallet', targetId: wallet.id, targetBps: 10000, services: [{ walletId: wallet.id, bps: 10000 }] }],
    });
    expect(planRes.status).toBe(201);
    const { plan } = await json<AllocPlanResponse>(planRes);
    const accept = await postJson('/api/me/personal/allocation/accept', sid, {
      planId: plan.id, amount: 12_000_000, sourceWalletId: source.id,
      lines: [{ walletId: wallet.id, amount: 12_000_000, parts: [] }],
    });
    expect(accept.status).toBe(200);
    const { items } = await json<{ items: { id: string }[] }>(accept);
    expect((await postJson(`/api/me/personal/planned/${items[0]!.id}/confirm`, sid, {})).status).toBe(200);
    await entry(sid, userId, wallet.id, 'expense', 12_000_000);
    expect(await goalOf(sid, wallet.id)).toEqual({ ...DATED, reached: true, saved: 0 });
  });
});
