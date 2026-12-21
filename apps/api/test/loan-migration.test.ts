import { getDb } from '@cc/api-db/client';
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLoanHistory, loanHistoryView } from '../src/personal/loanHistory';
import { migrateLoan } from '../src/personal/loanMigration';
import { AS_OF, legacySnapshot, seedLegacyLoans } from './fixtures/loanMigration';
import { call, json, memberSid } from './helpers';
import { postJson, switchOn } from './personal-helpers';

const db = getDb(env);
const loansPath = '/api/me/personal/loans';

async function ownerSession() {
  const sid = await memberSid('owner');
  await switchOn('owner');
  return { sid, headers: { Cookie: `sid=${sid}` } };
}

async function cutoverRows() {
  const [anchors, settings] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM personal_loan_principal_anchors ORDER BY loan_id'),
    env.DB.prepare('SELECT * FROM personal_loan_settings ORDER BY loan_id'),
  ]);
  return { anchors: anchors!.results, settings: settings!.results };
}

async function financialSnapshot() {
  const { untouched, ...summary } = await legacySnapshot(env.DB);
  const ledger = Object.fromEntries(Object.entries(untouched).filter(([table]) => table.startsWith('personal_')));
  return { history: await cutoverRows(), ledger, summary };
}

describe('loan cutover on isolated D1', () => {
  beforeEach(() => seedLegacyLoans(env.DB));
  afterEach(() => vi.useRealTimers());

  it.each(['migrated', 'manual', 'partial'])('protects %s loans from stale contract writes', async (kind) => {
    const { sid, headers } = await ownerSession();
    let id = 'house';
    if (kind === 'manual') {
      const response = await postJson(`${loansPath}/manual`, sid, {
        requestId: 'open-manual', name: 'Manual', openingDate: AS_OF,
        openingPrincipal: 30_000_000, monthlyTarget: 0, rows: [],
      });
      expect(response.status).toBe(201);
      id = (await json<{ loan: { id: string } }>(response)).loan.id;
    } else {
      await migrateLoan(db, id, AS_OF, false);
      if (kind === 'partial') {
        await env.DB.prepare("DELETE FROM personal_loan_settings WHERE loan_id = 'house'").run();
      }
    }
    const before = await financialSnapshot();
    const path = `${loansPath}/${id}`;
    const terms = {
      name: 'Old terms', lender: 'Bank', principal: 800_000_000, startDate: '2026-01-01',
      endDate: '2030-01-01', paidBy: 'other', archived: true, principalMode: 'free',
      interest: { kind: 'monthly', day: 20 }, rates: [{ fromDate: '2026-01-01', partAMicro: 0, partBMicro: 0 }],
    };
    expect((await postJson(path, sid, terms, 'PUT')).status).toBe(409);
    expect((await postJson(`${path}/rates`, sid, terms.rates[0])).status).toBe(409);
    expect((await call(path, { method: 'DELETE', headers })).status).toBe(409);
    for (const [suffix, payload] of [
      ['payments', { date: AS_OF, part: 'principal', amount: 10, source: 'other' }],
      ['disbursements', { date: AS_OF, amount: 10, walletId: 'cash' }],
      ['figures', { date: AS_OF, principalLeft: 10 }],
    ] as const) {
      expect((await postJson(`${path}/${suffix}`, sid, payload)).status).toBe(kind === 'partial' ? 409 : 422);
    }
    for (const suffix of ['payments/payment-first-partial', 'disbursements/disbursement-draw', 'figures/bank-figure']) {
      expect((await postJson(`${path}/${suffix}`, sid, {}, 'DELETE')).status).toBe(kind === 'partial' ? 409 : 422);
    }
    expect(await financialSnapshot()).toEqual(before);
  });

  it('includes migration review reasons and affected plans in the owner history response', async () => {
    const dry = await migrateLoan(db, 'house', AS_OF, true);
    await migrateLoan(db, 'house', AS_OF, false);
    const { headers } = await ownerSession();
    const response = await call(`${loansPath}/house/history`, { headers });
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({
      reviewReasons: dry.reviewReasons, affectedPlanIds: ['monthly-plan'],
    });
  });

  it('repeats cutover without replaying historical payments', async () => {
    const before = await legacySnapshot(env.DB);
    const dry = await migrateLoan(db, 'house', AS_OF, true);
    expect(dry).toMatchObject({
      userId: 'owner', cutoverDate: AS_OF, principal: 588_000_000,
      linkedPaymentCount: 5, affectedPlanIds: ['monthly-plan'],
      figureConflict: { date: AS_OF, app: 585_000_000, bank: 588_000_000 },
    });
    expect(await cutoverRows()).toEqual({ anchors: [], settings: [] });

    expect(await migrateLoan(db, 'house', AS_OF, false)).toEqual(dry);
    const interrupted = await cutoverRows();
    expect(interrupted.anchors).toHaveLength(1);
    expect(await migrateLoan(db, 'house', '2026-12-24', false)).toEqual(dry);
    expect(await cutoverRows()).toEqual(interrupted);
    const other = await migrateLoan(db, 'archived', AS_OF, false);
    expect(other).toMatchObject({ userId: 'other', principal: 0, linkedPaymentCount: 0 });
    const afterFirstRun = await cutoverRows();
    expect(afterFirstRun.anchors).toMatchObject([
      { loan_id: 'archived', principal: 0, kind: 'cutover' },
      { loan_id: 'house', principal: 588_000_000, kind: 'cutover' },
    ]);
    expect(afterFirstRun.settings).toMatchObject([
      { loan_id: 'archived', monthly_target: null, reservation_id: null, needs_review: 1 },
      { loan_id: 'house', monthly_target: null, reservation_id: null, needs_review: 1 },
    ]);
    expect(await migrateLoan(db, 'house', '2026-12-24', false)).toEqual(dry);
    expect(await migrateLoan(db, 'archived', '2026-12-24', false)).toEqual(other);
    expect(await cutoverRows()).toEqual(afterFirstRun);
    expect(await legacySnapshot(env.DB)).toEqual(before);
  });

  it('reads legacy payments and draws once, including movements and a bank figure after cutover', async () => {
    await migrateLoan(db, 'house', AS_OF, false);
    const history = (await loadLoanHistory(db, 'owner', 'house'))!;
    expect([AS_OF, '2026-12-22', '2026-12-24'].map((date) => loanHistoryView(history, date).principal))
      .toEqual([588_000_000, 589_000_000, 587_000_000]);
    const view = loanHistoryView(history, AS_OF);
    expect(view.payments).toHaveLength(5);
    expect(view.payments).toEqual(expect.arrayContaining([
      expect.objectContaining({ transactionId: 'split-principal', extraPrincipal: 5_000_000 }),
      expect.objectContaining({ transactionId: 'split-interest', interest: 3_000_000 }),
      expect.objectContaining({ transactionId: 'fee', fee: 1_000_000 }),
    ]));
    expect(view.draws.map(({ transactionId }) => transactionId)).toEqual(['later-draw', 'draw']);
    expect(await loadLoanHistory(db, 'other', 'house')).toBeNull();
    await migrateLoan(db, 'archived', AS_OF, false);
    const archived = (await loadLoanHistory(db, 'other', 'archived'))!;
    expect(archived.loan.archivedAt).not.toBeNull();
    expect(loanHistoryView(archived, AS_OF).payments).toMatchObject([
      { id: 'third-party-payment', source: 'other', transactionId: null, extraPrincipal: 50_000_000 },
    ]);
  });

  it('replays the original principal and legacy movements before the first bank figure', async () => {
    await migrateLoan(db, 'house', AS_OF, false);
    const history = (await loadLoanHistory(db, 'owner', 'house'))!;
    expect(['2026-01-01', '2026-11-20', '2026-12-19'].map((date) => loanHistoryView(history, date).principal))
      .toEqual([600_000_000, 570_000_000, 590_000_000]);
  });

  it('preserves a draw after a legacy principal payment that exhausted the balance', async () => {
    await env.DB.prepare("UPDATE personal_transactions SET amount = 650000000 WHERE id = 'first-partial'").run();
    await migrateLoan(db, 'house', AS_OF, false);
    const history = (await loadLoanHistory(db, 'owner', 'house'))!;
    expect(loanHistoryView(history, '2026-12-19').principal).toBe(20_000_000);
  });

  it('uses the same post-cutover principal in history and schedule warnings', async () => {
    await migrateLoan(db, 'house', AS_OF, false);
    const { sid, headers } = await ownerSession();
    const path = `${loansPath}/house/obligations`;
    vi.useFakeTimers({ toFake: ['Date'] });
    for (const [revision, date, principal, due] of [
      [0, '2026-12-22', 589_000_000, 590_000_000],
      [1, '2026-12-24', 587_000_000, 588_000_000],
    ] as const) {
      vi.setSystemTime(new Date(`${date}T08:00:00Z`));
      const history = await call(`${loansPath}/house/history`, { headers });
      expect(history.status).toBe(200);
      expect(await json(history)).toMatchObject({ principal });
      const edited = await postJson(path, sid, {
        requestId: `schedule-${revision}`, revision,
        rows: [{ type: 'annual', date: '2027-01-20', principal: due, interest: 0 }],
      }, 'PUT');
      expect(edited.status).toBe(200);
      expect(await json(edited)).toMatchObject({ futurePrincipalExceedsOutstanding: true });
      const schedule = await call(path, { headers });
      expect(schedule.status).toBe(200);
      expect(await json(schedule)).toMatchObject({ futurePrincipalExceedsOutstanding: true });
    }
  });

  it('rejects drift in a completed baseline in dry runs and writes', async () => {
    await migrateLoan(db, 'house', AS_OF, false);
    await env.DB.prepare("UPDATE personal_loan_principal_anchors SET principal = 1 WHERE loan_id = 'house'").run();
    const before = await cutoverRows();
    for (const dryRun of [true, false]) {
      await expect(migrateLoan(db, 'house', '2026-12-24', dryRun))
        .rejects.toThrow('Completed cutover baseline differs from legacy principal');
    }
    expect(await cutoverRows()).toEqual(before);
  });

  it('respects an owner-confirmed correction when historical records change after cutover', async () => {
    await migrateLoan(db, 'house', AS_OF, false);
    const { sid } = await ownerSession();
    const corrected = await postJson(`${loansPath}/house/figures`, sid, {
      requestId: 'correct-cutover', revision: 0, date: AS_OF, principalLeft: 586_000_000,
    });
    expect(corrected.status).toBe(201);
    await env.DB.prepare("DELETE FROM personal_contract_loan_figures WHERE id = 'bank-figure'").run();
    const before = await cutoverRows();
    for (const dryRun of [true, false]) {
      expect(await migrateLoan(db, 'house', '2026-12-24', dryRun))
        .toMatchObject({ cutoverDate: AS_OF, principal: 586_000_000 });
    }
    expect(await cutoverRows()).toEqual(before);
  });

  it('returns history-backed principal and no estimated schedule for migrated loans without rates', async () => {
    await migrateLoan(db, 'house', AS_OF, false);
    await migrateLoan(db, 'unconfigured', AS_OF, false);
    const { headers } = await ownerSession();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T08:00:00Z'));
    const list = await call(loansPath, { headers });
    expect(list.status).toBe(200);
    expect(await json(list)).toMatchObject({ loans: expect.arrayContaining([
      expect.objectContaining({ id: 'unconfigured', state: expect.objectContaining({ principalLeft: 12_000_000 }) }),
      expect.objectContaining({ id: 'house', state: expect.objectContaining({ principalLeft: 587_000_000 }) }),
    ]) });
    const detail = await call(`${loansPath}/unconfigured`, { headers });
    expect(detail.status).toBe(200);
    expect(await json(detail)).toMatchObject({ loan: {
      id: 'unconfigured', state: { principalLeft: 12_000_000 }, upcoming: [], schedule: [], endLump: null,
    } });
  });

  it('resumes from either half of a partial cutover at the original date', async () => {
    const expected = await migrateLoan(db, 'house', AS_OF, false);
    const complete = await cutoverRows();
    await env.DB.prepare("DELETE FROM personal_loan_settings WHERE loan_id = 'house'").run();
    expect(await migrateLoan(db, 'house', '2026-12-24', false)).toEqual(expected);
    expect(await cutoverRows()).toEqual(complete);
    await env.DB.prepare("DELETE FROM personal_loan_principal_anchors WHERE loan_id = 'house'").run();
    expect(await migrateLoan(db, 'house', '2026-12-24', false)).toEqual(expected);
    expect(await cutoverRows()).toEqual(complete);
  });

  it('rejects a conflicting partial baseline in dry runs and writes', async () => {
    await migrateLoan(db, 'house', AS_OF, false);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM personal_loan_settings WHERE loan_id = 'house'"),
      env.DB.prepare("UPDATE personal_loan_principal_anchors SET principal = 1 WHERE loan_id = 'house'"),
    ]);
    const before = await cutoverRows();
    for (const dryRun of [true, false]) {
      await expect(migrateLoan(db, 'house', AS_OF, dryRun))
        .rejects.toThrow('Partial cutover baseline differs from legacy principal');
    }
    expect(await cutoverRows()).toEqual(before);
  });

  it('keeps the first baseline when retries overlap with different cutover dates', async () => {
    const results = await Promise.all([
      migrateLoan(db, 'house', AS_OF, false),
      migrateLoan(db, 'house', '2026-12-24', false),
    ]);
    expect(results[0]).toEqual(results[1]);
    const { anchors, settings } = await cutoverRows();
    expect(anchors).toHaveLength(1);
    expect(settings).toHaveLength(1);
    expect(anchors[0]).toMatchObject({ date: results[0].cutoverDate });
    expect(settings[0]).toMatchObject({ cutover_date: results[0].cutoverDate });
  });

  it('flags missing legacy inputs without inferring confirmed terms', async () => {
    const result = await migrateLoan(db, 'unconfigured', AS_OF, false);
    expect(result.principal).toBe(12_000_000);
    expect(result.reviewReasons).toEqual(expect.arrayContaining([
      'missing-legacy-estimate', 'confirm-schedule', 'confirm-monthly-target', 'confirm-reservations',
    ]));
    expect(await legacySnapshot(env.DB)).toMatchObject({ untouched: {
      personal_loan_obligations: [], personal_loan_payment_allocations: [],
      personal_reservations: [], personal_reservation_holdings: [],
    } });
  });

  it('rolls back both half-writes if persisting settings fails', async () => {
    const before = await legacySnapshot(env.DB);
    await env.DB.prepare(`CREATE TRIGGER refuse_migration_settings BEFORE INSERT ON personal_loan_settings
      BEGIN SELECT RAISE(ABORT, 'settings write failed'); END`).run();
    try {
      await expect(migrateLoan(db, 'house', AS_OF, false)).rejects.toThrow();
      const afterRollback = await legacySnapshot(env.DB);
      expect(afterRollback).toEqual(before);
      expect(await cutoverRows()).toEqual({ anchors: [], settings: [] });
    } finally {
      await env.DB.prepare('DROP TRIGGER refuse_migration_settings').run();
    }
  });
});
