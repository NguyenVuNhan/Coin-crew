import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:test';
import { sha256Hex } from '@cc/api-util/ids';
import type {
  LoanOverview,
  ManualLoanResponse,
  TermDepositView,
  TermDepositsResponse,
  WalletDetailResponse,
} from '@cc/core';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const as = (sid: string) => ({ headers: { Cookie: `sid=${sid}` } });
const TODAY = '2026-12-20';
const M = 1_000_000;

async function setup(userId: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T08:00:00.000Z`));
  const sid = await memberSid(userId, userId);
  await switchOn(userId, 1);
  await seedLegacyStarters(userId);
  const wallet = (await json<WalletDetailResponse>(
    await addWallet(sid, { name: 'Saving', kind: 'saving', currency: 'VND', startAmount: 200 * M, startDate: '2026-01-01' }),
  )).wallet.id;
  return { sid, wallet };
}

async function createLoan(
  sid: string,
  name: string,
  opts: { openingPrincipal?: number; requestId?: string } = {},
): Promise<ManualLoanResponse> {
  const openingPrincipal = opts.openingPrincipal ?? 500 * M;
  const res = await postJson(`${base}/loans/manual`, sid, {
    requestId: opts.requestId ?? `loan-${crypto.randomUUID()}`,
    name,
    openingDate: '2026-01-01',
    openingPrincipal,
    monthlyTarget: 40 * M,
    rows: openingPrincipal > 0 ? [{ type: 'annual', date: '2027-06-20', principal: 100 * M, interest: 0 }] : [],
  });
  expect(res.status).toBe(201);
  return json<ManualLoanResponse>(res);
}

async function settleLoan(sid: string, loanId: string) {
  const overviewRes = await call(`${base}/loans/${loanId}/readiness`, as(sid));
  expect(overviewRes.status).toBe(200);
  const { totalReserved, surplusSnapshotVersion } = await json<LoanOverview & { surplusSnapshotVersion: number }>(overviewRes);
  const res = await postJson(`${base}/loans/${loanId}/settle`, sid, {
    requestId: `settle-${crypto.randomUUID()}`,
    revision: 0,
    confirmSettlement: true,
    cancelFutureDues: false,
    surplus: 'keep',
    expectedSurplus: totalReserved,
    surplusSnapshotVersion,
  });
  expect(res.status).toBe(200);
}

const depositBody = (walletId: string, extra: Record<string, unknown> = {}) => ({
  walletId,
  amount: 50 * M,
  rateBps: 600,
  startDate: TODAY,
  endDate: '2027-06-10',
  ...extra,
});

async function createOk(sid: string, body: unknown): Promise<TermDepositView> {
  const res = await postJson(`${base}/deposits`, sid, body);
  expect(res.status).toBe(201);
  return (await json<{ deposit: TermDepositView }>(res)).deposit;
}

async function patchOk(sid: string, id: string, body: unknown): Promise<TermDepositView> {
  const res = await postJson(`${base}/deposits/${id}`, sid, body, 'PATCH');
  expect(res.status).toBe(200);
  return (await json<{ deposit: TermDepositView }>(res)).deposit;
}

async function listed(sid: string, id: string): Promise<TermDepositView | undefined> {
  const res = await call(`${base}/deposits?status=all`, as(sid));
  expect(res.status).toBe(200);
  return (await json<TermDepositsResponse>(res)).deposits.find((d) => d.id === id);
}

async function storedLoanId(userId: string, depositId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    'SELECT loan_id FROM personal_term_deposits WHERE user_id = ? AND id = ?',
  ).bind(userId, depositId).first<{ loan_id: string | null }>();
  return row?.loan_id ?? null;
}

async function depositCount(userId: string): Promise<number> {
  return (await env.DB.prepare(
    'SELECT count(*) AS n FROM personal_term_deposits WHERE user_id = ?',
  ).bind(userId).first<number>('n')) ?? 0;
}

async function txCount(userId: string): Promise<number> {
  return (await env.DB.prepare(
    'SELECT count(*) AS n FROM personal_transactions WHERE user_id = ?',
  ).bind(userId).first<number>('n')) ?? 0;
}

async function loanPaymentCount(userId: string, loanId: string): Promise<number> {
  return (await env.DB.prepare(
    'SELECT count(*) AS n FROM personal_loan_payment_allocations WHERE user_id = ? AND loan_id = ?',
  ).bind(userId, loanId).first<number>('n')) ?? 0;
}

async function loanRevision(userId: string, loanId: string): Promise<number | null> {
  return (await env.DB.prepare(
    'SELECT revision FROM personal_loan_settings WHERE user_id = ? AND loan_id = ?',
  ).bind(userId, loanId).first<number>('revision')) ?? null;
}

async function loanOverview(sid: string, loanId: string): Promise<LoanOverview> {
  const res = await call(`${base}/loans/${loanId}/readiness`, as(sid));
  expect(res.status).toBe(200);
  return json<LoanOverview>(res);
}

afterEach(() => vi.useRealTimers());

describe('linking a term deposit to a loan', () => {
  it('opens a saving for a loan and returns it', async () => {
    const { sid, wallet } = await setup('dl-open');
    const { loan } = await createLoan(sid, 'House');
    const before = await loanOverview(sid, loan.id);

    const linked = await createOk(sid, depositBody(wallet, { loanId: loan.id }));
    expect(linked.loanId).toBe(loan.id);
    expect((await listed(sid, linked.id))?.loanId).toBe(loan.id);
    expect(await storedLoanId('dl-open', linked.id)).toBe(loan.id);

    const unlinked = await createOk(sid, depositBody(wallet, { amount: 10 * M }));
    expect(unlinked.loanId).toBeNull();
    expect((await listed(sid, unlinked.id))?.loanId).toBeNull();

    // Linking never writes a loan payment, never changes debt, and never bumps loan revision.
    expect(await loanPaymentCount('dl-open', loan.id)).toBe(0);
    expect(await loanRevision('dl-open', loan.id)).toBe(0);
    const after = await loanOverview(sid, loan.id);
    expect(after.outstandingPrincipal).toBe(before.outstandingPrincipal);
    expect(after.totalReserved).toBe(50 * M);
  });

  it('links, changes and unlinks an active saving', async () => {
    const { sid, wallet } = await setup('dl-change');
    const first = (await createLoan(sid, 'First')).loan;
    const second = (await createLoan(sid, 'Second')).loan;

    const deposit = await createOk(sid, depositBody(wallet));
    expect(deposit.loanId).toBeNull();

    const linked = await patchOk(sid, deposit.id, { loanId: first.id });
    expect(linked.loanId).toBe(first.id);
    expect((await listed(sid, deposit.id))?.loanId).toBe(first.id);
    expect(await storedLoanId('dl-change', deposit.id)).toBe(first.id);

    const switched = await patchOk(sid, deposit.id, { loanId: second.id });
    expect(switched.loanId).toBe(second.id);
    expect((await listed(sid, deposit.id))?.loanId).toBe(second.id);
    expect(await storedLoanId('dl-change', deposit.id)).toBe(second.id);

    const unlinked = await patchOk(sid, deposit.id, { loanId: null });
    expect(unlinked.loanId).toBeNull();
    expect((await listed(sid, deposit.id))?.loanId).toBeNull();
    expect(await storedLoanId('dl-change', deposit.id)).toBeNull();

    expect(await loanPaymentCount('dl-change', first.id)).toBe(0);
    expect(await loanPaymentCount('dl-change', second.id)).toBe(0);
    expect(await loanRevision('dl-change', first.id)).toBe(0);
    expect(await loanRevision('dl-change', second.id)).toBe(0);

    const edits = await env.DB.prepare(
      "SELECT count(*) AS n FROM personal_activity WHERE user_id = ? AND action = 'entry_edited'",
    ).bind('dl-change').first<number>('n');
    expect(edits).toBe(0);
  });

  it('an edit without loanId keeps the link', async () => {
    const { sid, wallet } = await setup('dl-keep');
    const { loan } = await createLoan(sid, 'House');
    const deposit = await createOk(sid, depositBody(wallet, { loanId: loan.id }));

    const edited = await patchOk(sid, deposit.id, { amount: 60 * M, note: 'Topped up' });
    expect(edited.loanId).toBe(loan.id);
    expect((await listed(sid, deposit.id))?.loanId).toBe(loan.id);
    expect(await storedLoanId('dl-keep', deposit.id)).toBe(loan.id);
  });

  it('refuses a settled loan', async () => {
    const { sid, wallet } = await setup('dl-settled');
    const { loan } = await createLoan(sid, 'Paid off', { openingPrincipal: 0 });
    await settleLoan(sid, loan.id);

    const created = await postJson(`${base}/deposits`, sid, depositBody(wallet, { loanId: loan.id }));
    expect(created.status).toBe(422);
    expect(await depositCount('dl-settled')).toBe(0);
    expect(await txCount('dl-settled')).toBe(0);
    expect(await loanPaymentCount('dl-settled', loan.id)).toBe(0);

    // PATCH to a settled loan is also refused and keeps the saving unchanged.
    const active = await createOk(sid, depositBody(wallet));
    const patched = await postJson(`${base}/deposits/${active.id}`, sid, { loanId: loan.id }, 'PATCH');
    expect(patched.status).toBe(422);
    expect(await storedLoanId('dl-settled', active.id)).toBeNull();
  });

  it("refuses someone else's loan", async () => {
    const other = await setup('dl-other');
    const otherLoan = (await createLoan(other.sid, 'Other loan')).loan;
    const mine = await setup('dl-mine');

    const created = await postJson(`${base}/deposits`, mine.sid, depositBody(mine.wallet, { loanId: otherLoan.id }));
    expect(created.status).toBe(404);
    expect(await depositCount('dl-mine')).toBe(0);
    expect(await txCount('dl-mine')).toBe(0);
    expect(await loanPaymentCount('dl-other', otherLoan.id)).toBe(0);

    const unknown = await postJson(`${base}/deposits`, mine.sid, depositBody(mine.wallet, { loanId: 'missing-loan' }));
    expect(unknown.status).toBe(404);
    expect(await depositCount('dl-mine')).toBe(0);

    for (const bad of ['', '   ', 123, 'x'.repeat(129)]) {
      const res = await postJson(`${base}/deposits`, mine.sid, depositBody(mine.wallet, { loanId: bad }));
      expect(res.status).toBe(422);
    }
    expect(await depositCount('dl-mine')).toBe(0);
    expect(await txCount('dl-mine')).toBe(0);

    // PATCH to someone else's loan is also refused.
    const active = await createOk(mine.sid, depositBody(mine.wallet));
    const patched = await postJson(`${base}/deposits/${active.id}`, mine.sid, { loanId: otherLoan.id }, 'PATCH');
    expect(patched.status).toBe(404);
    expect(await storedLoanId('dl-mine', active.id)).toBeNull();
  });

  it('an ended saving can correct its loan', async () => {
    const { sid, wallet } = await setup('dl-ended');
    const first = (await createLoan(sid, 'First')).loan;
    const second = (await createLoan(sid, 'Second')).loan;

    const matured = await createOk(
      sid,
      depositBody(wallet, { startDate: '2026-05-01', endDate: '2026-11-01', loanId: first.id }),
    );
    expect(matured.status).toBe('matured');

    expect((await postJson(`${base}/deposits/${matured.id}`, sid, { loanId: second.id }, 'PATCH')).status).toBe(200);
    expect(await storedLoanId('dl-ended', matured.id)).toBe(second.id);
    expect((await postJson(`${base}/deposits/${matured.id}`, sid, { loanId: null }, 'PATCH')).status).toBe(200);
    expect(await storedLoanId('dl-ended', matured.id)).toBeNull();

    const active = await createOk(sid, depositBody(wallet, { startDate: '2026-11-01', loanId: first.id }));
    const closeRes = await postJson(`${base}/deposits/${active.id}/close`, sid, { interest: 5_000 });
    expect(closeRes.status).toBe(200);

    expect((await postJson(`${base}/deposits/${active.id}`, sid, { loanId: second.id }, 'PATCH')).status).toBe(200);
    expect(await storedLoanId('dl-ended', active.id)).toBe(second.id);
    expect((await postJson(`${base}/deposits/${active.id}`, sid, { loanId: null }, 'PATCH')).status).toBe(200);
    expect(await storedLoanId('dl-ended', active.id)).toBeNull();
  });

  it('a saving entered after it ended keeps its loan', async () => {
    const { sid, wallet } = await setup('dl-historical');
    const { loan } = await createLoan(sid, 'House');

    const deposit = await createOk(
      sid,
      depositBody(wallet, { startDate: '2026-05-01', endDate: '2026-11-01', loanId: loan.id }),
    );
    expect(deposit.status).toBe('matured');
    expect(deposit.loanId).toBe(loan.id);
    expect((await listed(sid, deposit.id))?.loanId).toBe(loan.id);
    expect(await storedLoanId('dl-historical', deposit.id)).toBe(loan.id);
    expect(await loanPaymentCount('dl-historical', loan.id)).toBe(0);
  });

  it('closing early keeps the link as history', async () => {
    const { sid, wallet } = await setup('dl-close-early');
    const { loan } = await createLoan(sid, 'House');
    const opened = await createOk(sid, depositBody(wallet, { startDate: '2026-11-01', loanId: loan.id }));

    const res = await postJson(`${base}/deposits/${opened.id}/close`, sid, { interest: 5_000 });
    expect(res.status).toBe(200);
    const { deposit: closed } = await json<{ deposit: TermDepositView }>(res);
    expect(closed.status).toBe('closed_early');
    expect(closed.loanId).toBe(loan.id);
    expect((await listed(sid, opened.id))?.loanId).toBe(loan.id);
    expect(await storedLoanId('dl-close-early', opened.id)).toBe(loan.id);
    expect(await loanPaymentCount('dl-close-early', loan.id)).toBe(0);
  });

  it('the same request sent twice opens one saving', async () => {
    const { sid, wallet } = await setup('dl-repeat');
    const firstLoan = (await createLoan(sid, 'First')).loan;
    const secondLoan = (await createLoan(sid, 'Second')).loan;

    const body = depositBody(wallet, { loanId: firstLoan.id, requestId: 'dl-repeat-1' });
    const first = await createOk(sid, body);
    const second = await createOk(sid, body);
    expect(second).toEqual(first);
    expect(await depositCount('dl-repeat')).toBe(1);
    expect(await loanPaymentCount('dl-repeat', firstLoan.id)).toBe(0);

    const differentLoan = await postJson(`${base}/deposits`, sid, { ...body, loanId: secondLoan.id });
    expect(differentLoan.status).toBe(409);

    const withoutLoan = await postJson(`${base}/deposits`, sid, depositBody(wallet, { requestId: 'dl-repeat-1' }));
    expect(withoutLoan.status).toBe(409);
  });

  it('a request without loanId keeps its old fingerprint', async () => {
    const { sid, wallet } = await setup('dl-fingerprint');
    const requestId = 'legacy-open-1';
    const body = depositBody(wallet, { requestId });
    const oldOpenFingerprint = await sha256Hex(JSON.stringify([
      'open-deposit',
      {
        walletId: body.walletId,
        amount: body.amount,
        rateBps: body.rateBps,
        startDate: body.startDate,
        endDate: body.endDate,
        note: null,
        requestId,
      },
    ]));
    const savedOpen = { deposit: { id: 'replayed-open-id', walletId: wallet } };
    await env.DB.prepare(
      'INSERT INTO personal_write_receipts (user_id, request_id, fingerprint, result_json, created_at) VALUES (?, ?, ?, ?, ?)',
    ).bind('dl-fingerprint', requestId, oldOpenFingerprint, JSON.stringify(savedOpen), `${TODAY}T08:00:00.000Z`).run();

    const replayOpen = await postJson(`${base}/deposits`, sid, body);
    expect(replayOpen.status).toBe(201);
    expect(await json(replayOpen)).toEqual(savedOpen);
    expect(await depositCount('dl-fingerprint')).toBe(0);

    // Same check for PATCH without loanId.
    const opened = await createOk(sid, depositBody(wallet));
    const patchRequestId = 'legacy-patch-1';
    const oldPatchFingerprint = await sha256Hex(JSON.stringify([
      'edit-deposit',
      opened.id,
      { amount: 60 * M, requestId: patchRequestId },
    ]));
    const savedPatch = { deposit: { id: opened.id, amount: 60 * M } };
    await env.DB.prepare(
      'INSERT INTO personal_write_receipts (user_id, request_id, fingerprint, result_json, created_at) VALUES (?, ?, ?, ?, ?)',
    ).bind('dl-fingerprint', patchRequestId, oldPatchFingerprint, JSON.stringify(savedPatch), `${TODAY}T08:00:00.000Z`).run();

    const replayPatch = await postJson(`${base}/deposits/${opened.id}`, sid, { amount: 60 * M, requestId: patchRequestId }, 'PATCH');
    expect(replayPatch.status).toBe(200);
    expect(await json(replayPatch)).toEqual(savedPatch);
    expect((await listed(sid, opened.id))?.amount).toBe(50 * M);
  });
});
