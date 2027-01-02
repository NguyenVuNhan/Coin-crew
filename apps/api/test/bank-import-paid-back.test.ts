import { loadGroupRows } from '../src/personal/groupShares';
import { getDb } from '@cc/api-db/client';
import { loadPersonItems } from '../src/me/balances';
import { env } from 'cloudflare:test';
import { expect, it, vi } from 'vitest';
import { sha256Hex } from '@cc/api-util/ids';
import type { Env } from '@cc/api-db/env';
import type { BankCheckView, ImportDetailView, ImportGroupPayment } from '@cc/core-capture';
import { finishLeftChecks } from '../src/personal/bankImports';
import { all, count, person, run } from './bank-check-helpers';
import { bank, bankLine, batch, budget, ok, put, request, start } from './bank-import-helpers';
import { call, memberSid } from './helpers';

const NOW = '2026-07-20T00:00:00.000Z';
const income = (amount = 240000) => ({ ...bankLine(), direction: 'in' as const, amount });

/** A group where `a` is owed `owed` by Minh (or owes it, when `reverse`). */
async function group(id: string, name: string, owed: number, reverse = false) {
  await run(
    `INSERT INTO trips (id,name,preset,currency,fewest_transfers,organiser_user_id,group_token,view_token,version,created_at)
     VALUES (?,?,'trip','VND',1,'a',?,?,0,?)`,
    id, name, 'g-' + id, 'v-' + id, NOW,
  );
  for (const [i, [pid, who, userId]] of [[id + '-a', 'Owen', 'a'], [id + '-m', 'Minh', 'm']].entries()) {
    await run(
      `INSERT INTO participants (id,trip_id,name,normalized_name,user_id,status,sort_order,created_at)
       VALUES (?,?,?,?,?,'active',?,?)`,
      pid, id, who, who!.toLowerCase(), userId, i, NOW,
    );
  }
  const payer = id + (reverse ? '-m' : '-a');
  await run(
    `INSERT INTO transactions (id,root_id,parent_id,is_latest,trip_id,type,description,amount,currency,spent_on,payer_id,split_mode,status,created_by_participant_id,created_at,updated_at)
     VALUES (?,?,NULL,1,?,'expense','x',?,'VND','2026-07-10',?,'equal','approved',?,?,?)`,
    id + '-e', id + '-e', id, owed * 2, payer, payer, NOW, NOW,
  );
  for (const p of [id + '-a', id + '-m']) {
    await run('INSERT INTO transaction_shares (transaction_id,participant_id,input_value,amount) VALUES (?,?,1,?)', id + '-e', p, owed);
  }
}

async function setup(groups: [string, number][] = [['Badminton', 240000]], amount = 240000) {
  const sid = await person('a');
  await memberSid('m', 'Minh');
  for (const [i, [name, owed]] of groups.entries()) await group('t' + i, name, owed);
  await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
  const path = await start(sid);
  const view = await ok<BankCheckView>(put(sid, path, batch(income(amount))));
  return { sid, path, lineId: view.lines[0]!.id };
}
const pay = (sid: string, path: string, lineId: string, tripId: string | null = 't0') =>
  bank(sid, path + '/paid-back', { lineId, personKey: 'u:m', tripId });
/** Over several groups a first call may only build the group totals: 409 TRY_AGAIN, as when settling. */
async function paid(...args: Parameters<typeof pay>) {
  let res = await pay(...args);
  if (res.status === 409 && (await res.clone().text()).includes('TRY_AGAIN')) res = await pay(...args);
  return (await ok<{ payments: ImportGroupPayment[] }>(Promise.resolve(res))).payments;
}
const payments = () =>
  all<{ id: string; trip_id: string; amount: number; status: string; spent_on: string }>(
    "SELECT id, trip_id, amount, status, spent_on FROM transactions WHERE type='payment' ORDER BY trip_id",
  );
const read = async (sid: string, path: string) => (await ok<BankCheckView>(bank(sid, path))).lines[0]!;
const leave = (sid: string, path: string) => ok<{ moved: number }>(bank(sid, path + '/leave', undefined, 'POST'));
const revise = async (sid: string, tripId: string, paymentId: string) => {
  const res = await call(`/api/trips/${tripId}/payments/${paymentId}/revise`, {
    method: 'POST',
    headers: { Cookie: 'sid=' + sid, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'not_arrived' }),
  });
  expect(res.status).toBe(204);
};
const detail = (sid: string, path: string) => ok<ImportDetailView>(request(sid, 'imports' + path));
const two: [string, number][] = [['Badminton', 140000], ['Dinner', 100000]];
const items = () => all('SELECT status FROM personal_planned_items');

it('paid back: records a confirmed payment on the bank\'s date and no income', async () => {
  const { sid, path, lineId } = await setup();
  const result = await budget('paid back', () => paid(sid, path, lineId));
  const [row] = await payments();
  expect(row).toMatchObject({ trip_id: 't0', amount: 240000, status: 'confirmed', spent_on: '2026-08-01' });
  expect(result).toEqual([
    { tripId: 't0', paymentId: row!.id, personName: 'Minh', amount: 240000, open: true, tripName: 'Badminton' },
  ]);
  expect((await detail(sid, path)).groupPayments).toEqual(result);
  expect(await count('personal_transactions')).toBe(0);
  expect(await count('personal_planned_items')).toBe(0);
  expect(await read(sid, path)).toMatchObject({ state: 'matched', added: true, match: { kind: 'group_payment', id: row!.id } });
});

it('paid back: a double tap records once; an already cleared debt gives 409', async () => {
  const { sid, path, lineId } = await setup();
  const answers = await Promise.all([pay(sid, path, lineId), pay(sid, path, lineId)]);
  expect(answers.map((a) => a.status)).toContain(200);
  expect(answers.every((a) => a.status === 200 || a.status === 409)).toBe(true);
  expect(await paid(sid, path, lineId)).toHaveLength(1);
  expect(await payments()).toHaveLength(1);
  expect(await count('personal_import_group_payments')).toBe(1);
  const next = await start(sid);
  const other = await ok<BankCheckView>(put(sid, next, batch({ ...income(), ...{ refKey: bankLine(9).refKey } })));
  expect((await pay(sid, next, other.lines[0]!.id)).status).toBe(409);
  expect(await payments()).toHaveLength(1);
});

it.each([
  ['a person not in the group', async () => run("UPDATE participants SET status='merged', user_id=NULL WHERE id='t0-m'"), 404],
  ['an archived group', async () => run("UPDATE trips SET archived_at='2026-08-02'"), 409],
  ['a future date', async () => run("UPDATE personal_bank_lines SET date='2099-01-01'"), 422],
  ['money out', async () => run("UPDATE personal_bank_lines SET direction='out'"), 422],
  ['an open doubt', async () => run(`UPDATE personal_bank_lines SET doubts='["amount"]'`), 422],
] as const)('paid back: refuses %s and writes nothing', async (_name, change, status) => {
  const { sid, path, lineId } = await setup();
  await leave(sid, path);
  const before = await items();
  await change();
  expect((await pay(sid, path, lineId)).status).toBe(status);
  expect(await payments()).toEqual([]);
  expect(await items()).toEqual(before);
});

it('paid back: refuses a person whose items run both ways, over several groups', async () => {
  const { sid, path, lineId } = await setup([['Badminton', 300000]]);
  await group('t1', 'Dinner', 60000, true);
  expect((await pay(sid, path, lineId, null)).status).toBe(409);
  expect(await payments()).toEqual([]);
});

it('paid back over two groups records two payments, both listed in the import and the line settled', async () => {
  const { sid, path, lineId } = await setup(two);
  await leave(sid, path);
  const first = await pay(sid, path, lineId, null);
  expect([first.status, await first.text()]).toEqual([409, expect.stringContaining('TRY_AGAIN')]);
  expect(await count('personal_planned_items')).toBe(1);
  const result = (
    await budget('paid back twice', () => ok<{ payments: ImportGroupPayment[] }>(pay(sid, path, lineId, null)))
  ).payments;
  expect(result.map((p) => [p.tripName, p.amount, p.open]).sort()).toEqual([
    ['Badminton', 140000, true],
    ['Dinner', 100000, true],
  ]);
  expect((await detail(sid, path)).groupPayments).toHaveLength(2);
  expect(await paid(sid, path, lineId, null)).toHaveLength(2);
  expect(await read(sid, path)).toMatchObject({ state: 'matched', match: null, options: [] });
  expect(await leave(sid, path)).toEqual({ moved: 0 });
  const save = { rows: [{ lineId, walletId: 'a:w', categoryId: null, toUpdate: false }] };
  expect((await bank(sid, path + '/save', save)).status).toBe(409);
  const next = await start(sid);
  const again = await ok<BankCheckView>(put(sid, next, batch(income())));
  expect(again.lines[0]).toMatchObject({ state: 'matched' });
  await run("UPDATE personal_import_details SET updated_at='2026-08-01', left_at=NULL");
  await finishLeftChecks({ ...env, PICTURE_IMPORT_USERS: '*' } as Env, new Date());
  expect(await count('personal_planned_items')).toBe(0);
});

it('not_arrived through the existing route brings the debt back exactly, and unsettles the line', async () => {
  const { sid, path, lineId } = await setup(two);
  const result = await paid(sid, path, lineId, null);
  await revise(sid, result[0]!.tripId, result[0]!.paymentId);
  expect(await read(sid, path)).toMatchObject({ state: 'unsure', added: false });
  expect(await leave(sid, path)).toEqual({ moved: 0 });
  await revise(sid, result[1]!.tripId, result[1]!.paymentId);
  expect((await detail(sid, path)).groupPayments?.map((p) => p.open)).toEqual([false, false]);
  expect((await read(sid, path)).state).toBe('missing');
  const next = await start(sid);
  const view = await ok<BankCheckView>(put(sid, next, batch(income())));
  expect(view.lines[0]?.state).toBe('missing');
  expect(await paid(sid, next, view.lines[0]!.id, null)).toHaveLength(2);
  expect(await read(sid, next)).toMatchObject({ state: 'matched', added: true });
  expect(await read(sid, path)).toMatchObject({ state: 'matched', added: false });
});

it('recorded payments do not match another bank line', async () => {
  const { sid, path, lineId } = await setup();
  await paid(sid, path, lineId);
  const view = await ok<BankCheckView>(
    put(sid, await start(sid), batch({ ...income(), refKey: bankLine(9).refKey })),
  );
  expect(view.lines[0]).toMatchObject({ state: 'missing', match: null });
});

it('leaves the group name empty when the group is no longer readable', async () => {
  const { sid, path, lineId } = await setup();
  await paid(sid, path, lineId);
  await run("UPDATE trips SET delete_after='2099-01-01'");
  expect((await detail(sid, path)).groupPayments).toMatchObject([{ tripName: '' }]);
});

it('paid back on a left line deletes its waiting item and keeps the reference free', async () => {
  const { sid, path, lineId } = await setup();
  await leave(sid, path);
  expect(await count('personal_planned_items')).toBe(1);
  await paid(sid, path, lineId);
  expect(await count('personal_planned_items')).toBe(0);
  expect(await count('personal_import_items')).toBe(0);
  expect((await read(sid, path)).state).toBe('matched');
});

it('paid back: the item confirmed meanwhile gives 409 and no payment', async () => {
  const { sid, path, lineId } = await setup();
  await leave(sid, path);
  const write = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
    spy.mockRestore();
    await run("UPDATE personal_planned_items SET status='confirmed'");
    return write(statements);
  });
  expect((await pay(sid, path, lineId)).status).toBe(409);
  expect(await payments()).toEqual([]);
  expect(await count('personal_planned_items')).toBe(1);
  expect(await count('personal_import_items')).toBe(1);
});

it('paid back: when the payment fails after the item is gone, the line is missing again', async () => {
  const { sid, path, lineId } = await setup();
  await leave(sid, path);
  await run(`CREATE TRIGGER no_payment BEFORE INSERT ON transactions WHEN NEW.type='payment'
    BEGIN SELECT RAISE(ABORT, 'no'); END`);
  expect((await pay(sid, path, lineId)).status).toBe(500);
  await run('DROP TRIGGER no_payment');
  expect(await count('personal_planned_items')).toBe(0);
  expect((await read(sid, path)).state).toBe('missing');
  expect(await paid(sid, path, lineId)).toHaveLength(1);
});

it('paid back: another match gives 409', async () => {
  const { sid, path, lineId } = await setup();
  await run(`INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,category_id,date,time,created_at,updated_at)
    VALUES ('tx','a','a:w','income',240000,'a:cat-other-income','2026-08-01','12:00','2026-08-01','2026-08-01')`);
  expect((await pay(sid, path, lineId)).status).toBe(409);
  expect(await payments()).toEqual([]);
});

it.each(['one', 'several'])('records again in the same check after taking back %s group payment(s)', async (kind) => {
  const { sid, path, lineId } = await setup(kind === 'one' ? undefined : two);
  const submit = () => paid(sid, path, lineId, kind === 'one' ? 't0' : null);
  const first = await submit();
  for (const p of first) await revise(sid, p.tripId, p.paymentId);
  const second = await submit();
  expect(second).toHaveLength(first.length);
  expect(second.every((p) => p.open && !first.some((old) => old.paymentId === p.paymentId))).toBe(true);
  expect(await submit()).toEqual(second);
  expect((await read(sid, path)).state).toBe('matched');
  expect((await detail(sid, path)).groupPayments).toHaveLength(2 * first.length);
});

it('paid back removes a dismissed item so it cannot be restored as income', async () => {
  const { sid, path, lineId } = await setup();
  await leave(sid, path);
  await run("UPDATE personal_planned_items SET status='dismissed'");
  expect(await paid(sid, path, lineId)).toHaveLength(1);
  expect(await items()).toEqual([]);
  expect(await count('personal_import_items')).toBe(0);
});

it('a client-supplied payment key cannot substitute an unrelated payment', async () => {
  const { sid, path, lineId } = await setup();
  await group('unrelated', 'Dinner', 100);
  await run("UPDATE transactions SET type='payment', to_id='unrelated-m', status='confirmed' WHERE trip_id='unrelated'");
  await run("UPDATE participants SET user_id=NULL WHERE trip_id='unrelated'");
  const key = await sha256Hex(path.slice(1) + ':' + income().refKey);
  await run("INSERT INTO payment_keys VALUES (?, 'unrelated', 'unrelated-e', ?)", key, NOW);
  expect(await paid(sid, path, lineId)).toMatchObject([{ tripId: 't0', amount: 240000 }]);
});

it('undo shows the revised amount and the line needs review', async () => {
  const { sid, path, lineId } = await setup();
  await paid(sid, path, lineId);
  await run("UPDATE transactions SET amount_confirmed=120000 WHERE type='payment'");
  expect((await detail(sid, path)).groupPayments).toMatchObject([{ amount: 120000, open: true }]);
  expect(await read(sid, path)).toMatchObject({ state: 'unsure', added: false });
});

it('one selected group among three cold groups stays within budget', async () => {
  const { sid, path, lineId } = await setup([['Badminton', 240000], ['Dinner', 3000], ['Trip', 4000]]);
  await leave(sid, path);
  const first = await budget('cold groups', () => pay(sid, path, lineId));
  if (first.status === 409) {
    expect(await first.text()).toContain('TRY_AGAIN');
    expect(await items()).toHaveLength(1);
    await budget('retry', () => paid(sid, path, lineId));
  } else expect(first.status).toBe(200);
});

it('an edited bank amount no longer agrees with the recorded payment', async () => {
  const { sid, path, lineId } = await setup();
  await paid(sid, path, lineId);
  await ok(bank(sid, path + '/decide', { lineId, action: 'amount', amount: 90000 }));
  expect(await read(sid, path)).toMatchObject({ amount: 90000, state: 'unsure', match: { amount: 240000 } });
  expect(await leave(sid, path)).toEqual({ moved: 0 });
});

async function beforeBatch(action: () => Promise<unknown>, submit: () => Promise<Response>) {
  const write = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
    spy.mockRestore();
    await action();
    return write(statements);
  });
  try {
    return await submit();
  } finally {
    spy.mockRestore();
  }
}

it.each(['t0', null])('a check loses to another route for the same reference (%s)', async (trip) => {
  const { sid, path, lineId } = await setup();
  const other = await start(sid);
  const view = await ok<BankCheckView>(put(sid, other, batch(income())));
  await loadPersonItems(getDb(env), 'a', 'u:m');
  const result = await beforeBatch(() => paid(sid, other, view.lines[0]!.id, trip ? null : 't0'),
    () => pay(sid, path, lineId, trip));
  expect(result.status).toBe(409);
  expect(await payments()).toHaveLength(1);
  expect((await read(sid, path)).state).toBe('matched');
});

it.each(['t0', null])('a stale trip version aborts the payment (%s)', async (trip) => {
  const { sid, path, lineId } = await setup();
  await loadPersonItems(getDb(env), 'a', 'u:m');
  const result = await beforeBatch(() => run('UPDATE trips SET version=version+1'), () => pay(sid, path, lineId, trip));
  expect(result.status).toBe(409);
  expect(await payments()).toHaveLength(0);
});

it.each(['t0', null])('link and revision failures roll back payment and allow retry (%s)', async (trip) => {
  const { sid, path, lineId } = await setup();
  for (const event of ['INSERT ON personal_import_group_payments', 'UPDATE ON personal_import_details']) {
    await run('CREATE TRIGGER fail BEFORE ' + event + " BEGIN SELECT RAISE(ABORT, 'fail'); END");
    expect((await pay(sid, path, lineId, trip)).status).toBe(500);
    await run('DROP TRIGGER fail');
    expect(await payments()).toEqual([]);
    expect(await count('personal_import_group_payments')).toBe(0);
  }
  expect(await paid(sid, path, lineId, trip)).toHaveLength(1);
});

it.each(['save', 'leave'])('a concurrent payment blocks %s after comparison', async (action) => {
  const { sid, path, lineId } = await setup();
  const other = await start(sid);
  const view = await ok<BankCheckView>(put(sid, other, batch(income())));
  const rows = [{ lineId, walletId: 'a:w', categoryId: null, toUpdate: false }];
  const result = await beforeBatch(() => paid(sid, other, view.lines[0]!.id),
    () => bank(sid, path + '/' + action, action === 'save' ? { rows } : undefined, 'POST'));
  expect(result.status).toBe(409);
  expect(await items()).toEqual([]);
});

it('a warm oversized settlement refuses before dropping the item', async () => {
  const groups: [string, number][] = Array.from({ length: 24 }, (_, i) => ['Club ' + i, 10000]);
  const { sid, path, lineId } = await setup(groups);
  await leave(sid, path);
  await loadPersonItems(getDb(env), 'a', 'u:m', 24);
  const result = await budget('oversize', () => pay(sid, path, lineId, null));
  expect(result.status).toBe(422);
  expect(await items()).toHaveLength(1);
  expect(await payments()).toEqual([]);
});

it('a payment arriving during final undo must be reviewed before the check can close', async () => {
  const { sid, path, lineId } = await setup();
  const undo = (reviewedPaymentIds: string[]) => request(sid, 'imports' + path + '/undo', { reviewedPaymentIds });
  const result = await beforeBatch(() => paid(sid, path, lineId), () => undo([]));
  expect(result.status).toBe(409);
  expect(await result.json()).toMatchObject({ error: { paymentsChanged: true } });
  expect((await detail(sid, path)).status).toBe('done');
  expect((await undo(['unrelated'])).status).toBe(409);
  expect((await undo([(await payments())[0]!.id])).status).toBe(200);
});

it('reads more than 90 trips with the same six comparison queries', async () => {
  await setup();
  const ids = JSON.stringify(Array.from({ length: 95 }, (_, i) => 'extra' + i));
  await run(`INSERT INTO trips (id,name,preset,currency,fewest_transfers,organiser_user_id,group_token,view_token,version,created_at)
    SELECT value,value,'trip','VND',1,'a','g'||value,'v'||value,0,? FROM json_each(?)`, NOW, ids);
  await run(`INSERT INTO participants (id,trip_id,name,normalized_name,user_id,status,sort_order,created_at)
    SELECT value,value,'Owen','owen','a','active',0,? FROM json_each(?)`, NOW, ids);
  const rows = await budget('many trips', () => loadGroupRows(getDb(env), 'a'), 6);
  expect(rows.length).toBeGreaterThan(0);
});

it.each(['t0', null])('failure after each payment batch statement rolls everything back (%s)',
  { timeout: 60000 }, async trip => {
    const { sid, path, lineId } = await setup();
    await loadPersonItems(getDb(env), 'a', 'u:m');
    const write = env.DB.batch.bind(env.DB);
    let size = 1;
    for (let after = 1; after <= size; after++) {
      const spy = vi.spyOn(env.DB, 'batch').mockImplementationOnce(async statements => {
        spy.mockRestore();
        size = statements.length;
        const abort = env.DB.prepare("INSERT INTO personal_import_group_payments (amount) VALUES (NULL)");
        return write([...statements.slice(0, after), abort, ...statements.slice(after)]);
      });
      try {
        expect((await pay(sid, path, lineId, trip)).status).toBe(500);
      } finally {
        spy.mockRestore();
      }
      expect(await payments()).toEqual([]);
      expect(await count('personal_import_group_payments')).toBe(0);
      expect((await read(sid, path)).state).toBe('missing');
    }
    expect(size).toBeGreaterThan(5);
    expect(await paid(sid, path, lineId, trip)).toHaveLength(1);
  });

it('the reference claim excludes even a different group with an unchanged version', async () => {
  const { sid, path, lineId } = await setup([['Lunch', 240000], ['Dinner', 240000]]);
  const other = await start(sid);
  const view = await ok<BankCheckView>(put(sid, other, batch(income())));
  await loadPersonItems(getDb(env), 'a', 'u:m');
  const result = await beforeBatch(() => paid(sid, other, view.lines[0]!.id, 't1'),
    () => pay(sid, path, lineId, 't0'));
  expect(result.status).toBe(409);
  expect(await payments()).toMatchObject([{ trip_id: 't1' }]);
  expect(await count('personal_import_group_payments')).toBe(1);
  expect((await read(sid, path)).state).toBe('matched');
});

it('paid back after its saved income entry was deleted', async () => {
  const { sid, path, lineId } = await setup();
  const { rows } = await ok<{ rows: { itemId: string }[] }>(bank(sid, path + '/save', {
    rows: [{ lineId, walletId: 'a:w', categoryId: 'a:cat-other-income', toUpdate: false }],
  }));
  await ok(request(sid, 'inbox/confirm-batch', { ids: [rows[0]!.itemId] }));
  const [entry] = await all<{ id: string }>('SELECT id FROM personal_transactions');
  expect((await request(sid, 'transactions/' + entry!.id, undefined, 'DELETE')).ok).toBe(true);
  expect((await read(sid, path)).state).toBe('missing');
  expect(await paid(sid, path, lineId)).toHaveLength(1);
  expect(await items()).toEqual([]);
  expect((await read(sid, path)).state).toBe('matched');
});

it('lists open group payments on the import list even after the check is deleted', async () => {
  const { sid, path, lineId } = await setup();
  const [payment] = await paid(sid, path, lineId);
  expect((await bank(sid, path + '/check', {}, 'DELETE')).status).toBe(204);
  const listed = await ok<{ imports: { id: string; check?: { openPayments?: number; removed: boolean } }[] }>(
    request(sid, 'imports'),
  );
  expect(listed.imports.find((i) => i.id === path.slice(1))?.check).toMatchObject({ removed: true, openPayments: 1 });
  await revise(sid, payment!.tripId, payment!.paymentId);
  const after = await ok<{ imports: { id: string; check?: { openPayments?: number } }[] }>(request(sid, 'imports'));
  expect(after.imports.find((i) => i.id === path.slice(1))?.check?.openPayments).toBeUndefined();
});
