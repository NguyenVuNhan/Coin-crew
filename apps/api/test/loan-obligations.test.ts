import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expandDues } from '@cc/core-loans';
import { type LoanObligationsResponse, type ManualLoanInput, type ManualLoanResponse } from '@cc/core';
import { call, json, memberSid } from './helpers';
import { postJson, switchOn } from './personal-helpers';

const loansPath = '/api/me/personal/loans';
const annual = { type: 'annual', date: '2028-02-29', principal: 80, interest: 20 } as const;
const monthly = { type: 'monthly', date: '2028-02-29', principal: 0, interest: 5 } as const;
const manualLoan: ManualLoanInput = {
  requestId: 'create-loan',
  name: 'House loan',
  openingDate: '2025-12-20',
  openingPrincipal: 100,
  monthlyTarget: 10,
  rows: [annual, monthly],
};

async function personalSession(owner: string) {
  const sid = await memberSid(owner);
  await switchOn(owner);
  return sid;
}

async function openLoan(sid: string, input = manualLoan) {
  const response = await postJson(`${loansPath}/manual`, sid, input);
  expect(response.status).toBe(201);
  return json<ManualLoanResponse>(response);
}

function getSchedule(sid: string, loanId: string) {
  return call(`${loansPath}/${loanId}/obligations`, { headers: { Cookie: `sid=${sid}` } });
}

function putSchedule(sid: string, loanId: string, input: unknown) {
  return postJson(`${loansPath}/${loanId}/obligations`, sid, input, 'PUT');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T08:00:00.000Z'));
});

afterEach(() => vi.useRealTimers());

describe('manual loan obligations', () => {
  it('clamps month end and keeps independent dues', () => {
    const months = expandDues({ type: 'monthly', startDate: '2028-01-31', lastDate: '2028-03-31', principal: 0, interest: 5 });
    const years = expandDues({ type: 'annual', startDate: '2028-02-29', lastDate: '2032-02-29', principal: 80, interest: 20 });
    expect(months.map((due) => due.date)).toEqual(['2028-01-31', '2028-02-29', '2028-03-31']);
    expect(years.map((due) => due.date)).toEqual(['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
    expect([...months, ...years].filter((due) => due.date === '2028-02-29').map((due) => due.date))
      .toEqual(['2028-02-29', '2028-02-29']);
    expect(months[1]?.principal).toBe(0);
    expect(() => expandDues({ type: 'monthly', startDate: '2028-01-31', lastDate: '2028-02-28', principal: 0, interest: 5 })).toThrow();
  });

  it('opens a loan with a purpose, anchor and both same-day dues, and replays the same request', async () => {
    const sid = await personalSession('loan-open');
    const [first, retry] = await Promise.all([openLoan(sid), openLoan(sid)]);
    expect(retry).toEqual(first);
    expect(first.schedule.rows).toMatchObject([
      { ...annual, paidPrincipal: 0, paidInterest: 0 },
      { ...monthly, paidPrincipal: 0, paidInterest: 0 },
    ]);
    const stored = await env.DB.prepare(`
      SELECT r.id, r.name, s.monthly_target, s.scheduled_end_date, a.date, a.principal, a.kind
      FROM personal_loan_settings s
      JOIN personal_reservations r ON r.id = s.reservation_id AND r.user_id = s.user_id
      JOIN personal_loan_principal_anchors a ON a.loan_id = s.loan_id AND a.user_id = s.user_id
      WHERE s.loan_id = ?
    `).bind(first.loan.id).first();
    expect(stored).toEqual({ id: first.loan.reservationId, name: 'House loan', monthly_target: 10,
      scheduled_end_date: null, date: '2025-12-20', principal: 100, kind: 'opening' });
    const mismatched = await postJson(`${loansPath}/manual`, sid, { ...manualLoan, openingPrincipal: 200 });
    expect(mismatched.status).toBe(409);
  });

  it('rejects an invalid initial schedule without creating a loan or purpose', async () => {
    const owner = 'loan-invalid';
    const sid = await personalSession(owner);
    const response = await postJson(`${loansPath}/manual`, sid, { ...manualLoan, rows: [annual, annual] });
    expect(response.status).toBe(422);
    const counts = await env.DB.prepare(`
      SELECT (SELECT count(*) FROM personal_contract_loans WHERE user_id = ?1) AS loans,
             (SELECT count(*) FROM personal_reservations WHERE user_id = ?1) AS purposes
    `).bind(owner).first();
    expect(counts).toEqual({ loans: 0, purposes: 0 });
  });

  it('keeps legacy list and detail reads available after adding a manual loan', async () => {
    const sid = await personalSession('loan-legacy-read');
    const { loan } = await openLoan(sid);
    const headers = { Cookie: `sid=${sid}` };
    const list = await call(loansPath, { headers });
    expect(list.status).toBe(200);
    expect(await json(list)).toMatchObject({ loans: [{ id: loan.id, reservationId: loan.reservationId }] });
    const detail = await call(`${loansPath}/${loan.id}`, { headers });
    expect(detail.status).toBe(200);
    expect(await json(detail)).toMatchObject({ loan: { id: loan.id, reservationId: loan.reservationId, schedule: [] } });
  });

  it('rolls back the manual loan and its receipt if writing the schedule fails', async () => {
    const owner = 'loan-rollback';
    const sid = await personalSession(owner);
    await env.DB.prepare(`
      CREATE TRIGGER test_fail_manual_schedule BEFORE INSERT ON personal_loan_obligations
      WHEN NEW.user_id = 'loan-rollback'
      BEGIN SELECT RAISE(ABORT, 'test schedule write failure'); END
    `).run();
    try {
      expect((await postJson(`${loansPath}/manual`, sid, manualLoan)).status).toBe(500);
      expect(await env.DB.prepare(`
        SELECT (SELECT count(*) FROM personal_contract_loans WHERE user_id = ?1) AS loans,
               (SELECT count(*) FROM personal_reservations WHERE user_id = ?1) AS purposes,
               (SELECT count(*) FROM personal_loan_settings WHERE user_id = ?1) AS settings,
               (SELECT count(*) FROM personal_loan_principal_anchors WHERE user_id = ?1) AS anchors,
               (SELECT count(*) FROM personal_write_receipts WHERE user_id = ?1) AS receipts
      `).bind(owner).first()).toEqual({ loans: 0, purposes: 0, settings: 0, anchors: 0, receipts: 0 });
    } finally {
      await env.DB.prepare('DROP TRIGGER test_fail_manual_schedule').run();
    }
    await openLoan(sid);
  });

  it('permits one concurrent schedule update and replays the winner', async () => {
    const sid = await personalSession('loan-race');
    const { loan, schedule } = await openLoan(sid);
    const commands = [120, 130].map((principal) => ({
      requestId: `update-${principal}`, revision: schedule.revision, rows: [{ ...annual, principal }, monthly],
    }));
    const responses = await Promise.all(commands.map((command) => putSchedule(sid, loan.id, command)));
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const index = responses.findIndex((response) => response.status === 200);
    const winner = commands[index]!;
    const saved = await json<LoanObligationsResponse>(responses[index]!);
    expect(saved.revision).toBe(schedule.revision + 1);
    expect(saved.futurePrincipalExceedsOutstanding).toBe(true);
    expect(saved.rows[0]?.principal).toBe(winner.rows[0]?.principal);
    const replay = await putSchedule(sid, loan.id, winner);
    expect(replay.status).toBe(200);
    expect(await json(replay)).toEqual(saved);
    expect(await json(await getSchedule(sid, loan.id))).toEqual(saved);
  });

  it('keeps partial payment links and rejects deleting paid dues or cutting either paid component', async () => {
    const owner = 'loan-paid';
    const sid = await personalSession(owner);
    const { loan, schedule } = await openLoan(sid);
    const dueId = schedule.rows[0]!.id;
    const date = '2026-01-01';
    await env.DB.prepare(`
      INSERT INTO personal_loan_payment_allocations
        (id, user_id, loan_id, obligation_id, date, principal, interest, source, created_at, updated_at)
      VALUES ('partial-payment', ?, ?, ?, ?, 30, 10, 'other', ?, ?)
    `).bind(owner, loan.id, dueId, date, date, date).run();
    const invalidRows = [[monthly], [{ ...annual, principal: 29 }], [{ ...annual, interest: 9 }]];
    for (const [index, rows] of invalidRows.entries()) {
      const response = await putSchedule(sid, loan.id, { requestId: `invalid-${index}`, revision: schedule.revision, rows });
      expect(response.status).toBe(422);
    }
    const response = await putSchedule(sid, loan.id, {
      requestId: 'valid-edit', revision: schedule.revision, rows: [{ ...annual, principal: 60, interest: 12 }],
    });
    expect(response.status).toBe(200);
    expect((await json<LoanObligationsResponse>(response)).rows).toMatchObject([
      { ...annual, id: dueId, principal: 60, interest: 12, paidPrincipal: 30, paidInterest: 10 },
    ]);
  });

  it('flags future principal after prepayment without changing bank amounts', async () => {
    const owner = 'loan-prepaid';
    const sid = await personalSession(owner);
    const { loan, schedule } = await openLoan(sid);
    expect(schedule.futurePrincipalExceedsOutstanding).toBe(false);
    const date = '2026-12-01';
    await env.DB.prepare(`
      INSERT INTO personal_loan_payment_allocations
        (id, user_id, loan_id, date, extra_principal, source, created_at, updated_at)
      VALUES ('prepayment', ?, ?, ?, 30, 'other', ?, ?)
    `).bind(owner, loan.id, date, date, date).run();
    const response = await getSchedule(sid, loan.id);
    expect(response.status).toBe(200);
    expect(await json<LoanObligationsResponse>(response)).toEqual({
      ...schedule,
      futurePrincipalExceedsOutstanding: true,
    });
  });

  it('hides another owner’s loan schedule from reads and writes', async () => {
    const sid = await personalSession('loan-owner');
    const foreignSid = await personalSession('loan-foreign');
    const { loan } = await openLoan(sid);
    expect((await getSchedule(foreignSid, loan.id)).status).toBe(404);
    expect((await putSchedule(foreignSid, loan.id, { requestId: 'foreign', revision: 0, rows: [] })).status).toBe(404);
  });
});
