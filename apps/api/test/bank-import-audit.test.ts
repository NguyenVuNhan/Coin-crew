import { expect, it } from 'vitest';
import type { BankCheckView, CheckedUpToResponse } from '@cc/core-capture';
import { person, run } from './bank-check-helpers';
import { bank, bankLine, batch, ok, put, request, start } from './bank-import-helpers';

const entry = (id: string) =>
  run(
    `INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,category_id,date,time,note,created_at,updated_at)
     VALUES (?,'a','a:w','expense',50001,'a:cat-food','2026-08-01','12:01','Dinner','2026-08-01','2026-08-01')`,
    id,
  );

async function checked() {
  const sid = await person('a');
  const path = await start(sid);
  await entry('tx1');
  await put(sid, path, batch(bankLine()));
  await ok(bank(sid, path + '/decide', { action: 'wallet', last4: '1234', walletId: 'a:w' }));
  const marks = async (who = sid) => (await ok<CheckedUpToResponse>(request(who, 'imports/bank/checked-up-to'))).marks;
  return { sid, path, marks };
}

it('gives the newest mark of each wallet, only to its owner, and drops it with the check', async () => {
  const { sid, path, marks } = await checked();
  const found = await marks();
  expect(found).toEqual([{ walletId: 'a:w', at: expect.stringMatching(/^2026-08-01T/) }]);
  expect(await marks(await person('b'))).toEqual([]);
  await run('UPDATE personal_import_details SET lines_removed_at=?', new Date().toISOString());
  await run('DELETE FROM personal_bank_lines');
  expect(await marks()).toEqual(found);
  expect((await bank(sid, path + '/check', undefined, 'DELETE')).status).toBe(204);
  expect(await marks()).toEqual([]);
});

it('after removal lists the entries that still exist, as they are now and without bank words', async () => {
  const { sid, path } = await checked();
  const importId = path.slice(1);
  await run(
    `INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,status,transaction_id,meta,created_on)
     VALUES ('i1','a','capture','r1','2026-08-01','confirmed','tx1','{"bankWords":"CT tu SECRET"}','2026-08-01')`,
  );
  await run(`INSERT INTO personal_import_items (import_id,user_id,item_id,ref_key) VALUES (?,'a','i1','r1')`, importId);
  expect((await ok<BankCheckView>(bank(sid, path))).entries).toBeUndefined();
  await run("UPDATE personal_transactions SET note='Changed' WHERE id='tx1'");
  await run('UPDATE personal_import_details SET lines_removed_at=?', new Date().toISOString());
  const view = await ok<BankCheckView>(bank(sid, path));
  expect(view.entries).toEqual([
    { transactionId: 'tx1', date: '2026-08-01', time: '12:01', amount: 50001, currency: 'VND', direction: 'out', title: 'Changed' },
  ]);
  expect(JSON.stringify(view)).not.toContain('SECRET');
  await run("DELETE FROM personal_transactions WHERE id='tx1'");
  expect((await ok<BankCheckView>(bank(sid, path))).entries).toEqual([]);
});
