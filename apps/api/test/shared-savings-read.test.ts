import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getDb } from '@cc/api-db/client';
import type { LoanOverview, ManualLoanResponse, TermDepositsResponse, TermDepositView } from '@cc/core';
import { divideSavings, type LoanSavingsPlan } from '@cc/core-loans';
import { loadSavingsGroup } from '../src/personal/loanSavings';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const owner = 'shared-owner';
const M = 1_000_000;
const today = '2026-12-28';
const maturity = '2027-06-28';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(today + 'T08:00:00Z'));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function setup(user = owner, carDate = '2027-09-01') {
  const sid = await memberSid(user);
  await switchOn(user);
  await seedLegacyStarters(user);
  const request = (path: string) => call(base + path, { headers: { Cookie: `sid=${sid}` } });
  async function read<T>(path: string) {
    const response = await request(path);
    expect(response.status).toBe(200);
    return json<T>(response);
  }
  async function create<T>(path: string, data: object, status = 201) {
    const response = await postJson(base + path, sid, { ...data, requestId: crypto.randomUUID() });
    const result = await json<T>(response);
    expect(response.status, JSON.stringify(result)).toBe(status);
    return result;
  }
  async function loan(name: string, date: string, amount: number, principal = 300) {
    const result = await create<ManualLoanResponse>('/loans/manual', {
      name, openingDate: '2026-01-01', openingPrincipal: principal * M, monthlyTarget: 10 * M,
      rows: [{ type: 'annual', date, principal: amount * M, interest: 0 }],
    });
    return result.loan.id;
  }
  const house = await loan('House', '2027-07-15', 60, 500);
  const car = await loan('Car', carDate, 85);
  async function wallet(name: string) {
    const response = await addWallet(sid, { name, kind: 'saving', startAmount: 300 * M, startDate: '2026-01-01' });
    expect(response.status).toBe(201);
    return (await json<{ wallet: { id: string } }>(response)).wallet.id;
  }
  const walletId = await wallet('Savings');
  async function saving(amount: number, endDate = maturity, ids = [house, car], typed?: number[]) {
    const { deposit } = await create<{ deposit: TermDepositView }>('/deposits', {
      walletId, amount: amount * M, rateBps: 600, startDate: today, endDate,
    });
    await env.DB.prepare('UPDATE personal_term_deposits SET loan_id = ? WHERE user_id = ? AND id = ?')
      .bind(ids[0], user, deposit.id).run();
    if (ids.length > 1) {
      await env.DB.batch(ids.map((id, index) => env.DB.prepare(
        `INSERT INTO personal_deposit_loans (user_id, deposit_id, loan_id, sort_order, typed_amount, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(user, deposit.id, id, index, typed ? typed[index]! * M : null, new Date().toISOString())));
    }
    return deposit.id;
  }
  const close = async (id: string, interest = 0) =>
    (await create<{ deposit: TermDepositView }>(`/deposits/${id}/close`, { interest }, 200)).deposit;
  const readiness = (id: string) => read<LoanOverview>(`/loans/${id}/readiness`);
  const plan = () => read<LoanSavingsPlan>('/loan-savings');
  const list = async () => (await read<TermDepositsResponse>('/deposits?status=all')).deposits;
  return { house, car, loan, saving, close, readiness, plan, list, request, wallet, walletId, sid };
}

it.each([
  ['D1', '2027-09-01', 45],
  ['D3', '2027-06-01', 85],
] as const)('%s divides by bill date and counts only on-time money as coverage', async (_, date, shortfall) => {
  const { house, car, saving, readiness, plan } = await setup(owner, date);
  const id = await saving(100, maturity, [car, house]);
  const h = await readiness(house);
  const c = await readiness(car);
  expect(h).toMatchObject({
    totalReserved: 60 * M, freshContributions: 60 * M, annualGaps: [{ shortfall: 0 }],
    holdingsByWallet: [{ walletName: 'Savings', holdings: [{
      depositId: id, amount: 60 * M, savingAmount: 100 * M, needsDivision: false,
      sharedWith: [{ id: car, name: 'Car' }],
    }] }],
  });
  expect(c).toMatchObject({ totalReserved: 40 * M, annualGaps: [{ date, shortfall: shortfall * M }] });
  expect(divideSavings(await plan()).get(id)?.shares).toEqual([
    { loanId: car, amount: 40 * M, billDate: date },
    { loanId: house, amount: 60 * M, billDate: '2027-07-15' },
  ]);
});

it('D4 counts each saving once and shows a zero share without using it for coverage', async () => {
  const { house, car, saving, readiness } = await setup();
  const first = await saving(50, '2027-06-01');
  const second = await saving(30, '2027-08-20');
  const single = await saving(40, '2027-05-01', [house]);
  const h = await readiness(house);
  const c = await readiness(car);
  expect(h.totalReserved + c.totalReserved).toBe(120 * M);
  expect(h.annualGaps[0]?.shortfall).toBe(0);
  expect(c.annualGaps[0]?.shortfall).toBe(25 * M);
  expect(h.holdingsByWallet[0]?.holdings).toMatchObject([
    { depositId: single, amount: 40 * M }, { depositId: first, amount: 20 * M },
    { depositId: second, amount: 0, savingAmount: 30 * M },
  ]);
  expect(c.holdingsByWallet[0]?.holdings).toMatchObject([
    { depositId: first, amount: 30 * M }, { depositId: second, amount: 30 * M },
  ]);
});

it('O3 reads a new loan_id-only row at full value', async () => {
  const { house, car, saving, readiness, list } = await setup();
  const id = await saving(100, maturity, [house]);
  expect(await list()).toMatchObject([{ id, loanId: house, loanLinks: [
    { loanId: house, typedAmount: null, finalAmount: null },
  ] }]);
  const h = await readiness(house);
  expect(h.totalReserved).toBe(100 * M);
  expect(h.holdingsByWallet[0]?.holdings[0]).not.toHaveProperty('savingAmount');
  expect((await readiness(car)).totalReserved).toBe(0);
});

it('keeps typed shares consistent in the list, plan and readiness even after loan_id is cleared', async () => {
  const { house, car, saving, readiness, plan, list } = await setup();
  const id = await saving(100, maturity, [house, car], [30, 70]);
  await env.DB.prepare('UPDATE personal_term_deposits SET loan_id = NULL WHERE user_id = ? AND id = ?')
    .bind(owner, id).run();
  const [deposit] = await list();
  expect(deposit).toMatchObject({ id, loanId: house, loanLinks: [
    { loanId: house, typedAmount: 30 * M, finalAmount: null },
    { loanId: car, typedAmount: 70 * M, finalAmount: null },
  ] });
  const shares = divideSavings(await plan()).get(id)!.shares;
  for (const { loanId, typedAmount } of deposit!.loanLinks!) {
    expect(shares.find((share) => share.loanId === loanId)?.amount).toBe(typedAmount);
    expect((await readiness(loanId)).holdingsByWallet[0]?.holdings[0]?.amount).toBe(typedAmount);
  }
});

it('ignores an archived first loan still in both places on an active saving', async () => {
  const { house, car, saving, readiness, list, plan } = await setup();
  const id = await saving(100);
  await env.DB.prepare('UPDATE personal_contract_loans SET archived_at = ? WHERE user_id = ? AND id = ?')
    .bind(new Date().toISOString(), owner, house).run();
  expect(await list()).toMatchObject([{ id, loanId: car, loanLinks: [{ loanId: car }] }]);
  expect(await plan()).toMatchObject({ loans: [{ id: car }], savings: [{ id, links: [{ loanId: car }] }] });
  expect((await readiness(car)).totalReserved).toBe(100 * M);
});

it('returns the full savingAmount including credited interest alongside each fixed share', async () => {
  const { house, car, saving, close, readiness, list } = await setup();
  const id = await saving(100);
  vi.setSystemTime(new Date('2027-06-27T08:00:00Z'));
  await close(id, 2_600_000);
  await env.DB.prepare(`UPDATE personal_deposit_loans SET final_amount = CASE loan_id WHEN ? THEN ? ELSE ? END
    WHERE user_id = ? AND deposit_id = ?`).bind(house, 60 * M, 40 * M, owner, id).run();
  expect(await list()).toMatchObject([{ loanLinks: [{ finalAmount: 60 * M }, { finalAmount: 40 * M }] }]);
  expect((await readiness(house)).returnedSavings).toMatchObject([{
    depositId: id, savingAmount: 102_600_000, amount: 61_560_000, sharedWith: [{ id: car, name: 'Car' }],
  }]);
  expect((await readiness(car)).returnedSavings).toMatchObject([{ savingAmount: 102_600_000, amount: 41_040_000 }]);
});

it('keeps the opening as new money when inbox replacement removed the principal entry', async () => {
  const { house, saving, close, readiness, plan, wallet, walletId, sid } = await setup();
  const id = await saving(100, maturity, [house]);
  const { principalTxId } = await close(id);
  const draft = {
    type: 'transfer', amount: 100 * M, walletId: await wallet('Source'), toWalletId: walletId,
    occurredAt: new Date().toISOString(),
  };
  await env.DB.prepare(`INSERT INTO personal_planned_items (user_id, id, kind, ref_key, due_on, draft, created_on)
    VALUES (?, 'replacement', 'capture', 'replacement', ?, ?, ?)`)
    .bind(owner, today, JSON.stringify(draft), today).run();
  const response = await postJson(base + '/inbox/replacement/resolve', sid, {
    matchId: principalTxId, same: true, replace: true,
  });
  expect(response.status).toBe(200);
  expect(await env.DB.prepare('SELECT id FROM personal_transactions WHERE user_id = ? AND id = ?')
    .bind(owner, principalTxId).first()).toBeNull();
  expect(await readiness(house)).toMatchObject({
    freshContributions: 100 * M, totalReserved: 0, returnedSavings: [], holdingsByWallet: [],
  });
  expect(await plan()).toMatchObject({ savings: [], returned: [] });
});

it('isolates plans, deposit links and readiness by owner', async () => {
  const local = await setup();
  const other = await setup('other-owner');
  const id = await local.saving(100);
  await other.saving(80);
  const plan = await local.plan();
  expect(plan.loans.map((loan) => loan.id).sort()).toEqual([local.house, local.car].sort());
  expect(plan.savings).toMatchObject([{ id }]);
  expect(await local.list()).toMatchObject([{ id, loanLinks: [{ loanId: local.house }, { loanId: local.car }] }]);
  expect((await local.request(`/loans/${other.house}/readiness`)).status).toBe(404);
  expect((await local.readiness(local.house)).totalReserved).toBe(60 * M);
});

it.each(['plan', 'readiness'])('retries %s after a concurrent change to the shares', async (route) => {
  const { house, saving, readiness, plan } = await setup();
  const id = await saving(100);
  const batch = env.DB.batch.bind(env.DB);
  vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
    const rows = await batch(statements);
    await batch([
      env.DB.prepare(`UPDATE personal_deposit_loans SET typed_amount = CASE loan_id WHEN ? THEN ? ELSE ? END
        WHERE user_id = ? AND deposit_id = ?`).bind(house, 30 * M, 70 * M, owner, id),
      env.DB.prepare('UPDATE personal_sync_state SET version = version + 1 WHERE user_id = ?').bind(owner),
    ]);
    return rows;
  });
  const amount = route === 'plan'
    ? divideSavings(await plan()).get(id)?.shares[0]?.amount
    : (await readiness(house)).totalReserved;
  expect(amount).toBe(30 * M);
});

it('uses the same statement count for two and five connected loans', async () => {
  const { house, car, saving, loan } = await setup();
  await saving(100);
  async function count(size: number) {
    const spy = vi.spyOn(env.DB, 'prepare');
    const group = await loadSavingsGroup(getDb(env), owner, today, house);
    expect(group.histories.size).toBe(size);
    const statements = spy.mock.calls.length;
    spy.mockRestore();
    return statements;
  }
  const two = await count(2);
  let previous = car;
  for (const name of ['A', 'B', 'C']) {
    const next = await loan(name, '2027-10-01', 10);
    await saving(10, maturity, [previous, next]);
    previous = next;
  }
  expect(await count(5)).toBe(two);
  expect(two).toBe(12);
});
