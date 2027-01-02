// The points decided after the review of the bank check.
import { env } from 'cloudflare:test';
import { expect, it, vi } from 'vitest';
import type { Env } from '@cc/api-db/env';
import type { BankCheckView, BankLineInput, BankSaveResult } from '@cc/core-capture';
import { getDb } from '@cc/api-db/client';
import { personalPlannedItems } from '@cc/api-db/schema';
import { inboxColumns, purgeBankChecks } from '../src/personal/bankChecks';
import { all, count, DAY_MS, person, run } from './bank-check-helpers';
import { bank, bankLine, batch, budget, ok, put, request, start } from './bank-import-helpers';

const choice = (lineId: string) => ({ lineId, walletId: 'a:w', categoryId: 'a:cat-food', toUpdate: false });
const card = (n = 1): BankLineInput => ({ ...bankLine(n), kind: 'card', code: null, words: 'Canary Shop' });

async function setup(...lines: BankLineInput[]) {
  const sid = await person('a');
  await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
  const path = await start(sid);
  const view = await ok<BankCheckView>(put(sid, path, batch(...lines)));
  return { sid, path, lines: view.lines };
}
const leave = (sid: string, path: string) => ok<{ moved: number }>(bank(sid, path + '/leave', undefined, 'POST'));
const save = async (sid: string, path: string, ...lineIds: string[]) =>
  (await ok<BankSaveResult>(bank(sid, path + '/save', { rows: lineIds.map(choice) }))).rows;
const confirm = (sid: string, itemId: string) => ok(request(sid, 'planned/' + itemId + '/confirm', {}));
const stored = () =>
  all<{ status: string; merchant: string | null; merchantKey: string | null }>(
    `SELECT status, json_extract(draft,'$.merchant') AS merchant, json_extract(meta,'$.merchantKey') AS merchantKey
     FROM personal_planned_items ORDER BY ref_key`,
  );

/** One card payment waiting, one dismissed and one confirmed. */
async function threeItems() {
  const s = await setup(card(1), card(2), card(3));
  const rows = await save(s.sid, s.path, ...s.lines.map((l) => l.id));
  await run("UPDATE personal_planned_items SET status='dismissed' WHERE id=?", rows[1]!.itemId);
  await confirm(s.sid, rows[2]!.itemId);
  expect((await stored()).every((i) => i.merchant === 'Canary Shop' && i.merchantKey)).toBe(true);
  return s;
}
const gone = { merchant: null, merchantKey: null };
async function expectNamesRemoved() {
  const [waiting, dismissed, confirmed] = await stored();
  expect(waiting).toEqual({ status: 'waiting', ...gone });
  expect(dismissed).toEqual({ status: 'dismissed', ...gone });
  expect(confirmed).toMatchObject({ status: 'confirmed', merchant: 'Canary Shop' });
  expect(await all('SELECT note FROM personal_transactions')).toEqual([{ note: 'Canary Shop' }]);
}

it('removes the shop name of unconfirmed items with the bank words at the 90-day removal', async () => {
  await threeItems();
  await purgeBankChecks(env as Env, new Date(Date.now() + 91 * DAY_MS));
  await expectNamesRemoved();
});

it('removes the shop name of unconfirmed items when the check is deleted', async () => {
  const { sid, path } = await threeItems();
  expect((await bank(sid, path + '/check', undefined, 'DELETE')).status).toBe(204);
  await expectNamesRemoved();
});

it('never shows the shop name of an expired line in the inbox, before the removal has run', async () => {
  const { sid, path } = await setup(card(1));
  await leave(sid, path);
  expect(JSON.stringify(await ok(request(sid, 'inbox')))).toContain('Canary Shop');
  await run("UPDATE personal_bank_lines SET delete_after='2000-01-01'");
  const inbox = JSON.stringify(await ok(request(sid, 'inbox')));
  expect(inbox).not.toMatch(/canary/i);
});

it.each(['dismissed', 'deleted entry'])('leaving does not bring back a %s payment, which can still be saved', async (how) => {
  const { sid, path, lines } = await setup(bankLine());
  const [row] = await save(sid, path, lines[0]!.id);
  if (how === 'dismissed') await run("UPDATE personal_planned_items SET status='dismissed'");
  else {
    await confirm(sid, row!.itemId);
    await run('DELETE FROM personal_transactions');
  }
  const before = await all('SELECT status, draft FROM personal_planned_items');
  expect(await leave(sid, path)).toEqual({ moved: 0 });
  expect(await all('SELECT status, draft FROM personal_planned_items')).toEqual(before);
  expect((await ok<BankCheckView>(bank(sid, path))).lines[0]?.state).toBe('missing');
  expect((await save(sid, path, lines[0]!.id))[0]).toMatchObject({ itemId: row!.itemId, state: 'added' });
});

it('writes an amount confirmed after leaving to the waiting item, which stops asking for it', async () => {
  const { sid, path, lines } = await setup({ ...bankLine(), doubts: ['amount'] });
  await leave(sid, path);
  const view = await ok<BankCheckView>(
    bank(sid, path + '/decide', { action: 'amount', lineId: lines[0]!.id, amount: 45000 }),
  );
  expect(view.lines[0]).toMatchObject({ state: 'waiting', match: { kind: 'item', amount: 45000 } });
  expect(
    await all(`SELECT json_extract(draft,'$.amount') AS amount, json_extract(meta,'$.needsAmount') AS asks
      FROM personal_planned_items`),
  ).toEqual([{ amount: 45000, asks: 0 }]);
});

it.each(['confirmed', 'dismissed'])('does not write a later amount to a %s item', async (status) => {
  const { sid, path, lines } = await setup(bankLine());
  await leave(sid, path);
  await run('UPDATE personal_planned_items SET status=?', status);
  const before = await all('SELECT draft, meta FROM personal_planned_items');
  await ok(bank(sid, path + '/decide', { action: 'amount', lineId: lines[0]!.id, amount: 45000 }));
  expect(await all('SELECT draft, meta FROM personal_planned_items')).toEqual(before);
});

it('refuses more than 1,000 gaps or differences and writes nothing', async () => {
  const { sid, path } = await setup(bankLine());
  const before = await all('SELECT * FROM personal_import_details');
  const gap = { last4: '1234', from: '2026-08-01T10:00:00', to: '2026-08-01T12:00:00', amount: 20, hint: false };
  const gaps = (n: number) => Array.from({ length: n }, (_, i) => ({ ...gap, id: 'gap|' + i }));
  const differences = (n: number) =>
    Array.from({ length: n }, () => ({ last4: '1234', at: '2026-08-01T10:00:00', amount: 5, unexplained: 5 }));
  expect((await put(sid, path, { ...batch(bankLine(2)), gaps: gaps(1001) })).status).toBe(422);
  expect((await bank(sid, path + '/differences', { differences: differences(1001) }, 'PUT')).status).toBe(422);
  expect(await all('SELECT * FROM personal_import_details')).toEqual(before);
  expect(await count('personal_bank_lines')).toBe(1);
  expect((await put(sid, path, { ...batch(bankLine(2)), gaps: gaps(1000) })).status).toBe(200);
  expect((await bank(sid, path + '/differences', { differences: differences(1000) }, 'PUT')).status).toBe(204);
});

it('leaves 1,000 long card lines in parts no value of which is too large for the database', { timeout: 60000 }, async () => {
  const lines = Array.from({ length: 1000 }, (_, i) => ({ ...card(i + 1), words: 'ệ'.repeat(200) }));
  const { sid, path } = await setup(...lines.slice(0, 200));
  for (let i = 200; i < 1000; i += 200) await ok(put(sid, path, batch(...lines.slice(i, i + 200))));
  let largest = 0;
  const prepare = env.DB.prepare.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'prepare').mockImplementation((query) => {
    const statement = prepare(query);
    const bind = statement.bind.bind(statement);
    statement.bind = (...values: unknown[]) => {
      for (const v of values) {
        if (typeof v === 'string') largest = Math.max(largest, new TextEncoder().encode(v).length);
      }
      return bind(...values);
    };
    return statement;
  });
  const batches = vi.spyOn(env.DB, 'batch');
  try {
    expect(await leave(sid, path)).toEqual({ moved: 1000 });
    expect(batches).toHaveBeenCalledTimes(1);
  } finally {
    spy.mockRestore();
    batches.mockRestore();
  }
  expect(largest).toBeGreaterThan(0);
  expect(largest).toBeLessThanOrEqual(1_000_000);
  expect(await count('personal_import_items')).toBe(1000);
  await run("UPDATE personal_planned_items SET status='dismissed'");
  await run("UPDATE personal_import_details SET left_at=NULL");
  await budget('leave again', () => leave(sid, path));
});

it('keeps leaving 1,000 long card lines under the query limit', { timeout: 60000 }, async () => {
  const lines = Array.from({ length: 1000 }, (_, i) => ({ ...card(i + 1), words: 'ệ'.repeat(200) }));
  const { sid, path } = await setup(...lines.slice(0, 200));
  for (let i = 200; i < 1000; i += 200) await ok(put(sid, path, batch(...lines.slice(i, i + 200))));
  expect(await budget('leave 1,000', () => leave(sid, path))).toEqual({ moved: 1000 });
});

it.each(['expiry', 'delete', 'inbox'])('removes the shop name after the confirmed entry is deleted (%s)', async (how) => {
  const { sid, path, lines } = await setup(card());
  const [row] = await save(sid, path, lines[0]!.id);
  await confirm(sid, row!.itemId);
  await run('DELETE FROM personal_transactions');
  const future = new Date(Date.now() + 91 * DAY_MS);
  if (how === 'inbox') {
    const rows = await getDb(env as Env).select(inboxColumns({ ...env, PICTURE_IMPORT_USERS: '*' } as Env, 'a', future.toISOString()))
      .from(personalPlannedItems).all();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toMatch(/canary/i);
    return;
  }
  if (how === 'expiry') await purgeBankChecks(env as Env, future);
  else expect((await bank(sid, path + '/check', undefined, 'DELETE')).status).toBe(204);
  expect(await stored()).toEqual([{ status: 'confirmed', ...gone }]);
});
