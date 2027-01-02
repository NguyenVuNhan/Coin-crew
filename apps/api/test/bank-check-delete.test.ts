import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { Env } from '@cc/api-db/env';
import type { ToUpdateItem } from '@cc/core-capture';
import { purgeDeletedUsers } from '../src/auth/purgeUsers';
import { app, call, json } from './helpers';
import { postJson } from './personal-helpers';
import { CHECK_TABLES, all, check, count, line, metaOf, person, run } from './bank-check-helpers';

const remove = (sid: string, path: string) => postJson(path, sid, {}, 'DELETE');

async function personalDump(): Promise<string> {
  const tables = await all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'personal%'");
  const rows = await Promise.all(tables.map(({ name }) => all(`SELECT * FROM "${name}"`)));
  return JSON.stringify(rows);
}

const money = () => Promise.all(
  ['personal_transactions', 'personal_wallets', 'personal_wallet_balances'].map((t) => all(`SELECT * FROM ${t}`)),
);

describe('deleting a kept check', () => {
  it('leaves none of its code, words, amount or gap; the transaction and the wallet balance stay', async () => {
    const sid = await person('u-d');
    await check('u-d', 'imp-1');
    await line('u-d', 'imp-1', 'a', { item: 'food' });
    await line('u-d', 'imp-1', 'b', { item: 'waiting' });
    await line('u-d', 'imp-1', 'c', { item: 'general', toUpdate: true });
    await line('u-d', 'imp-1', 'd');
    const canaries = ['CANARYCODE', 'CANARYWORDS', '98765', '120777', '55333'];
    const seeded = await personalDump();
    for (const canary of canaries) expect(seeded).toContain(canary);
    const before = await money();

    expect((await remove(sid, '/me/personal/imports/bank/imp-1/check')).status).toBe(204);

    const left = await personalDump();
    for (const canary of canaries) expect(left).not.toContain(canary);
    expect(await money()).toEqual(before);
    expect(await count('personal_bank_checked')).toBe(0);
    expect(await count('personal_planned_items')).toBe(3);
    expect(await count('personal_entries_to_update')).toBe(1);
    expect(await metaOf('item-b')).toEqual({ source: 'picture:VCB', importId: 'imp-1' });
    expect(await all('SELECT counts, gaps, differences, lines_removed_at IS NOT NULL AS removed FROM personal_import_details'))
      .toEqual([{ counts: '{}', gaps: '[]', differences: '[]', removed: 1 }]);
    expect(await count('personal_imports')).toBe(1);
  });

  it('delete all: only the caller’s checks; another person’s id gives 404', async () => {
    const mine = await person('u-d');
    const theirs = await person('u-e');
    for (const [user, id] of [['u-d', 'imp-1'], ['u-d', 'imp-2'], ['u-e', 'imp-3']] as const) {
      await check(user, id);
      await line(user, id, `${id}-l`, { item: 'waiting' });
    }
    expect((await remove(theirs, '/me/personal/imports/bank/imp-1/check')).status).toBe(404);
    expect((await remove(mine, '/me/personal/imports/bank/nothing/check')).status).toBe(404);
    expect(await count('personal_bank_lines')).toBe(3);

    const res = await remove(mine, '/me/personal/imports/bank/checks');
    expect(await res.json()).toEqual({ deleted: 2 });
    expect(await all('SELECT import_id FROM personal_bank_lines')).toEqual([{ import_id: 'imp-3' }]);
    expect(await all('SELECT import_id FROM personal_bank_checked')).toEqual([{ import_id: 'imp-3' }]);
    expect(await metaOf('item-imp-3-l')).toHaveProperty('bankWords');
    expect(await (await remove(mine, '/me/personal/imports/bank/checks')).json()).toEqual({ deleted: 0 });
  });

  it('deleting the account empties all five tables', async () => {
    await person('u-d');
    await check('u-d', 'imp-1');
    await line('u-d', 'imp-1', 'a', { item: 'general', toUpdate: true });
    await run(
      `INSERT INTO personal_import_group_payments (import_id, user_id, payment_id, trip_id, person_name, amount, created_at, ref_key)
       VALUES ('imp-1', 'u-d', 'pay-1', 'trip-1', 'Minh', 240000, '2026-09-01T00:00:00.000Z', 'ref')`,
    );
    for (const table of CHECK_TABLES) expect(await count(table)).toBe(1);

    await run("UPDATE users SET delete_after = '2026-09-02T00:00:00.000Z' WHERE id = 'u-d'");
    await purgeDeletedUsers(env as unknown as Env, new Date('2026-09-03T00:00:00.000Z'));

    expect(await count('users', "id = 'u-d'")).toBe(0);
    for (const table of CHECK_TABLES) expect(await count(table)).toBe(0);
  });
});

describe('the to-update list', () => {
  it('lists the open entries with the bank’s words, and takes one off', async () => {
    const sid = await person('u-d');
    const other = await person('u-e');
    await check('u-d', 'imp-1');
    await line('u-d', 'imp-1', 'a', { item: 'general', toUpdate: true });
    await line('u-d', 'imp-1', 'b', { item: 'other-income', toUpdate: true, words: 'TIEN VE' });
    await line('u-d', 'imp-1', 'c', { item: 'food', toUpdate: true });
    await run("UPDATE personal_bank_lines SET delete_after = '2099-01-01T00:00:00.000Z'");
    const url = '/api/me/personal/to-update';
    const headers = (who: string) => ({ headers: { Cookie: `sid=${who}` } });
    expect((await call(url, headers(sid))).status).toBe(404);
    const list = async (who: string) =>
      (await json<{ items: ToUpdateItem[] }>(Promise.resolve(app.request(url, headers(who), { ...env, PICTURE_IMPORT_USERS: '*' })))).items;

    expect((await list(sid)).sort((x, y) => x.transactionId.localeCompare(y.transactionId))).toEqual([
      { transactionId: 'tx-a', type: 'expense', amount: 45000, currency: 'VND', date: '2026-08-30', time: '12:00', walletId: 'u-d:w', bankWords: 'CANARYWORDS', last4: '7890', keptUntil: '2099-01-01T00:00:00.000Z' },
      { transactionId: 'tx-b', type: 'income', amount: 45000, currency: 'VND', date: '2026-08-30', time: '12:00', walletId: 'u-d:w', bankWords: 'TIEN VE', last4: '7890', keptUntil: '2099-01-01T00:00:00.000Z' },
    ]);
    expect(await list(other)).toEqual([]);
    await run("UPDATE personal_bank_lines SET delete_after = '2000-01-01T00:00:00.000Z'");
    expect((await list(sid)).map((i) => [i.bankWords, i.last4])).toEqual([[null, null], [null, null]]);
    await run("UPDATE personal_transactions SET wallet_id = 'u-e:w' WHERE id = 'tx-b'");
    expect((await list(sid)).map((i) => i.transactionId)).toEqual(['tx-a']);
    await run("UPDATE personal_transactions SET wallet_id = 'u-d:w' WHERE id = 'tx-b'");

    expect((await remove(other, '/me/personal/to-update/tx-a')).status).toBe(204);
    expect(await list(sid)).toHaveLength(2);
    expect((await remove(sid, '/me/personal/to-update/tx-a')).status).toBe(204);
    expect((await list(sid)).map((i) => i.transactionId)).toEqual(['tx-b']);

    await remove(sid, '/me/personal/imports/bank/imp-1/check');
    expect((await list(sid)).map((i) => [i.bankWords, i.last4])).toEqual([[null, null]]);
  });
});

it('removes only the deleted wallet parts after lines have gone', async () => {
  const sid = await person('u-d');
  await check('u-d', 'imp');
  const kept = { walletId: 'u-d:other', last4: '1234', amount: 9 };
  await run("INSERT INTO personal_capture_accounts VALUES ('u-d', 'picture:VCB', '5678', 'u-d:w', ?)", new Date().toISOString());
  const parts = JSON.stringify([{ walletId: 'u-d:w', last4: '7890', amount: 7 }, kept, { last4: '5678', amount: 2 }]);
  await run('UPDATE personal_import_details SET gaps = ?, differences = ?', parts, parts);
  const archive = await postJson('/api/me/personal/wallets/u-d:w', sid, { archived: true }, 'PATCH');
  expect(archive.status).toBe(200);
  expect(await all('SELECT gaps, differences FROM personal_import_details')).toEqual([{ gaps: parts, differences: parts }]);
  expect((await remove(sid, '/me/personal/wallets/u-d:w')).status).toBe(200);
  const [row] = await all<{ counts: string; gaps: string; differences: string }>('SELECT * FROM personal_import_details');
  expect(JSON.parse(row!.gaps)).toEqual([kept]);
  expect(JSON.parse(row!.differences)).toEqual([kept]);
  expect(JSON.parse(row!.counts)).toEqual({ read: 1 });
});

it.each(['waiting', 'dismissed'])('projects bank words in both views of a %s capture', async (status) => {
  const sid = await person('u-d');
  await check('u-d', 'imp');
  await line('u-d', 'imp', 'a', { item: 'waiting' });
  await run("UPDATE personal_planned_items SET status = ?, resolved_at = ?, draft = ?", status, new Date().toISOString(),
    JSON.stringify({ type: null, amount: 45000, currency: 'VND', occurredAt: '2026-08-30T12:00:00+07:00' }));
  await run("UPDATE personal_bank_lines SET delete_after = '2099-01-01T00:00:00.000Z'");
  const url = '/api/me/personal/inbox' + (status === 'waiting' ? '' : '/dismissed-match?amount=45000&at=2026-08-30');
  const read = async (users: string) => {
    const res = await app.request(url, { headers: { Cookie: `sid=${sid}` } }, { ...env, PICTURE_IMPORT_USERS: users });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('item-a');
    return body.match(/CANARYWORDS/g) ?? [];
  };
  expect(await read('*')).toHaveLength(2);
  expect(await read('someone-else')).toHaveLength(0);
  if (status === 'waiting') {
    const planned = await call('/api/me/personal/planned', { headers: { Cookie: `sid=${sid}` } });
    expect(await planned.text()).not.toContain('CANARYWORDS');
  }
  await run("UPDATE personal_bank_lines SET delete_after = '2000-01-01T00:00:00.000Z'");
  expect(await read('*')).toHaveLength(0);
});
