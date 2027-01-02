import { env } from 'cloudflare:test';
import { expect, it, vi } from 'vitest';
import type { Env } from '@cc/api-db/env';
import type { BankCheckView, BankDecision, BankSaveResult } from '@cc/core-capture';
import { finishLeftChecks } from '../src/personal/bankImports';
import { all, count, person, run } from './bank-check-helpers';
import { bank, bankLine, batch, ok, put, request, start } from './bank-import-helpers';

const choice = (lineId: string) => ({ lineId, walletId: 'a:w', categoryId: 'a:cat-food', toUpdate: false });
const save = (sid: string, path: string, lineId: string) => bank(sid, path + '/save', { rows: [choice(lineId)] });
const read = (sid: string, path: string) => ok<BankCheckView>(bank(sid, path));
const decide = (sid: string, path: string, d: BankDecision) => ok<BankCheckView>(bank(sid, path + '/decide', d));
const confirm = (sid: string, itemId: string) => ok(request(sid, 'planned/' + itemId + '/confirm', {}));

async function setup(...lines: ReturnType<typeof bankLine>[]) {
  const sid = await person('a');
  await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
  const path = await start(sid);
  const view = await ok<BankCheckView>(put(sid, path, batch(...(lines.length ? lines : [bankLine()]))));
  return { sid, path, lineId: view.lines[0]!.id };
}
const entry = (id: string, n = 1) =>
  run(
    `INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,category_id,date,time,note,created_at,updated_at)
     VALUES (?,'a','a:w','expense',?,'a:cat-food','2026-08-01','12:01','Dinner','2026-08-01','2026-08-01')`,
    id,
    50000 + n,
  );
/** A captured notification for the same payment. */
const notification = (id = 'note') =>
  run(
    `INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on)
     VALUES (?,'a','capture',?,'2026-08-01',?,'{"source":"notif:VCB"}','waiting','2026-08-01')`,
    id,
    'notif:' + id,
    JSON.stringify({
      type: 'expense', amount: 50001, currency: 'VND', walletId: 'a:w', categoryId: 'a:cat-food',
      merchant: 'Dinner', occurredAt: '2026-08-01T05:01:00.000Z', time: '12:01', note: null, tags: [],
    }),
  );

it.each(['entry', 'notification'])('does not save a payment again when its %s arrived after comparing', async (kind) => {
  const { sid, path, lineId } = await setup();
  await (kind === 'entry' ? entry('tx1') : notification());
  const items = await count('personal_planned_items');
  expect((await save(sid, path, lineId)).status).toBe(409);
  expect(await count('personal_planned_items')).toBe(items);
  expect(await count('personal_import_items')).toBe(0);
});

it.each(['same', 'not_same'] as const)('keeps "%s" about an inbox item after that item is confirmed', async (action) => {
  const { sid, path, lineId } = await setup();
  await notification();
  await decide(sid, path, { action, lineId, matchKind: 'item', matchId: 'note' });
  await confirm(sid, 'note');
  const expected = action === 'same' ? 'matched' : 'missing';
  expect((await read(sid, path)).lines[0]?.state).toBe(expected);
  const next = await start(sid);
  expect((await ok<BankCheckView>(put(sid, next, batch(bankLine())))).lines[0]?.state).toBe(expected);
});

it('recognises a payment from an earlier check whose inbox item was confirmed since', async () => {
  const { sid } = await setup();
  await notification();
  await ok(put(sid, await start(sid), batch(bankLine())));
  await confirm(sid, 'note');
  const view = await ok<BankCheckView>(put(sid, await start(sid), batch(bankLine())));
  expect(view.lines[0]).toMatchObject({ state: 'matched', match: { kind: 'transaction' } });
});

it('saving drops a choice whose entry was deleted, so the new entry belongs to the line', async () => {
  const { sid, path, lineId } = await setup();
  await entry('tx1');
  await decide(sid, path, { action: 'same', lineId, matchKind: 'transaction', matchId: 'tx1' });
  await run('DELETE FROM personal_transactions');
  const { rows } = await ok<BankSaveResult>(save(sid, path, lineId));
  await confirm(sid, rows[0]!.itemId);
  expect((await read(sid, path)).lines[0]).toMatchObject({ state: 'matched', added: true });
});

it('two taps and two checks at once make one item and never answer with one that does not exist', async () => {
  const { sid, path, lineId } = await setup();
  const next = await start(sid);
  const other = (await ok<BankCheckView>(put(sid, next, batch(bankLine())))).lines[0]!.id;
  const answers = await Promise.all([
    save(sid, path, lineId), save(sid, path, lineId), save(sid, next, other), save(sid, next, other),
  ]);
  expect(answers.every((a) => a.status === 200 || a.status === 409)).toBe(true);
  const [item, ...more] = await all<{ id: string }>('SELECT id FROM personal_planned_items');
  expect(more).toEqual([]);
  for (const a of answers) {
    if (a.status === 200) expect((await a.json<BankSaveResult>()).rows[0]!.itemId).toBe(item!.id);
  }
  expect(await count('personal_import_items')).toBe(1);
});

it('a slow save does not reopen an item that was restored and confirmed meanwhile', async () => {
  const { sid, path, lineId } = await setup();
  const { rows } = await ok<BankSaveResult>(save(sid, path, lineId));
  await run("UPDATE personal_planned_items SET status='dismissed'");
  const write = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
    spy.mockRestore();
    await run("UPDATE personal_planned_items SET status='waiting'");
    await confirm(sid, rows[0]!.itemId);
    return write(statements);
  });
  expect((await save(sid, path, lineId)).status).toBe(409);
  expect(await all('SELECT status FROM personal_planned_items')).toEqual([{ status: 'confirmed' }]);
  expect(await count('personal_transactions')).toBe(1);
});

it('an amount confirmed after leaving keeps the line on its own waiting item', async () => {
  const { sid, path, lineId } = await setup({ ...bankLine(), doubts: ['amount'] });
  await ok(bank(sid, path + '/leave', undefined, 'POST'));
  const view = await decide(sid, path, { action: 'amount', lineId, amount: 45000 });
  expect(view.lines[0]).toMatchObject({ state: 'waiting', amount: 45000, match: { kind: 'item' } });
});

it('refuses a gap id that could carry an account number', async () => {
  const { sid, path } = await setup();
  const gap = { last4: '1234', from: '2026-08-01T10:00:00', to: '2026-08-01T12:00:00', amount: 20, hint: false };
  const id = 'account|1234|' + gap.from + '|' + gap.to;
  const send = (gapId: string) => put(sid, path, { ...batch(bankLine()), gaps: [{ ...gap, id: gapId }] });
  expect((await send('0123456789012')).status).toBe(422);
  expect((await send(id)).status).toBe(200);
});

it('one check that fails does not stop the hourly job for the others', async () => {
  const { sid, path } = await setup();
  await put(sid, await start(sid), batch(bankLine(2)));
  await run("UPDATE personal_import_details SET updated_at='2026-08-01T00:00:00.000Z'");
  await run("UPDATE personal_import_details SET updated_at='2026-07-01T00:00:00.000Z', gaps='broken' WHERE import_id=?", path.slice(1));
  await expect(finishLeftChecks({ ...env, PICTURE_IMPORT_USERS: '*' } as Env, new Date())).rejects.toThrow();
  expect(await count('personal_planned_items')).toBe(1);
});

it('compares 1,000 lines of money in with many older checks quickly', { timeout: 60000 }, async () => {
  const { sid, path } = await setup();
  await entry('tx1');
  await run(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<8000)
     INSERT INTO personal_bank_lines (id,user_id,import_id,ref_key,last4,kind,date,time,direction,amount,currency,words,state,match_kind,match_id,created_at,delete_after)
     SELECT 'old'||i,'a',?,'old'||i,'1234','account','2026-07-01','12:00:00','in',i,'VND','Người gửi số '||i,'matched','transaction','tx1','2026-07-01','2999-01-01' FROM n`,
    (await start(sid)).slice(1),
  );
  await run(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<999)
     INSERT INTO personal_bank_lines (id,user_id,import_id,ref_key,last4,kind,date,time,direction,amount,currency,words,state,created_at,delete_after)
     SELECT 'new'||i,'a',?,'new'||i,'1234','account','2026-08-01','12:00:00','in',900000+i,'VND','Người gửi mới '||i,'missing','2026-08-01','2999-01-01' FROM n`,
    path.slice(1),
  );
  const at = Date.now();
  const view = await read(sid, path);
  const ms = Date.now() - at;
  expect(view.lines).toHaveLength(1000);
  expect(ms).toBeLessThan(8000); // 26 s before the earlier senders were indexed
});

it.each([
  ['single', 'removed'], ['single', 'dismissed'], ['batch', 'removed'], ['batch', 'dismissed'],
])('a %s confirmation cannot write after its waiting item is %s', async (kind, change) => {
  const { sid, path, lineId } = await setup();
  const { rows } = await ok<BankSaveResult>(save(sid, path, lineId));
  const id = rows[0]!.itemId;
  const write = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
    spy.mockRestore();
    if (change === 'removed') {
      await run('DELETE FROM personal_import_items');
      await run('DELETE FROM personal_planned_items');
    } else await run("UPDATE personal_planned_items SET status='dismissed'");
    return write(statements);
  });
  const response = kind === 'single'
    ? await request(sid, 'planned/' + id + '/confirm', {})
    : await request(sid, 'inbox/confirm-batch', { ids: [id] });
  expect(await count('personal_transactions')).toBe(0);
  expect(await all('SELECT status FROM personal_planned_items')).toEqual(change === 'removed' ? [] : [{ status: 'dismissed' }]);
  if (kind === 'single') expect(response.status).toBe(409);
  else expect(await response.json()).toEqual({ results: [{ id, ok: false, code: 'ALREADY_RESOLVED' }] });
});

it('undo retries if confirmation won the race with final cleanup', async () => {
  const { sid, path, lineId } = await setup();
  const { rows } = await ok<BankSaveResult>(save(sid, path, lineId));
  const write = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
    spy.mockRestore();
    await confirm(sid, rows[0]!.itemId);
    return write(statements);
  });
  const undo = () => request(sid, 'imports' + path + '/undo', {});
  expect((await undo()).status).toBe(409);
  expect(await count('personal_planned_items')).toBe(1);
  await ok(undo());
  await ok(undo());
  expect(await count('personal_transactions')).toBe(0);
  expect(await count('personal_planned_items')).toBe(0);
});
