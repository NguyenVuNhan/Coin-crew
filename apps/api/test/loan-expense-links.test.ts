import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import type { EntriesResponse, EventSavedResponse, ManualLoanResponse, ReportData } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const date = '2026-12-20';
const M = 1_000_000;
const due = { type: 'annual', date: '2027-01-20', principal: 20 * M, interest: 5 * M };

async function setup(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  await seedLegacyStarters(owner);
  const wallet = async (name: string, startAmount: number) => (
    await json<{ wallet: { id: string } }>(await addWallet(sid, { name, startAmount, startDate: date }))
  ).wallet.id;
  const walletId = await wallet('Cash', 60 * M);
  const write = (path: string, body: unknown, method: 'POST' | 'PATCH' | 'PUT' | 'DELETE' = 'POST') =>
    postJson(`${base}/${path}`, sid, body, method);
  const read = (path: string) => call(`${base}/${path}`, { headers: { Cookie: `sid=${sid}` } });
  const loan = async (name: string, rows = [due]) => {
    const response = await write('loans/manual', {
      requestId: name, name, openingDate: '2026-12-01', openingPrincipal: 100 * M, monthlyTarget: 0, rows,
    });
    expect(response.status).toBe(201);
    return json<ManualLoanResponse>(response);
  };
  const expense = { type: 'expense', walletId, categoryId: `${owner}:food`, amount: 25 * M, date };
  return { wallet, walletId, write, read, loan, expense };
}

function allocation({ loan, schedule }: ManualLoanResponse, revision = 0) {
  return { loanId: loan.id, dueId: schedule.rows[0]!.id, principal: 20 * M, interest: 5 * M, fee: 0, revision };
}

describe('loan expense links', () => {
  it('links, reassigns, unlinks and deletes a tagged expense', async () => {
    const { write, read, loan, expense } = await setup('expense-link');
    const first = await loan('First');
    const second = await loan('Second');
    const { event } = await json<EventSavedResponse>(await write('events', {
      name: 'Trip', start: date, end: date, today: date, groupIds: [],
    }));
    const command = { ...expense, tags: [event.tagName!] };
    const created = await write('transactions', command);
    expect(created.status).toBe(201);
    const { entries: [entry] } = await json<EntriesResponse>(created);
    const path = `transactions/${entry!.id}`;
    expect((await write(path, { ...expense, requestId: 'link', loanAllocation: allocation(first) }, 'PATCH')).status).toBe(200);
    expect((await write(path, { ...expense, requestId: 'reassign', loanAllocation: allocation(second), previousLoanRevision: 1 }, 'PATCH')).status).toBe(200);
    expect(await json(await read(path))).toMatchObject({
      entry: { tags: [event.tagName], loanAllocation: { loanId: second.loan.id, revision: 1 } },
    });
    expect(await json(await read(`loans/${first.loan.id}/obligations`))).toMatchObject({ revision: 2, rows: [{ paidPrincipal: 0 }] });
    expect((await write(path, { ...expense, requestId: 'unlink', loanAllocation: null, previousLoanRevision: 1 }, 'PATCH')).status).toBe(200);
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 35 * M }] });
    expect((await write(path, { requestId: 'delete' }, 'DELETE')).status).toBe(200);
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 60 * M }] });
  });

  it('replays concurrent expense and transfer commands and rejects changed commands', async () => {
    const { wallet, walletId, write, read, expense } = await setup('funded-entry-retry');
    const toWalletId = await wallet('Destination', 0);
    const commands = [
      { ...expense, requestId: 'expense' },
      { type: 'transfer', fromWalletId: walletId, toWalletId, date, amountSent: 5 * M, requestId: 'transfer' },
    ];
    for (const command of commands) {
      const [first, again] = await Promise.all([write('transactions', command), write('transactions', command)]);
      expect([first.status, again.status]).toEqual([201, 201]);
      const saved = await json<EntriesResponse>(first);
      expect(saved).toEqual(await json(again));
      expect((await write('transactions', { ...command, note: 'different' })).status).toBe(409);
      const path = `transactions/${saved.entries[0]!.id}`;
      const edit = { ...command, note: 'updated', requestId: `edit-${command.requestId}` };
      const edited = await write(path, edit, 'PATCH');
      expect(edited.status).toBe(200);
      expect(await json(await write(path, edit, 'PATCH'))).toEqual(await json(edited));
      expect((await write(path, { ...edit, note: 'changed again' }, 'PATCH')).status).toBe(409);
      const deleted = await write(path, {}, 'DELETE');
      expect(deleted.status).toBe(200);
      const restore = { ...await json<EntriesResponse>(deleted), requestId: `restore-${command.requestId}` };
      const restored = await write('transactions/restore', restore);
      expect(restored.status).toBe(200);
      expect(await json(await write('transactions/restore', restore))).toEqual(await json(restored));
      expect((await write('transactions/restore', {
        ...restore, entries: restore.entries.map((row) => ({ ...row, note: 'different restore' })),
      })).status).toBe(409);
    }
    expect(await json(await read('wallets'))).toMatchObject({ wallets: expect.arrayContaining([
      expect.objectContaining({ id: walletId, balance: 30 * M }),
      expect.objectContaining({ id: toWalletId, balance: 5 * M }),
    ]) });
  });

  it('pays monthly interest and keeps the loan principal intact', async () => {
    const { write, read, loan, expense } = await setup('monthly-interest-expense');
    const state = await loan('House', [{ type: 'monthly', date, principal: 0, interest: 5 * M }]);
    const command = {
      ...expense, amount: 3 * M, requestId: 'monthly',
      loanAllocation: { ...allocation(state), principal: 0, interest: 3 * M },
    };
    expect((await write('transactions', command)).status).toBe(201);
    expect(await json(await read(`loans/${state.loan.id}/history`))).toMatchObject({ revision: 1, principal: 100 * M });
    expect(await json(await read(`loans/${state.loan.id}/obligations`))).toMatchObject({ rows: [{ paidInterest: 3 * M }] });
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 57 * M }] });
  });

  it('marks an existing expense as changed in sync when the loan endpoint links and unlinks it', async () => {
    const { write, read, loan, expense } = await setup('loan-expense-sync');
    const state = await loan('House');
    const created = await write('transactions', expense);
    expect(created.status).toBe(201);
    const { entries: [entry] } = await json<EntriesResponse>(created);
    const transactionId = entry!.id;
    const version = () => env.DB.prepare('SELECT sync_version FROM personal_transactions WHERE id = ?')
      .bind(transactionId).first<number>('sync_version');
    const originalVersion = (await version())!;
    const payments = `loans/${state.loan.id}/payments`;
    const linked = await write(payments, {
      requestId: 'link', revision: 0, date, source: 'wallet', transactionId,
      obligationId: state.schedule.rows[0]!.id, principal: 20 * M, interest: 5 * M,
    });
    expect(linked.status).toBe(201);
    const linkedVersion = (await version())!;
    expect(linkedVersion).toBeGreaterThan(originalVersion);
    const { payment } = await json<{ payment: { id: string } }>(linked);
    expect((await write(`${payments}/${payment.id}`, { requestId: 'unlink', revision: 1 }, 'DELETE')).status).toBe(200);
    expect(await version()).toBeGreaterThan(linkedVersion);
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 35 * M }] });
  });

  it('serializes a new expense against a schedule edit using the same loan revision', async () => {
    const { write, read, loan, expense } = await setup('linked-payment-race');
    const state = await loan('House');
    const path = `loans/${state.loan.id}/obligations`;
    const command = { ...expense, amount: 10 * M, requestId: 'pay', loanAllocation: {
      ...allocation(state), principal: 8 * M, interest: 2 * M,
    } };
    const [paid, edited] = await Promise.all([
      write('transactions', command),
      write(path, { requestId: 'schedule', revision: 0, rows: [{ ...due, principal: 6 * M }] }, 'PUT'),
    ]);
    expect([paid.status, edited.status]).toEqual(paid.status === 201 ? [201, 409] : [409, 200]);
    expect(await json(await read(path))).toMatchObject({ revision: 1, rows: [{
      paidPrincipal: paid.status === 201 ? 8 * M : 0, paidInterest: paid.status === 201 ? 2 * M : 0,
    }] });
    if (paid.status === 201) {
      expect(await json(await write('transactions', command))).toEqual(await json(paid));
    } else {
      const stale = { ...command, loanAllocation: { ...command.loanAllocation, revision: 1 } };
      expect((await write('transactions', stale)).status).toBe(422);
    }
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{
      balance: paid.status === 201 ? 50 * M : 60 * M,
    }] });
  });

  it('rejects a stale payment and replays linked deletion and legacy undo', async () => {
    const { write, read, loan, expense } = await setup('loan-linked-payment');
    const state = await loan('House');
    const historyPath = `loans/${state.loan.id}/history`;
    const command = {
      ...expense, requestId: 'pay', loanAllocation: allocation(state, 1),
    };
    expect((await write('transactions', command)).status).toBe(409);
    expect(await json(await read(historyPath))).toMatchObject({ revision: 0, principal: 100 * M, payments: [] });
    const accepted = { ...command, loanAllocation: allocation(state) };
    const responses = await Promise.all([write('transactions', accepted), write('transactions', accepted)]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    const saved = await json<EntriesResponse>(responses[0]!);
    expect(await json(responses[1]!)).toEqual(saved);
    expect(await json(await read(historyPath))).toMatchObject({ revision: 1, principal: 80 * M });
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 35 * M }] });
    expect(await json(await read(`transactions/${saved.entries[0]!.id}`))).toMatchObject({
      entry: { loanAllocation: { loanId: state.loan.id, revision: 1 } },
    });
    const path = `transactions/${saved.entries[0]!.id}`;
    const deletion = { requestId: 'delete', previousLoanRevision: 1 };
    const deleted = await write(path, deletion, 'DELETE');
    expect(deleted.status).toBe(200);
    expect(await json(await write(path, deletion, 'DELETE'))).toEqual(await json(deleted));
    expect(await json(await read(historyPath))).toMatchObject({ revision: 2, principal: 100 * M, payments: [] });
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 60 * M }] });
    const undo = await json<EntriesResponse>(await write(path, deletion, 'DELETE'));
    const consumed = await write('transactions', {
      ...expense, amount: 13 * M,
    });
    expect(consumed.status).toBe(201);
    const competingEntry = (await json<EntriesResponse>(consumed)).entries[0]!;
    expect((await write('transactions/restore', { ...undo, entries: [{ ...undo.entries[0], amount: competingEntry.amount }] })).status).toBe(409);
    expect(await json(await read(historyPath))).toMatchObject({ revision: 2, principal: 100 * M, payments: [] });
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 47 * M }] });
    expect((await write(`transactions/${competingEntry.id}`, {}, 'DELETE')).status).toBe(200);
    const legacy = await env.DB.prepare(`UPDATE personal_write_receipts
      SET result_json = json_set(result_json, '$.funding', json('{}')) WHERE fingerprint = ?`)
      .bind(undo.restoreToken).run();
    expect(legacy.meta.changes).toBe(1);
    const [restored, retried] = await Promise.all([
      write('transactions/restore', undo),
      write('transactions/restore', undo),
    ]);
    expect([restored.status, retried.status]).toEqual([200, 200]);
    const result = await json<EntriesResponse>(restored);
    expect(await json(retried)).toEqual(result);
    expect(await json(await write('transactions/restore', undo))).toEqual(result);
    expect(await json(await read(historyPath))).toMatchObject({ revision: 3, principal: 80 * M });
    expect(await json(await read(`loans/${state.loan.id}/obligations`))).toMatchObject({
      rows: [{ paidPrincipal: 20 * M, paidInterest: 5 * M }],
    });
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 35 * M }] });
    expect((await json<ReportData>(await read('report?month=2026-12&today=2026-12-31'))).totals.spent).toBe(5 * M);
  });

  it('requires the owner and original expense for a linked undo', async () => {
    const owner = 'loan-undo-owner';
    const { write, read, loan, expense } = await setup(owner);
    const other = await setup('loan-undo-other');
    const state = await loan('House');
    const saved = await json<EntriesResponse>(await write('transactions', {
      ...expense, requestId: 'pay', loanAllocation: allocation(state),
    }));
    const undo = await json<EntriesResponse>(await write(`transactions/${saved.entries[0]!.id}`, {}, 'DELETE'));
    expect(undo.restoreToken).toEqual(expect.any(String));
    expect((await other.write('transactions/restore', undo)).status).toBe(404);
    expect((await write('transactions/restore', {
      entries: [{ ...undo.entries[0]!, type: 'income', categoryId: `${owner}:salary` }],
    })).status).toBe(409);
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 60 * M }] });
    expect((await write('transactions/restore', undo)).status).toBe(200);
  });

  it('rejects a stale linked undo and keeps the deleted wallet debit reversed', async () => {
    const { write, read, loan, expense } = await setup('stale-loan-restore');
    const state = await loan('House');
    const saved = await json<EntriesResponse>(await write('transactions', {
      ...expense, requestId: 'pay', loanAllocation: allocation(state),
    }));
    const deleted = await write(`transactions/${saved.entries[0]!.id}`, {}, 'DELETE');
    expect(deleted.status).toBe(200);
    const undo = await json<EntriesResponse>(deleted);
    expect((await write(`loans/${state.loan.id}/obligations`, {
      requestId: 'adjust', revision: 2, rows: [{ ...due, principal: 19 * M }],
    }, 'PUT')).status).toBe(200);
    expect((await write('transactions/restore', undo)).status).toBe(409);
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 60 * M }] });
    expect(await json(await read(`loans/${state.loan.id}/history`))).toMatchObject({ principal: 100 * M, payments: [] });
  });

  it('changes a linked expense date after cash arrives', async () => {
    const owner = 'dated-loan-funding';
    const { write, read, loan, expense } = await setup(owner);
    const state = await loan('House');
    const created = await write('transactions', {
      ...expense, requestId: 'pay', loanAllocation: allocation(state),
    });
    expect(created.status).toBe(201);
    const { entries: [entry] } = await json<EntriesResponse>(created);
    const path = `transactions/${entry!.id}`;
    expect((await write('transactions', {
      ...expense, type: 'income', amount: 10 * M, categoryId: `${owner}:salary`,
    })).status).toBe(201);
    expect((await write(path, {
      ...expense, date: '2026-12-21', requestId: 'change-date', loanAllocation: allocation(state, 1),
    }, 'PATCH')).status).toBe(200);
    expect(await json(await read(path))).toMatchObject({
      entry: { date: '2026-12-21', loanAllocation: { loanId: state.loan.id, revision: 2 } },
    });
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 45 * M }] });
  });

  it('includes the fee of a direct extra principal and fee payment by default', async () => {
    const { walletId, write, read, loan, expense } = await setup('mixed-direct-fee');
    const state = await loan('House');
    const paid = await write(`loans/${state.loan.id}/payments`, {
      requestId: 'pay', revision: 0, source: 'wallet', date, walletId, categoryId: expense.categoryId,
      extraPrincipal: 10 * M, fee: M,
    });
    expect(paid.status).toBe(201);
    expect((await json<ReportData>(await read('report?month=2026-12&today=2026-12-31'))).totals.spent).toBe(M);
    expect(await json(await read(`loans/${state.loan.id}/history`))).toMatchObject({ principal: 90 * M });
  });

  it.each([false, true])('protects the draw from ordinary entry edits and deletion (migrated: %s)', async (migrated) => {
    const owner = migrated ? 'protected-migrated-draw' : 'protected-manual-draw';
    const { walletId, write, read, loan, expense } = await setup(owner);
    const state = await loan('House');
    const loanPath = `loans/${state.loan.id}`;
    const drawn = await write(`${loanPath}/disbursements`, {
      requestId: 'draw', revision: 0, date, walletId, amount: 10 * M,
    });
    expect(drawn.status).toBe(201);
    const { disbursement, entry } = await json<{ disbursement: { id: string }; entry: { id: string } }>(drawn);
    if (migrated) {
      await env.DB.batch([
        env.DB.prepare("UPDATE personal_loan_settings SET cutover_date = ?, cutover_version = 1 WHERE loan_id = ?").bind(date, state.loan.id),
        env.DB.prepare("UPDATE personal_loan_principal_anchors SET kind = 'cutover', date = ?, principal = ? WHERE loan_id = ?")
          .bind(date, 110 * M, state.loan.id),
      ]);
    }
    const tx = `transactions/${entry.id}`;
    expect((await write(tx, { ...expense, type: 'income', categoryId: `${owner}:borrow` }, 'PATCH')).status).toBe(409);
    expect((await write(tx, {}, 'DELETE')).status).toBe(409);
    expect(await json(await read(`${loanPath}/history`))).toMatchObject({ revision: 1, principal: 110 * M });
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 70 * M }] });
    const reversal = await write(`${loanPath}/disbursements/${disbursement.id}`, {
      requestId: 'reverse', revision: 1, ...(migrated ? { baselinePrincipal: 100 * M } : {}),
    }, 'DELETE');
    expect(reversal.status).toBe(200);
    expect(await json(await read(`${loanPath}/history`))).toMatchObject({ revision: 2, principal: 100 * M });
    expect(await json(await read('wallets'))).toMatchObject({ wallets: [{ balance: 60 * M }] });
  });

  it('links an expense to a yearly anchored interest bill and preserves the link across later term edits', async ({ onTestFinished }) => {
    // Both the March and June interest anchors must be in the future.
    vi.setSystemTime(new Date('2026-12-20T05:00:00Z'));
    onTestFinished(() => { vi.useRealTimers(); });
    const { write, read, expense } = await setup('yearly-interest-link');
    const created = await write('loans/manual', {
      requestId: 'create-yearly',
      name: 'Yearly loan',
      openingDate: '2026-07-15',
      openingPrincipal: 100 * M,
      monthlyTarget: 0,
      scheduledEndDate: '2030-07-15',
      terms: {
        rateMicro: 73_000,
        minPrincipalPerYear: 0,
        interest: { kind: 'monthly', every: 12, anchorDate: '2027-03-05' },
      },
    });
    expect(created.status).toBe(201);
    const { loan: yearlyLoan, schedule } = await json<ManualLoanResponse>(created);
    const marchBill = schedule.rows.find((row) => row.type === 'monthly' && row.date === '2027-03-05')!;
    expect(marchBill).toBeDefined();

    const paid = await write('transactions', {
      ...expense,
      amount: marchBill.interest,
      requestId: 'pay-march-interest',
      loanAllocation: {
        loanId: yearlyLoan.id,
        dueId: marchBill.id,
        principal: 0,
        interest: marchBill.interest,
        fee: 0,
        revision: 0,
      },
    });
    expect(paid.status).toBe(201);
    const { entries: [entry] } = await json<EntriesResponse>(paid);

    // Edit terms to a later quarterly anchor after the paid March bill.
    const edited = await write(`loans/${yearlyLoan.id}/manual`, {
      requestId: 'switch-quarterly',
      revision: 1,
      name: 'Yearly loan',
      monthlyTarget: 0,
      scheduledEndDate: '2030-07-15',
      terms: {
        rateMicro: 73_000,
        minPrincipalPerYear: 0,
        interest: { kind: 'monthly', every: 3, anchorDate: '2027-06-05' },
      },
    }, 'PATCH');
    expect(edited.status).toBe(200);

    // The paid March bill keeps its exact ID, amount, and linked transaction.
    expect(await json(await read(`loans/${yearlyLoan.id}/obligations`))).toMatchObject({
      revision: 2,
      rows: expect.arrayContaining([
        expect.objectContaining({ id: marchBill.id, type: 'monthly', date: '2027-03-05', paidInterest: marchBill.interest }),
        expect.objectContaining({ type: 'monthly', date: '2027-06-05' }),
      ]),
    });
    expect(await json(await read(`transactions/${entry!.id}`))).toMatchObject({
      entry: { loanAllocation: { loanId: yearlyLoan.id, dueId: marchBill.id, interest: marchBill.interest } },
    });
  });
});
