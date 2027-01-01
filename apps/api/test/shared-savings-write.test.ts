import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LoanOverview, ManualLoanResponse, TermDepositsResponse, TermDepositView } from '@cc/core';
import { divideSavings, type LoanSavingsPlan } from '@cc/core-loans';
import { sha256Hex } from '@cc/api-util/ids';
import { runTermDeposits, TERM_DEPOSIT_STATEMENT_BUDGET } from '../src/personal/termDepositJob';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const owner = 'write-owner';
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

type Body = { deposit: TermDepositView };
type Typed = { loanId: string; amount?: number | null };

const ticked = (...ids: string[]): Typed[] => ids.map((loanId) => ({ loanId }));
const typed = (...pairs: [string, number][]): Typed[] => pairs.map(([loanId, amount]) => ({ loanId, amount: amount * M }));

async function setup(startAmount = 300, user = owner) {
  const sid = await memberSid(user);
  await switchOn(user);
  await seedLegacyStarters(user);
  async function read<T>(path: string) {
    const response = await call(base + path, { headers: { Cookie: `sid=${sid}` } });
    expect(response.status).toBe(200);
    return json<T>(response);
  }
  const send = (path: string, data: object, method: 'POST' | 'PATCH' = 'POST') =>
    postJson(base + path, sid, { requestId: crypto.randomUUID(), ...data }, method);
  async function ok<T>(path: string, data: object, status = 201, method: 'POST' | 'PATCH' = 'POST') {
    const response = await send(path, data, method);
    const result = await json<T>(response);
    expect(response.status, JSON.stringify(result)).toBe(status);
    return result;
  }
  async function loan(name: string, date: string | null, amount = 0, principal = 300) {
    return ok<ManualLoanResponse>('/loans/manual', {
      name, openingDate: '2026-01-01', openingPrincipal: principal * M, monthlyTarget: 10 * M,
      ...(date ? { rows: [{ type: 'annual', date, principal: amount * M, interest: 0 }] } : {}),
    });
  }
  const houseLoan = await loan('House', '2027-07-15', 60, 500);
  const house = houseLoan.loan.id;
  const car = (await loan('Car', '2027-09-01', 85)).loan.id;
  const walletResponse = await addWallet(sid, {
    name: 'Savings', kind: 'saving', startAmount: startAmount * M, startDate: '2026-01-01',
  });
  expect(walletResponse.status).toBe(201);
  const walletId = (await json<{ wallet: { id: string } }>(walletResponse)).wallet.id;
  const input = (amount: number, extra: object = {}) =>
    ({ walletId, amount: amount * M, rateBps: 600, startDate: today, endDate: maturity, ...extra });
  const create = async (amount: number, extra: object = {}) =>
    (await ok<Body>('/deposits', input(amount, extra))).deposit;
  const patch = async (id: string, extra: object) =>
    (await ok<Body>(`/deposits/${id}`, extra, 200, 'PATCH')).deposit;
  const close = async (id: string, interest = 0) =>
    (await ok<Body>(`/deposits/${id}/close`, { interest }, 200)).deposit;
  const view = async (id: string) =>
    (await read<TermDepositsResponse>('/deposits?status=all')).deposits.find((d) => d.id === id)!;
  const readiness = (id: string) => read<LoanOverview>(`/loans/${id}/readiness`);
  const shares = async (id: string) => divideSavings(await read<LoanSavingsPlan>('/loan-savings')).get(id)!;
  async function payOff(loanId: string, principal: number) {
    await ok(`/loans/${loanId}/payments`, {
      revision: 0, source: 'other', date: today, extraPrincipal: principal * M,
    });
  }
  const settle = (loanId: string, revision = 0) =>
    ok(`/loans/${loanId}/settle`, { revision, confirmSettlement: true, cancelFutureDues: true }, 200);
  return {
    sid, user, house, car, houseBill: houseLoan.schedule.rows![0]!.id, walletId, loan, input, create, patch, close,
    view, readiness, shares, payOff, settle, send, ok,
  };
}

async function rows(depositId: string) {
  const { results } = await env.DB.prepare(
    'SELECT loan_id, typed_amount, final_amount FROM personal_deposit_loans WHERE deposit_id = ? ORDER BY sort_order',
  ).bind(depositId).all<{ loan_id: string; typed_amount: number | null; final_amount: number | null }>();
  return results.map((r) => [r.loan_id, r.typed_amount, r.final_amount]);
}

async function stored(depositId: string) {
  return env.DB.prepare('SELECT loan_id, status FROM personal_term_deposits WHERE id = ?')
    .bind(depositId).first<{ loan_id: string | null; status: string }>();
}

const finals = (d: TermDepositView) => d.loanLinks!.map((l) => [l.loanId, l.finalAmount]);
const ids = (d: TermDepositView) => d.loanLinks!.map((l) => l.loanId);

it.each([2, 3, 10])('creates, edits and unlinks a saving with %i loans', async (count) => {
  const { house, car, loan, create, patch, view } = await setup();
  const all = [house, car];
  while (all.length < count) all.push((await loan(`L${all.length}`, null)).loan.id);
  const created = await create(100, { loans: ticked(...all), loanId: all[0] });
  expect(created.loanId).toBe(house);
  expect(ids(created)).toEqual(all);
  expect((await rows(created.id)).map((r) => r[0])).toEqual(all);
  expect(await view(created.id)).toMatchObject({ loanId: house, loanLinks: created.loanLinks });

  const reversed = [...all].reverse();
  const edited = await patch(created.id, { loans: ticked(...reversed) });
  expect(edited.loanId).toBe(reversed[0]);
  expect(ids(edited)).toEqual(reversed);
  expect((await rows(created.id)).map((r) => r[0])).toEqual(reversed);

  const one = await patch(created.id, { loans: ticked(car) });
  expect([one.loanId, ids(one)]).toEqual([car, [car]]);
  expect(await rows(created.id)).toEqual([]);

  const none = await patch(created.id, { loans: [], loanId: null });
  expect([none.loanId, ids(none)]).toEqual([null, []]);
  expect(await stored(created.id)).toMatchObject({ loan_id: null });
});

it('refuses bad loans and leaves nothing behind', async () => {
  const { house, car, loan, input, send, create } = await setup();
  const stranger = await setup(300, 'write-stranger');
  const many = [house, car];
  while (many.length < 11) many.push((await loan(`L${many.length}`, null)).loan.id);
  const archived = (await loan('Old', null)).loan.id;
  await env.DB.prepare('UPDATE personal_contract_loans SET archived_at = ? WHERE id = ?').bind(today, archived).run();
  const existing = await create(10);

  const bad: [object, number, string?][] = [
    [{ loans: ticked(...many) }, 422],
    [{ loans: ticked(house, house) }, 422],
    [{ loans: [{ loanId: house, amount: 100 * M }, { loanId: car }] }, 422],
    [{ loans: typed([house, 30], [car, 60]) }, 422, 'depositSharesDontAddUp'],
    [{ loans: [{ loanId: house, amount: 0.5 }, { loanId: car, amount: 100 * M - 0.5 }] }, 422],
    [{ loans: [{ loanId: house, amount: 2 ** 53 }, { loanId: car, amount: 1 }] }, 422],
    [{ loans: ticked(house, car), loanId: car }, 422],
    [{ loans: ticked(house), loanId: null }, 422],
    [{ loans: ticked(house, stranger.house) }, 404],
    [{ loans: ticked(house, archived) }, 422],
  ];
  for (const [extra, status, reason] of bad) {
    for (const [path, data, method] of [
      ['/deposits', input(100, extra), 'POST'],
      [`/deposits/${existing.id}`, { amount: 100 * M, ...extra }, 'PATCH'],
    ] as const) {
      const response = await send(path, data, method);
      const body = await json<{ error: { reason?: string } }>(response);
      expect(response.status, `${method} ${JSON.stringify(extra)}`).toBe(status);
      if (reason) expect(body.error.reason).toBe(reason);
    }
  }
  const count = await env.DB.prepare(
    `SELECT (SELECT count(*) FROM personal_term_deposits WHERE user_id = ?1) AS savings,
      (SELECT count(*) FROM personal_deposit_loans WHERE user_id = ?1) AS links`,
  ).bind(owner).first();
  expect(count).toEqual({ savings: 1, links: 0 });
  const single = await create(10, { loans: [{ loanId: house, amount: 7 }] });
  expect(single.loanLinks).toEqual([{ loanId: house, typedAmount: null, finalAmount: null }]);
});

it('O2 lets an old app change only what loanId says', async () => {
  const { house, car, loan, create, patch } = await setup();
  const n = (await loan('N', null)).loan.id;
  const x = (await loan('X', null)).loan.id;
  const cases: [object, string[]][] = [
    [{ loanId: house }, [house, car, n]],
    [{ loanId: null }, [car, n]],
    [{ loanId: n }, [n, car]],
    [{ loanId: x }, [x, car, n]],
    [{ note: 'only a note' }, [house, car, n]],
  ];
  for (const [extra, expected] of cases) {
    const saving = await create(20, { loans: ticked(house, car, n) });
    const result = await patch(saving.id, extra);
    expect([result.loanId, ids(result)]).toEqual([expected[0], expected]);
    expect((await rows(saving.id)).map((r) => r[0])).toEqual(expected);
  }
});

it('keeps typed amounts when an old app swaps the first loan or changes the amount', async () => {
  const { house, car, loan, create, patch, shares } = await setup();
  const x = (await loan('X', null)).loan.id;
  const saving = await create(100, { loans: typed([house, 30], [car, 70]) });
  await patch(saving.id, { loanId: x });
  expect(await rows(saving.id)).toEqual([[x, 30 * M, null], [car, 70 * M, null]]);
  await patch(saving.id, { amount: 80 * M });
  expect(await shares(saving.id)).toMatchObject({
    incomplete: true, shares: [{ amount: 30 * M }, { amount: 50 * M }],
  });
});

it('saves once for one requestId', async () => {
  const { house, car, input, ok } = await setup();
  const data = input(100, { loans: ticked(house, car), requestId: 'twice' });
  const first = await ok<Body>('/deposits', data);
  const second = await ok<Body>('/deposits', data);
  expect(second).toEqual(first);
  expect(await env.DB.prepare('SELECT count(*) AS n FROM personal_term_deposits').first()).toEqual({ n: 1 });
  expect(await rows(first.deposit.id)).toHaveLength(2);
});

it('keeps the fingerprint of a request without loans', async () => {
  const { house, walletId, input, ok } = await setup();
  await ok('/deposits', input(10, { loanId: house, requestId: 'old-app' }));
  const receipt = await env.DB.prepare(
    "SELECT fingerprint FROM personal_write_receipts WHERE request_id = 'old-app'",
  ).first<{ fingerprint: string }>();
  expect(receipt!.fingerprint).toBe(await sha256Hex(JSON.stringify(['open-deposit', {
    walletId, amount: 10 * M, rateBps: 600, startDate: today, endDate: maturity,
    note: null, loanId: house, requestId: 'old-app',
  }])));
});

async function closedEarly() {
  const s = await setup(100);
  const saving = await s.create(100, { loans: ticked(s.house, s.car) });
  vi.setSystemTime(new Date('2027-06-27T08:00:00Z'));
  const closed = await s.close(saving.id, 2_600_000);
  return { ...s, saving, closed };
}

const returned = async (s: { readiness: (id: string) => Promise<LoanOverview> }, id: string) =>
  ((await s.readiness(id)).returnedSavings ?? []).reduce((sum, r) => sum + r.amount, 0);

it('R1 stores the shares in the write that closes a saving early', async () => {
  const s = await closedEarly();
  expect([s.closed.loanId, finals(s.closed)]).toEqual([s.house, [[s.house, 60 * M], [s.car, 40 * M]]]);
  expect(await s.view(s.saving.id)).toMatchObject({ loanId: s.house, loanLinks: s.closed.loanLinks });
  expect(await returned(s, s.house)).toBe(61_560_000);
  expect(await returned(s, s.car)).toBe(41_040_000);
});

async function spend(s: Awaited<ReturnType<typeof closedEarly>>, amount: number, loanAllocation?: object) {
  vi.setSystemTime(new Date('2027-07-15T08:00:00Z'));
  await s.ok('/transactions', {
    type: 'expense', walletId: s.walletId, categoryId: `${s.user}:food`, amount, date: '2027-07-15',
    ...(loanAllocation ? { loanAllocation } : {}),
  });
}

it('R2 paying the house bill leaves the car part alone', async () => {
  const s = await closedEarly();
  await spend(s, 60 * M, {
    loanId: s.house, revision: 0, obligationId: s.houseBill, principal: 60 * M, interest: 0, fee: 0,
  });
  expect(await returned(s, s.house)).toBe(1_560_000);
  expect(await returned(s, s.car)).toBe(41_040_000);
});

it('R3 other spending takes the loan with the later bill first', async () => {
  const s = await closedEarly();
  vi.setSystemTime(new Date('2027-07-15T08:00:00Z'));
  const other = await addWallet(s.sid, {
    name: 'Cash', kind: 'everyday', startAmount: 0, startDate: '2026-01-01',
  });
  const { wallet } = await json<{ wallet: { id: string } }>(other);
  await s.ok('/transactions', {
    type: 'transfer', fromWalletId: s.walletId, toWalletId: wallet.id, amountSent: 50 * M, amountReceived: 50 * M, date: '2027-07-15',
  });
  expect(await returned(s, s.house)).toBe(52_600_000);
  expect(await returned(s, s.car)).toBe(0);
});

it('R5 settling the car after the money came back leaves the house part', async () => {
  const s = await closedEarly();
  vi.setSystemTime(new Date(today + 'T08:00:00Z'));
  await s.payOff(s.car, 300);
  vi.setSystemTime(new Date('2027-06-28T08:00:00Z'));
  await s.settle(s.car, 1);
  expect(await returned(s, s.house)).toBe(61_560_000);
  expect((await rows(s.saving.id)).map((r) => [r[0], r[2]])).toEqual([[s.house, 60 * M], [s.car, 40 * M]]);
});

it('stores the shares of a saving entered or edited to have ended', async () => {
  const { house, car, create, patch, view } = await setup();
  const past = { startDate: '2026-06-01', endDate: '2026-12-01', rateBps: 0 };
  const posted = await create(100, { ...past, loans: ticked(house, car) });
  expect(posted.status).toBe('matured');
  expect([posted.loanId, finals(posted)]).toEqual([house, [[house, 60 * M], [car, 40 * M]]]);
  expect(await view(posted.id)).toMatchObject({ loanLinks: posted.loanLinks });

  // 60 and 40 are back already: the car still lacks 45, and the last 5 go to the loan ticked first.
  const open = await create(50, { loans: ticked(house, car) });
  const ended = await patch(open.id, past);
  expect(ended.status).toBe('matured');
  expect([ended.loanId, finals(ended)]).toEqual([house, [[house, 5 * M], [car, 45 * M]]]);
  expect((await rows(open.id)).map((r) => r[2])).toEqual([5 * M, 45 * M]);
  expect(await view(open.id)).toMatchObject({ loanLinks: ended.loanLinks });
});

it('divides the new loans when one edit both relinks and ends a saving', async () => {
  const { house, car, create, patch } = await setup();
  const saving = await create(100);
  const ended = await patch(saving.id, {
    startDate: '2026-06-01', endDate: '2026-12-01', loans: ticked(house, car),
  });
  expect(finals(ended)).toEqual([[house, 60 * M], [car, 40 * M]]);
  expect((await rows(saving.id)).map((r) => r[2])).toEqual([60 * M, 40 * M]);
});

it('gives a row to a first loan that an old Worker put in loan_id', async () => {
  const { house, car, loan, create, close } = await setup();
  const x = (await loan('X', null)).loan.id;
  const saving = await create(100, { loans: ticked(house, car) });
  await env.DB.prepare('UPDATE personal_term_deposits SET loan_id = ? WHERE id = ?').bind(x, saving.id).run();
  const closed = await close(saving.id);
  expect(ids(closed)).toEqual([x, house, car]);
  expect(closed.loanLinks!.reduce((sum, l) => sum + l.finalAmount!, 0)).toBe(100 * M);
});

it('a close that loses the race stores nothing', async () => {
  const { house, car, create, send } = await setup();
  const saving = await create(100, { loans: ticked(house, car) });
  const batch = env.DB.batch.bind(env.DB);
  vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
    const result = await batch(statements);
    await env.DB.prepare('UPDATE personal_sync_state SET version = version + 1 WHERE user_id = ?').bind(owner).run();
    return result;
  });
  expect((await send(`/deposits/${saving.id}/close`, {})).status).toBe(409);
  expect((await stored(saving.id))!.status).toBe('active');
  expect((await rows(saving.id)).map((r) => r[2])).toEqual([null, null]);
});

async function runJob(iso: string) {
  const spy = vi.spyOn(env.DB, 'prepare');
  const { matured } = await runTermDeposits(env, new Date(iso));
  const statements = spy.mock.calls.length;
  spy.mockRestore();
  expect(statements).toBeLessThanOrEqual(TERM_DEPOSIT_STATEMENT_BUDGET);
  return { matured, statements };
}
// 08:00 in Vietnam: the savings are due, reminders are not yet sent.
const due = '2027-06-28T01:00:00Z';

it('the job stores the final shares once', async () => {
  const { house, car, create, view } = await setup();
  const saving = await create(100, { loans: ticked(house, car) });
  const first = await runJob(due);
  console.log('job statements, one shared saving:', first.statements);
  expect(first.matured).toBe(1);
  expect(finals(await view(saving.id))).toEqual([[house, 60 * M], [car, 40 * M]]);
  const before = await rows(saving.id);
  expect((await runJob(due)).matured).toBe(0);
  expect(await rows(saving.id)).toEqual(before);
});

it('the job uses fewer statements for a single saving', async () => {
  const { house, create } = await setup();
  const saving = await create(100, { loans: ticked(house) });
  const run = await runJob(due);
  console.log('job statements, one single saving:', run.statements);
  expect(run.matured).toBe(1);
  expect(await rows(saving.id)).toEqual([]);
});

it('the job stores nothing when its write fails, and stores once on the next run', async () => {
  const { house, car, create } = await setup();
  const saving = await create(100, { loans: ticked(house, car) });
  await env.DB.prepare(
    "CREATE TRIGGER fail_return BEFORE UPDATE ON personal_term_deposits BEGIN SELECT RAISE(ABORT, 'boom'); END",
  ).run();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  expect((await runJob(due)).matured).toBe(0);
  expect((await rows(saving.id)).map((r) => r[2])).toEqual([null, null]);
  await env.DB.prepare('DROP TRIGGER fail_return').run();
  expect((await runJob(due)).matured).toBe(1);
  expect((await rows(saving.id)).map((r) => r[2])).toEqual([60 * M, 40 * M]);
});

it('two shared savings that end on the same day never count the same money twice', async () => {
  const { house, car, create, view } = await setup();
  const a = await create(50, { loans: ticked(house, car), rateBps: 0 });
  vi.setSystemTime(new Date(today + 'T09:00:00Z'));
  const b = await create(50, { loans: ticked(house, car), rateBps: 0 });
  let matured = 0;
  for (let run = 0; run < 2; run++) {
    const result = await runJob(due);
    console.log('job statements, two shared savings, run', run + 1, result.statements, 'matured', result.matured);
    matured += result.matured;
  }
  expect(matured).toBe(2);
  expect(finals(await view(a.id))).toEqual([[house, 50 * M], [car, 0]]);
  expect(finals(await view(b.id))).toEqual([[house, 10 * M], [car, 40 * M]]);
});

it('stays within the budget with many due savings of both kinds', async () => {
  const { house, car, create, view } = await setup();
  const made: string[] = [];
  for (let i = 0; i < 8; i++) {
    vi.setSystemTime(new Date(`${today}T08:00:0${i}Z`));
    made.push((await create(10, i % 2 ? { loans: ticked(house, car) } : { loanId: house })).id);
  }
  let matured = 0;
  for (let run = 0; run < 8 && matured < 8; run++) matured += (await runJob(due)).matured;
  expect(matured).toBe(8);
  for (const [i, id] of made.entries()) {
    const links = (await view(id)).loanLinks!;
    if (i % 2) expect(links.reduce((sum, l) => sum + l.finalAmount!, 0)).toBe(10 * M);
  }
});

it('D6 settling the house moves an automatic saving to the car', async () => {
  const { house, car, create, payOff, settle, shares } = await setup();
  const saving = await create(100, { loans: ticked(house, car) });
  await payOff(house, 500);
  await settle(house, 1);
  expect(await shares(saving.id)).toMatchObject({ incomplete: false, shares: [{ loanId: car, amount: 100 * M }] });
  expect((await stored(saving.id))!.loan_id).toBe(car);
  expect(await rows(saving.id)).toEqual([]);
});

it('D9 settling one of three typed loans leaves its part unclaimed', async () => {
  const { house, car, loan, create, settle, shares } = await setup();
  const x = (await loan('X', null, 0, 0)).loan.id;
  const saving = await create(100, { loans: typed([house, 50], [x, 30], [car, 20]) });
  await settle(x);
  expect(await shares(saving.id)).toMatchObject({
    incomplete: true, shares: [{ loanId: house, amount: 50 * M }, { loanId: car, amount: 20 * M }],
  });
  expect(await rows(saving.id)).toEqual([[house, 50 * M, null], [car, 20 * M, null]]);
});

it('D10 settling one of two typed loans gives the other everything', async () => {
  const { house, loan, create, settle, shares } = await setup();
  const x = (await loan('X', null, 0, 0)).loan.id;
  const saving = await create(100, { loans: typed([x, 50], [house, 50]) });
  await settle(x);
  expect(await shares(saving.id)).toMatchObject({ incomplete: false, shares: [{ loanId: house, amount: 100 * M }] });
  expect((await stored(saving.id))!.loan_id).toBe(house);
  expect(await rows(saving.id)).toEqual([]);
});

it('an ended saving keeps its links after settling, and deleting a saving removes its rows', async () => {
  const { house, loan, create, close, settle, sid } = await setup();
  const x = (await loan('X', null, 0, 0)).loan.id;
  const saving = await create(100, { loans: ticked(x, house) });
  await close(saving.id);
  await settle(x);
  expect((await stored(saving.id))!.loan_id).toBe(x);
  expect(await rows(saving.id)).toHaveLength(2);
  const response = await postJson(`${base}/deposits/${saving.id}`, sid, {}, 'DELETE');
  expect(response.status).toBe(204);
  expect(await rows(saving.id)).toEqual([]);
});

it('two edits at once: one succeeds, one gets 409', async () => {
  const { house, car, loan, create, send } = await setup();
  const x = (await loan('X', null)).loan.id;
  const saving = await create(100, { loans: ticked(house, car) });
  const results = await Promise.all([
    send(`/deposits/${saving.id}`, { loans: ticked(house, x) }, 'PATCH'),
    send(`/deposits/${saving.id}`, { loans: ticked(car, x) }, 'PATCH'),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await rows(saving.id)).toHaveLength(2);
});

it('keeps completed shares on note edits, corrects them together, and unfreezes them on reopening', async () => {
  const { create, patch, car, house, send, sid, walletId } = await setup();
  const balance = async () => (await json<{ wallets: { id: string; balance: number }[] }>(
    await call(base + '/wallets', { headers: { Cookie: 'sid=' + sid } }),
  )).wallets.find(w => w.id === walletId)!.balance;
  const d = await create(100, {
    startDate: '2026-12-01', endDate: today, rateBps: 0, loans: typed([car, 25], [house, 75]),
  });
  expect(await balance()).toBe(300 * M);
  expect(finals(await patch(d.id, { note: 'Savings' }))).toEqual([[car, 25 * M], [house, 75 * M]]);
  expect((await send('/deposits/' + d.id, { amount: 80 * M }, 'PATCH')).status).toBe(422);
  expect(finals(await patch(d.id, { amount: 80 * M, loans: typed([car, 50], [house, 30]) })))
    .toEqual([[car, 50 * M], [house, 30 * M]]);
  expect(await balance()).toBe(300 * M);
  await patch(d.id, { endDate: maturity });
  expect(await rows(d.id)).toEqual([[car, 50 * M, null], [house, 30 * M, null]]);
  expect(await balance()).toBe(220 * M);
});

it('correcting a completed saving keeps the share of a loan archived since', async () => {
  const { create, patch, car, house } = await setup();
  const past = { startDate: '2026-12-01', endDate: today, rateBps: 0 };
  const chosen = await create(100, { ...past, loans: typed([house, 60], [car, 40]) });
  const automatic = await create(100, { ...past, loans: ticked(house, car) });
  expect(finals(automatic)).toEqual([[house, 55 * M], [car, 45 * M]]);
  await env.DB.prepare('UPDATE personal_contract_loans SET archived_at = ? WHERE id = ?').bind(today, car).run();

  expect(finals(await patch(chosen.id, { amount: 110 * M, loans: typed([house, 60], [car, 50]) })))
    .toEqual([[house, 60 * M], [car, 50 * M]]);
  expect(finals(await patch(automatic.id, { amount: 50 * M }))).toEqual([[house, 27.5 * M], [car, 22.5 * M]]);
  expect((await rows(automatic.id)).map((r) => r[2])).toEqual([27.5 * M, 22.5 * M]);
  // Resending the same links keeps the split. The last loan takes the rounding remainder.
  await patch(automatic.id, { amount: 50 * M + 1, loans: ticked(house, car) });
  expect((await rows(automatic.id)).map((r) => r[2])).toEqual([27.5 * M, 22.5 * M + 1]);
});

it('correcting everything on a completed saving stays within D1 query limits', async () => {
  const { create, patch, house, car, loan, sid } = await setup();
  const all = [house, car];
  while (all.length < 10) all.push((await loan(`L${all.length}`, null)).loan.id);
  const cash = (await json<{ wallet: { id: string } }>(await addWallet(sid, {
    name: 'Bank', kind: 'everyday', startAmount: 300 * M, startDate: '2026-01-01',
  }))).wallet.id;
  const names = (prefix: string) => Array.from({ length: 10 }, (_, i) => prefix + i);
  const d = await create(100, {
    startDate: '2026-12-01', endDate: today, cashWalletId: cash, loans: ticked(...all), tags: names('a'),
  });
  const spy = vi.spyOn(env.DB, 'prepare');
  const edited = await patch(d.id, {
    amount: 110 * M, rateBps: 0, cashWalletId: null, loans: ticked(...[...all].reverse()), tags: names('b'),
  });
  expect(spy.mock.calls.length).toBeLessThanOrEqual(50);
  expect(edited.tags).toEqual(names('b'));
});
