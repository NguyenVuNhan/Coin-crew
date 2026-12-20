import { getDb } from '@cc/api-db/client';
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadLoanHistory, loanHistoryView } from '../src/personal/loanHistory';
import { migrateLoan } from '../src/personal/loanMigration';
import { AS_OF, legacySnapshot, seedLegacyLoans } from './fixtures/loanMigration';

const db = getDb(env);

async function cutoverRows() {
  const [anchors, settings] = await env.DB.batch([
    env.DB.prepare('SELECT * FROM personal_loan_principal_anchors ORDER BY loan_id'),
    env.DB.prepare('SELECT * FROM personal_loan_settings ORDER BY loan_id'),
  ]);
  return { anchors: anchors!.results, settings: settings!.results };
}

describe('loan cutover on isolated D1', () => {
  beforeEach(() => seedLegacyLoans(env.DB));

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
