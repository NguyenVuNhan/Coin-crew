import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { personalDepositLoans } from '@cc/api-db/schema';
import { purgeDeletedUsers } from '../src/auth/purgeUsers';
import { seedUser } from './helpers';

beforeEach(async () => {
  await seedUser('owner', 'Owner');
  await seedUser('other', 'Other');
  await env.DB.batch([
    ...['first', 'second', 'foreign'].map((id) => env.DB.prepare(`INSERT INTO personal_contract_loans
      (id,user_id,name,principal,start_date,end_date,interest_json,created_at,updated_at)
      VALUES (?,?,?,100,'2026-01-01','2027-01-01','{}','now','now')`).bind(id, id === 'foreign' ? 'other' : 'owner', id)),
    ...['owner', 'other'].flatMap((user) => [
      env.DB.prepare(`INSERT INTO personal_wallets (id,user_id,name,start_amount,start_date,created_at,updated_at)
        VALUES (?,?,'Wallet',0,'2026-01-01','now','now')`).bind(user, user),
      env.DB.prepare(`INSERT INTO personal_term_deposits
        (id,user_id,wallet_id,amount,rate_bps,start_date,end_date,status,deposit_tx_id,loan_id,created_at,updated_at)
        VALUES (?,?,?,100,0,'2026-01-01','2027-01-01','active',?,?,'now','now')`)
        .bind(user, user, user, user, user === 'owner' ? 'first' : null),
    ]),
  ]);
});

function link(loan: string, order = 0, typed: number | null = null, deposit = 'owner') {
  return env.DB.prepare(`INSERT INTO personal_deposit_loans
    (user_id,deposit_id,loan_id,sort_order,typed_amount,created_at) VALUES ('owner',?,?,?,?,'now')`)
    .bind(deposit, loan, order, typed).run();
}

async function links() {
  return (await env.DB.prepare('SELECT loan_id FROM personal_deposit_loans ORDER BY sort_order').all()).results;
}

it('adds the table without changing or backfilling existing savings', async () => {
  await env.DB.prepare('DROP TABLE IF EXISTS personal_deposit_loans').run();
  await env.DB.prepare('DROP INDEX IF EXISTS personal_term_deposits_owner_id_uq').run();
  const savings = async () => (await env.DB.prepare('SELECT * FROM personal_term_deposits ORDER BY id').all()).results;
  const before = await savings();
  const migration = env.TEST_MIGRATIONS!.find(({ name }) => name.startsWith('0061'))!;
  await env.DB.batch(migration.queries.map((query) => env.DB.prepare(query)));
  expect(await savings()).toEqual(before);
  expect(await links()).toEqual([]);
  expect(personalDepositLoans.finalAmount.name).toBe('final_amount');
});

it('refuses another user’s loan or saving', async () => {
  await expect(link('foreign')).rejects.toThrow(/FOREIGN KEY/);
  await expect(link('first', 0, null, 'other')).rejects.toThrow(/FOREIGN KEY/);
});

it('requires positive whole typed amounts and positions below ten', async () => {
  await expect(link('first', 0, 0)).rejects.toThrow(/CHECK/);
  await expect(link('first', 0, 1.5)).rejects.toThrow(/CHECK/);
  await expect(link('first', 10)).rejects.toThrow(/CHECK/);
});

it('refuses duplicate loans even at different positions', async () => {
  await link('first', 0, 50);
  await expect(link('first', 1, 50)).rejects.toThrow(/UNIQUE/);
});

async function share() {
  await link('first');
  await link('second', 1);
  expect(await links()).toEqual([{ loan_id: 'first' }, { loan_id: 'second' }]);
}

it('removes all links when the saving is deleted', async () => {
  await share();
  await env.DB.prepare("DELETE FROM personal_term_deposits WHERE id = 'owner'").run();
  expect(await links()).toEqual([]);
});

it('deleting the first loan clears loan_id and preserves the other link', async () => {
  await share();
  await env.DB.prepare("DELETE FROM personal_contract_loans WHERE id = 'first'").run();
  expect(await links()).toEqual([{ loan_id: 'second' }]);
  expect(await env.DB.prepare("SELECT loan_id FROM personal_term_deposits WHERE id = 'owner'").first())
    .toEqual({ loan_id: null });
});

it('purges all links on account deletion', async () => {
  await share();
  await env.DB.prepare("UPDATE users SET delete_after = '2026-12-01' WHERE id = 'owner'").run();
  await purgeDeletedUsers(env as unknown as Parameters<typeof purgeDeletedUsers>[0], new Date('2026-12-01'));
  expect(await links()).toEqual([]);
});
