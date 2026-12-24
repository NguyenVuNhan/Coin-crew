import { expect, it } from 'vitest';
import type { EntriesResponse, ManualLoanResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const date = '2026-12-20';
const M = 1_000_000;

async function setup(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  await seedLegacyStarters(owner);
  const wallet = async (name: string, kind: string) => (
    await json<{ wallet: { id: string } }>(await addWallet(sid, { name, kind, startAmount: 60 * M, startDate: date }))
  ).wallet.id;
  const cash = await wallet('Cash', 'everyday');
  const savings = await wallet('House fund', 'saving');
  const write = (path: string, body: unknown, method: 'POST' | 'PATCH' | 'DELETE' = 'POST') =>
    postJson(`${base}/${path}`, sid, body, method);
  const balances = async () => {
    const { wallets } = await json<{ wallets: Array<{ id: string; balance: number }> }>(
      await call(`${base}/wallets`, { headers: { Cookie: `sid=${sid}` } }),
    );
    return Object.fromEntries(wallets.map(({ id, balance }) => [id, balance / M]));
  };
  const response = await write('loans/manual', {
    requestId: 'loan', name: 'House loan', openingDate: '2026-12-01', openingPrincipal: 100 * M, monthlyTarget: 0,
    rows: [{ type: 'annual', date: '2027-01-20', principal: 20 * M, interest: 5 * M }],
  });
  expect(response.status).toBe(201);
  const { loan, schedule } = await json<ManualLoanResponse>(response);
  const loanAllocation = {
    loanId: loan.id, dueId: schedule.rows[0]!.id, principal: 20 * M, interest: 5 * M, fee: 0, revision: 0,
  };
  const expense = { type: 'expense', categoryId: `${owner}:food`, amount: 25 * M, date };
  return { cash, savings, write, balances, loanAllocation, expense };
}

it('a saving wallet pays a loan, and the payment can be deleted and restored', async () => {
  const { cash, savings, write, balances, loanAllocation, expense } = await setup('saving-loan-pay');
  const command = { ...expense, walletId: savings, requestId: 'pay', loanAllocation };
  const created = await write('transactions', command);
  expect(created.status).toBe(201);
  expect((await write('transactions', command)).status).toBe(201);
  expect(await balances()).toEqual({ [cash]: 60, [savings]: 35 });

  const { entries: [entry] } = await json<EntriesResponse>(created);
  const deleted = await write(`transactions/${entry!.id}`, { requestId: 'delete' }, 'DELETE');
  expect(deleted.status).toBe(200);
  expect(await balances()).toEqual({ [cash]: 60, [savings]: 60 });
  const restored = await write('transactions/restore', {
    ...await json<EntriesResponse>(deleted), requestId: 'restore',
  });
  expect(restored.status).toBe(200);
  expect(await balances()).toEqual({ [cash]: 60, [savings]: 35 });
});

it('a loan payment can move to the saving wallet, an ordinary expense still cannot', async () => {
  const { cash, savings, write, balances, loanAllocation, expense } = await setup('saving-loan-move');
  expect((await write('transactions', { ...expense, walletId: savings })).status).toBe(422);
  expect((await write('transactions', {
    ...expense, walletId: savings, requestId: 'null-loan', loanAllocation: null,
  })).status).toBe(422);

  const created = await write('transactions', { ...expense, walletId: cash, requestId: 'pay', loanAllocation });
  expect(created.status).toBe(201);
  const { entries: [entry] } = await json<EntriesResponse>(created);
  const path = `transactions/${entry!.id}`;
  expect((await write(path, { ...expense, walletId: savings, requestId: 'move-unlinked', loanAllocation: null, previousLoanRevision: 1 }, 'PATCH')).status).toBe(422);
  expect((await write(path, {
    ...expense, walletId: savings, requestId: 'move', loanAllocation: { ...loanAllocation, revision: 1 },
  }, 'PATCH')).status).toBe(200);
  expect(await balances()).toEqual({ [cash]: 60, [savings]: 35 });
});
