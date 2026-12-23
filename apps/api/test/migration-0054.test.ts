import { getDb } from '@cc/api-db/client';
import { vnDate, type LoanHistoryView, type LoanOverview } from '@cc/core';
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { migrateLoan } from '../src/personal/loanMigration';
import { databaseSnapshot, seedLegacyLoans } from './fixtures/loanMigration';
import { call, json, memberSid } from './helpers';
import { postJson, switchOn } from './personal-helpers';

const base = '/api/me/personal/loans';

/** Setup already applied the migration to empty tables, so run its statements again over seeded loans. */
async function runMigration() {
  const migration = env.TEST_MIGRATIONS!.find(({ name }) => name.startsWith('0054'));
  expect(migration).toBeDefined();
  await env.DB.batch(migration!.queries.map((query) => env.DB.prepare(query)));
}

type Row = Record<string, string | number | null>;

async function cutoverRows() {
  const [anchors, settings] = await env.DB.batch<Row>([
    env.DB.prepare('SELECT * FROM personal_loan_principal_anchors ORDER BY loan_id'),
    env.DB.prepare('SELECT * FROM personal_loan_settings ORDER BY loan_id'),
  ]);
  return { anchors: anchors!.results, settings: settings!.results };
}

// The fixture's "unconfigured" loan has no activity. "house" and "archived" have some.
describe('migration 0054', () => {
  beforeEach(() => seedLegacyLoans(env.DB));

  it('makes an old loan readable and editable', async () => {
    const sid = await memberSid('owner');
    await switchOn('owner');
    const path = `${base}/unconfigured`;
    const get = (suffix: string) => call(`${path}${suffix}`, { headers: { Cookie: `sid=${sid}` } });
    const edit = {
      requestId: 'edit', revision: 0, name: 'Car', monthlyTarget: 500_000,
      scheduledEndDate: '2028-01-01', confirmReview: true,
    };
    // The production failure: the edit page's reads and its save all answered 404.
    expect((await get('/history')).status).toBe(404);
    expect((await get('/readiness')).status).toBe(404);
    expect((await postJson(`${path}/manual`, sid, edit, 'PATCH')).status).toBe(404);

    await runMigration();

    expect((await get('')).status).toBe(200);
    const history = await get('/history');
    expect(history.status).toBe(200);
    expect(await json<LoanHistoryView>(history)).toMatchObject({ principal: 12_000_000, revision: 0, needsReview: true });
    const readiness = await get('/readiness');
    expect(readiness.status).toBe(200);
    expect(await json<LoanOverview>(readiness)).toMatchObject({
      outstandingPrincipal: 12_000_000, monthlyTarget: null, scheduledEndDate: '2028-01-01', obligations: [],
    });

    expect((await postJson(`${path}/manual`, sid, edit, 'PATCH')).status).toBe(200);
    expect((await postJson(`${path}/obligations`, sid, {
      requestId: 'schedule', revision: 1, rows: [{ type: 'annual', date: '2027-12-01', principal: 1_000_000, interest: 900_000 }],
    }, 'PUT')).status).toBe(200);
    expect(await json<LoanOverview>(await get('/readiness'))).toMatchObject({
      outstandingPrincipal: 12_000_000, monthlyTarget: 500_000, needsReview: false,
      obligations: [{ type: 'annual', date: '2027-12-01' }],
    });
  });

  it('writes the same rows as migrateLoan', async () => {
    const db = getDb(env);
    const today = vnDate(new Date());
    const withoutTimes = ({ anchors, settings }: Awaited<ReturnType<typeof cutoverRows>>) =>
      [...anchors, ...settings].map((row) => ({ ...row, created_at: null, updated_at: null }));
    await migrateLoan(db, 'unconfigured', today, false);
    const expected = withoutTimes(await cutoverRows());
    await env.DB.batch([
      env.DB.prepare('DELETE FROM personal_loan_settings'),
      env.DB.prepare('DELETE FROM personal_loan_principal_anchors'),
    ]);

    await runMigration();

    const rows = await cutoverRows();
    expect(withoutTimes(rows)).toEqual(expected);
    expect(rows.anchors[0]!.created_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    // The converter recognises the result as a finished cutover and leaves it alone.
    expect(await migrateLoan(db, 'unconfigured', today, false)).toMatchObject({ principal: 12_000_000 });
    expect(await cutoverRows()).toEqual(rows);
  });

  it('skips loans with activity, changes no other table and is safe to repeat', async () => {
    const before = await databaseSnapshot(env.DB, true);
    await runMigration();
    const rows = await cutoverRows();
    expect(rows.anchors.map((row) => row.loan_id)).toEqual(['unconfigured']);
    expect(rows.settings.map((row) => row.loan_id)).toEqual(['unconfigured']);
    expect(await databaseSnapshot(env.DB, true)).toEqual(before);
    await runMigration();
    expect(await cutoverRows()).toEqual(rows);
  });

  it.each([
    ['payment', "INSERT INTO personal_contract_loan_payments (id, user_id, loan_id, part, amount, date, source, created_at) VALUES ('p', 'owner', 'unconfigured', 'principal', 1, '2026-12-01', 'other', 'now')"],
    ['draw', "INSERT INTO personal_contract_loan_disbursements (id, user_id, loan_id, amount, date, created_at) VALUES ('d', 'owner', 'unconfigured', 1, '2026-12-01', 'now')"],
    ['bank figure', "INSERT INTO personal_contract_loan_figures (id, user_id, loan_id, date, principal_left, interest_due) VALUES ('f', 'owner', 'unconfigured', '2026-12-01', 1, 0)"],
  ])('skips a loan whose only activity is a %s', async (_kind, insert) => {
    await env.DB.prepare(insert).run();
    await runMigration();
    expect(await cutoverRows()).toEqual({ anchors: [], settings: [] });
  });

  it('drops an end date that has passed, which the edit form could not save', async () => {
    await env.DB.prepare("UPDATE personal_contract_loans SET end_date = '2026-02-01' WHERE id = 'unconfigured'").run();
    await runMigration();
    expect((await cutoverRows()).settings).toMatchObject([{ loan_id: 'unconfigured', scheduled_end_date: null }]);
  });
});
