import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { purgeDeletedUsers } from '../src/auth/purgeUsers';
import { call, memberSid } from './helpers';
import { switchOn } from './personal-helpers';

const date = '2026-12-01';
const owner = 'migration-owner';
const legacy = {
  purpose: 'personal_reservations',
  holding: 'personal_reservation_holdings',
  movement: 'personal_reservation_movements',
};

async function rows(table: string) {
  return (await env.DB.prepare(`SELECT * FROM ${table} ORDER BY id`).all()).results;
}

async function migrate() {
  const migration = env.TEST_MIGRATIONS!.find(({ name }) => name.startsWith('0060'))!;
  await env.DB.batch(migration.queries.map((query) => env.DB.prepare(query)));
}

beforeEach(async () => {
  await env.DB.prepare('DROP TABLE IF EXISTS personal_reservation_archive').run();
});

it('works on empty tables', async () => {
  await migrate();
  expect(await rows('personal_reservation_archive')).toEqual([]);
});

describe('migration 0060 with old reservations', () => {
  let sid: string;
  beforeEach(async () => {
    sid = await memberSid(owner);
    await switchOn(owner);
    const sql = (query: string, ...args: (string | null)[]) => env.DB.prepare(query).bind(...args);
    await env.DB.batch([
      ...['saving', 'cash'].map((id) => sql(
        `INSERT INTO personal_wallets (id,user_id,name,start_amount,start_date,created_at,updated_at)
         VALUES (?,?,?,100000,?,?,?)`, id, owner, id, date, date, date)),
      sql(`INSERT INTO personal_wallet_settings (wallet_id,user_id,kind,updated_at)
           VALUES ('saving',?,'saving',?)`, owner, date),
      sql(`INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,date,created_at,updated_at)
           VALUES ('entry',?,'cash','expense',1000,?,?,?)`, owner, date, date, date),
      ...['open', 'settled', 'other'].map((id) => sql(
        `INSERT INTO personal_contract_loans
         (id,user_id,name,principal,start_date,end_date,interest_json,created_at,updated_at,archived_at)
         VALUES (?,?,?,100000,?,'2027-06-20','{}',?,?,?)`, id, owner, id, date, date, date, id === 'settled' ? date : null)),
      ...['linked', 'paid', 'standalone'].map((id) => sql(
        'INSERT INTO personal_reservations (id,user_id,name,created_at,updated_at) VALUES (?,?,?,?,?)',
        id, owner, id, date, date)),
      sql(`INSERT INTO personal_loan_settings (loan_id,user_id,reservation_id,created_at,updated_at)
           VALUES ('open',?,'linked',?,?), ('settled',?,'paid',?,?)`, owner, date, date, owner, date, date),
      sql(`INSERT INTO personal_reservation_holdings (id,user_id,reservation_id,wallet_id,kind,created_at)
           VALUES ('cash-holding',?,'linked','cash','cash',?)`, owner, date),
      ...['eligible', 'existing', 'standalone', 'settled', 'ended', 'released'].flatMap((id) => [
        sql(`INSERT INTO personal_term_deposits
             (id,user_id,wallet_id,amount,rate_bps,start_date,end_date,deposit_tx_id,created_at,updated_at,status,loan_id)
             VALUES (?,?,'saving',1000,500,?,'2027-06-20',?,?,?,?,?)`,
          id, owner, date, `tx-${id}`, date, date, id === 'ended' ? 'matured' : 'active', id === 'existing' ? 'other' : null),
        sql(`INSERT INTO personal_reservation_holdings
             (id,user_id,reservation_id,wallet_id,kind,deposit_id,created_at,released_at)
             VALUES (?,?,?,'saving','deposit',?,?,?)`,
          id, owner, id === 'settled' ? 'paid' : id === 'standalone' ? 'standalone' : 'linked',
          id, date, id === 'released' ? date : null),
      ]),
      sql(`INSERT INTO personal_reservation_movements
           (id,user_id,reservation_id,from_holding_id,to_holding_id,kind,amount,date,created_at,
            origin_movement_id,reverses_movement_id,transaction_id) VALUES
           ('source',?,'linked',NULL,'cash-holding','contribution',1000,?,?,NULL,NULL,'entry'),
           ('moved',?,'linked','cash-holding','eligible','move',1000,?,?,'source',NULL,NULL),
           ('undo',?,'linked',NULL,NULL,'reversal',1000,?,?,NULL,'moved',NULL)`,
        owner, date, date, owner, date, date, owner, date, date),
    ]);
  });

  it('links only an active, unlinked saving still reserved for an unsettled loan', async () => {
    await migrate();
    expect((await rows('personal_term_deposits')).map(({ id, loan_id }) => [id, loan_id])).toEqual([
      ['eligible', 'open'], ['ended', null], ['existing', 'other'], ['released', null],
      ['settled', null], ['standalone', null],
    ]);
  });

  it('keeps a copy of every row and loan link', async () => {
    const expected = [];
    for (const [kind, table] of Object.entries(legacy)) {
      for (const { id, user_id, ...data } of await rows(table)) expected.push({ kind, id, user_id, data });
    }
    for (const id of ['open', 'settled']) {
      expected.push({ kind: 'loan_link', id, user_id: owner, data: { reservation_id: id === 'open' ? 'linked' : 'paid' } });
    }
    await migrate();
    const archived = (await rows('personal_reservation_archive')).map(({ row_json, ...key }) =>
      ({ ...key, data: JSON.parse(String(row_json)) }));
    expect(archived).toHaveLength(expected.length);
    expect(archived).toEqual(expect.arrayContaining(expected));
  });

  it('empties the old tables and frees the loans', async () => {
    await migrate();
    for (const table of Object.values(legacy)) expect(await rows(table)).toEqual([]);
    const settings = await env.DB.prepare('SELECT reservation_id FROM personal_loan_settings').all();
    expect(settings.results).toEqual([{ reservation_id: null }, { reservation_id: null }]);
  });

  it('leaves balances, transactions, loans and deposits alone apart from the new link', async () => {
    const snapshot = () => Promise.all([
      rows('personal_wallets'), rows('personal_transactions'), rows('personal_contract_loans'), rows('personal_term_deposits'),
    ]);
    const before = await snapshot();
    await migrate();
    expect(await snapshot()).toEqual([...before.slice(0, 3), before[3].map((row) =>
      row.id === 'eligible' ? { ...row, loan_id: 'open' } : row)]);
  });

  it('allows deleting a previously reserved entry, deposit and wallet through the API', async () => {
    await migrate();
    for (const path of ['transactions/entry', 'deposits/eligible', 'wallets/cash']) {
      const response = await call(`/api/me/personal/${path}`, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } });
      expect(response.ok, path).toBe(true);
    }
    expect(await rows('personal_transactions')).toEqual([]);
    expect(await rows('personal_term_deposits')).toHaveLength(5);
    expect(await rows('personal_wallets')).toHaveLength(1);
  });

  it('deleting the account deletes the archive', async () => {
    await migrate();
    expect((await rows('personal_reservation_archive')).length).toBeGreaterThan(0);
    await env.DB.prepare('UPDATE users SET delete_after = ? WHERE id = ?').bind(date, owner).run();
    await purgeDeletedUsers(env as unknown as Parameters<typeof purgeDeletedUsers>[0], new Date(date));
    expect(await rows('users')).toEqual([]);
    expect(await rows('personal_reservation_archive')).toEqual([]);
  });
});
