import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { personalTermDeposits } from '@cc/api-db/schema';
import { seedUser } from './helpers';

beforeEach(async () => {
  await seedUser('owner', 'Owner');
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO personal_wallets
      (id,user_id,name,currency,start_amount,start_date,is_default,created_at,updated_at)
      VALUES ('wallet','owner','Wallet','VND',0,'2026-01-01',0,'now','now')`),
    env.DB.prepare(`INSERT INTO personal_term_deposits
      (id,user_id,wallet_id,amount,rate_bps,start_date,end_date,status,deposit_tx_id,created_at,updated_at)
      VALUES ('saving','owner','wallet',1,0,'2026-01-01','2027-01-01','active','opening','now','now')`),
  ]);
});

function saving() {
  return env.DB.prepare("SELECT loan_id FROM personal_term_deposits WHERE id = 'saving'").first();
}

it('old savings have no loan', async () => {
  expect(personalTermDeposits.loanId.name).toBe('loan_id');
  expect(await saving()).toEqual({ loan_id: null });
});

it('deleting the loan keeps the saving and clears the link', async () => {
  await env.DB.prepare(`INSERT INTO personal_contract_loans
    (id,user_id,name,principal,start_date,end_date,interest_json,created_at,updated_at)
    VALUES ('loan','owner','Loan',1,'2026-01-01','2027-01-01','{}','now','now')`).run();
  await env.DB.prepare("UPDATE personal_term_deposits SET loan_id = 'loan' WHERE id = 'saving'").run();
  expect(await saving()).toEqual({ loan_id: 'loan' });
  await env.DB.prepare("DELETE FROM personal_contract_loans WHERE id = 'loan'").run();
  expect(await saving()).toEqual({ loan_id: null });
});

it('an unknown loan is refused', async () => {
  await expect(env.DB.prepare("UPDATE personal_term_deposits SET loan_id = 'missing' WHERE id = 'saving'").run())
    .rejects.toThrow(/FOREIGN KEY/);
});
