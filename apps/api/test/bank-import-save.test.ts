import { env } from 'cloudflare:test';
import { expect, it, vi } from 'vitest';
import type { Env } from '@cc/api-db/env';
import type { BankCheckView, BankSaveResult } from '@cc/core-capture';
import { finishLeftChecks } from '../src/personal/bankImports';
import { purgeBankChecks } from '../src/personal/bankChecks';
import { all, count, person, run } from './bank-check-helpers';
import { bank, bankLine, batch, budget, ok, put, request, start } from './bank-import-helpers';
import { runScheduled } from '../src/schedule';
import * as bankChecks from '../src/personal/bankChecks';
import * as bankImports from '../src/personal/bankImports';
import * as reminders from '../src/notifications/push/cron';

const choice = (lineId: string) => ({ lineId, walletId: 'a:w', categoryId: 'a:cat-food', toUpdate: false });
const save = (sid: string, path: string, ...rows: ReturnType<typeof choice>[]) =>
  ok<BankSaveResult>(bank(sid, path + '/save', { rows }));
const confirm = (sid: string, itemId: string) => ok(request(sid, 'planned/' + itemId + '/confirm', {}));
const leave = (sid: string, path: string) => ok<{ moved: number }>(bank(sid, path + '/leave', undefined, 'POST'));
async function setup(input = batch(bankLine())) {
  const sid = await person('a');
  const path = await start(sid);
  await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
  const { lines } = await ok<BankCheckView>(put(sid, path, input));
  return { sid, path, lines, row: choice(lines[0]!.id) };
}

it('omits an expired waiting card shop from a new check’s match title before purge', async () => {
  const { sid, path } = await setup(batch({ ...bankLine(), kind: 'card', words: 'CANARY SHOP' }));
  expect(await leave(sid, path)).toEqual({ moved: 1 });
  const next = await start(sid);
  const live = await ok<BankCheckView>(put(sid, next, batch({ ...bankLine(2), amount: 50001 })));
  expect(live.lines[0]?.match).toMatchObject({ kind: 'item', title: 'CANARY SHOP' });
  await run("UPDATE personal_bank_lines SET delete_after = '2000-01-01T00:00:00.000Z' WHERE import_id = ?", path.slice(1));
  const expired = await ok<BankCheckView>(bank(sid, next));
  expect(expired.lines[0]?.match).toMatchObject({ kind: 'item', title: null });
});

it('saving twice reuses one item and returns done after confirmation', async () => {
  const { sid, path, row } = await setup();
  const first = (await save(sid, path, row)).rows[0]!;
  expect(first.state).toBe('added');
  expect((await save(sid, path, row)).rows).toEqual([{ ...first, state: 'waiting' }]);
  await confirm(sid, first.itemId);
  expect((await save(sid, path, row)).rows).toEqual([{ ...first, state: 'done' }]);
  expect(await count('personal_planned_items')).toBe(1);
  expect(await count('personal_transactions')).toBe(1);
});

it.each(['dismissed', 'deleted'])('moves the same %s item to its new import', async (status) => {
  const { sid, path, row } = await setup();
  const first = (await save(sid, path, row)).rows[0]!;
  if (status === 'deleted') {
    await confirm(sid, first.itemId);
    await run('DELETE FROM personal_transactions');
  } else await run("UPDATE personal_planned_items SET status='dismissed'");
  const next = await start(sid);
  const view = await ok<BankCheckView>(put(sid, next, batch({ ...bankLine(), words: 'Updated' })));
  expect((await save(sid, next, choice(view.lines[0]!.id))).rows[0]).toMatchObject({
    itemId: first.itemId,
    state: 'added',
  });
  expect(await all('SELECT import_id FROM personal_import_items')).toEqual([{ import_id: next.slice(1) }]);
  expect(
    await all("SELECT status,transaction_id,json_extract(meta,'$.bankWords') AS words FROM personal_planned_items"),
  ).toEqual([{ status: 'waiting', transaction_id: null, words: 'Updated' }]);
});

it('rejects foreign choices, doubts and unlisted fields before making any items', async () => {
  const { sid, path, row, lines } = await setup(batch(bankLine(), { ...bankLine(2), doubts: ['amount'] }));
  expect((await bank(await person('b'), path + '/save', { rows: [row] })).status).toBe(404);
  for (const patch of [{ amount: 1 }, { walletId: 'b:w' }, { categoryId: 'b:cat-food' }, { lineId: lines[1]!.id }]) {
    expect((await bank(sid, path + '/save', { rows: [{ ...row, ...patch }] })).status).toBe(422);
  }
  expect((await bank(sid, path + '/leave', { balance: 2 })).status).toBe(422);
  expect(await count('personal_planned_items')).toBe(0);
});

it('leaves five missing items once, without a transaction or a balance change, then confirms one in place', async () => {
  const { sid, path, row } = await setup(batch(...Array.from({ length: 5 }, (_, i) => bankLine(i))));
  const balances = await all('SELECT * FROM personal_wallet_balances');
  expect(await leave(sid, path)).toEqual({ moved: 5 });
  expect(await leave(sid, path)).toEqual({ moved: 0 });
  expect(await count('personal_import_items')).toBe(5);
  expect(await count('personal_transactions')).toBe(0);
  expect(await all('SELECT * FROM personal_wallet_balances')).toEqual(balances);
  const { lines } = await ok<BankCheckView>(bank(sid, path));
  expect(lines.every((l) => l.state === 'waiting')).toBe(true);
  const existing = (await save(sid, path, row)).rows[0]!;
  expect(existing).toMatchObject({ itemId: lines[0]!.match!.id, state: 'waiting' });
  await ok(
    request(sid, 'planned/' + existing.itemId + '/confirm', {
      entry: {
        type: 'expense',
        walletId: 'a:w',
        categoryId: 'a:cat-food',
        amount: 50000,
        date: '2026-08-01',
        time: '12:00',
        note: null,
        tags: [],
      },
    }),
  );
  expect(await count('personal_planned_items', "status='confirmed'")).toBe(1);
});

it('leaves only the unmatched amount doubt without its amount, skipping different, unsure, overlap and newly matched', async () => {
  const { sid, path } = await setup(
    batch(
      bankLine(),
      bankLine(2),
      { ...bankLine(3), doubts: ['amount'] },
      { ...bankLine(4), doubts: ['amount'] },
      { ...bankLine(5), doubts: ['moment'] },
      { ...bankLine(6), doubts: ['overlap'] },
    ),
  );
  for (const n of [1, 2, 3])
    await run(
      `INSERT INTO personal_transactions
    (id,user_id,wallet_id,type,amount,category_id,date,time,created_at,updated_at)
    VALUES (?,'a','a:w','expense',?,'a:cat-food',?,'12:00','2026-08-01','2026-08-01')`,
      'tx' + n,
      50000 + n,
      n === 2 ? '2026-08-02' : '2026-08-01',
    );
  expect(await leave(sid, path)).toEqual({ moved: 1 });
  expect(
    await all(
      "SELECT ref_key,json_extract(draft,'$.amount') AS amount,json_extract(meta,'$.needsAmount') AS needs FROM personal_planned_items",
    ),
  ).toEqual([{ ref_key: bankLine(4).refKey, amount: null, needs: 1 }]);
});

it('leaves 1,000 lines under the query limit without charging again', { timeout: 60000 }, async () => {
  const sid = await person('a');
  const path = await start(sid);
  for (let part = 0; part < 5; part++) {
    const input = batch(...Array.from({ length: 200 }, (_, i) => bankLine(part * 200 + i)));
    expect((await put(sid, path, { ...input, last: false })).status).toBe(204);
  }
  expect((await put(sid, path, batch(bankLine(1001)))).status).toBe(422);
  expect(await budget('1000 leave', () => leave(sid, path))).toEqual({ moved: 1000 });
  expect(await count('personal_import_items')).toBe(1000);
  expect(await all("SELECT count FROM personal_capture_counters WHERE scope='import:all'")).toEqual([{ count: 1000 }]);
});

it('shares minute 55 with removal, moving three checks aged 61 minutes and none aged 59', async () => {
  const { sid } = await setup();
  const now = new Date();
  for (let n = 2; n <= 5; n++) {
    const path = await start(sid);
    await put(sid, path, batch(bankLine(n)));
    if (n === 5)
      await run(
        'UPDATE personal_import_details SET updated_at=? WHERE import_id=?',
        new Date(+now - 59 * 60000).toISOString(),
        path.slice(1),
      );
  }
  await run(
    'UPDATE personal_import_details SET updated_at=? WHERE import_id IN (SELECT import_id FROM personal_bank_lines WHERE ref_key<>?)',
    new Date(+now - 61 * 60000).toISOString(),
    bankLine(5).refKey,
  );
  const local = { ...env, PICTURE_IMPORT_USERS: '*' } as Env;
  await budget(
    'both hourly jobs',
    async () => {
      await purgeBankChecks(local, now);
      await finishLeftChecks(local, now);
    },
    44,
  );
  expect(await count('personal_planned_items')).toBe(3);
  await budget('hourly leave', () => finishLeftChecks(local, now), 40);
  expect(await count('personal_planned_items')).toBe(4);
  expect(await all('SELECT ref_key FROM personal_planned_items WHERE ref_key=?', bankLine(5).refKey)).toEqual([]);
});

it('keeps transfer names out of notes and memory, and learns a card shop', async () => {
  const { sid, path, lines } = await setup(
    batch({ ...bankLine(), words: 'Example Person' }, { ...bankLine(2), kind: 'card' }),
  );
  const { rows } = await save(sid, path, ...lines.map((l) => choice(l.id)));
  await confirm(sid, rows[0]!.itemId);
  expect(await count('personal_merchant_memory')).toBe(0);
  await confirm(sid, rows[1]!.itemId);
  expect(await all('SELECT note FROM personal_transactions ORDER BY amount')).toEqual([
    { note: null },
    { note: 'River Cafe' },
  ]);
  expect(await count('personal_merchant_memory')).toBe(1);
});

it.each(['out', 'in'] as const)('lists Other %s with bank words until recategorized', async (direction) => {
  const { sid, path, row } = await setup(batch({ ...bankLine(), direction }));
  const categoryId = 'a:cat-' + (direction === 'out' ? 'general' : 'other-income');
  const { rows } = await save(sid, path, { ...row, categoryId, toUpdate: true });
  await confirm(sid, rows[0]!.itemId);
  expect(await ok(request(sid, 'to-update'))).toMatchObject({ items: [{ bankWords: 'River Cafe' }] });
  await run("UPDATE personal_transactions SET category_id='a:cat-food'");
  expect(await ok(request(sid, 'to-update'))).toEqual({ items: [] });
});

it('denies all operations with the spending book off', async () => {
  const { sid, path } = await setup();
  await run('UPDATE user_personal_settings SET enabled=0');
  for (const [url, method] of [
    ['', 'POST'],
    [path, 'GET'],
    [path + '/lines', 'PUT'],
    [path + '/differences', 'PUT'],
    [path + '/decide', 'POST'],
    [path + '/save', 'POST'],
    [path + '/leave', 'POST'],
  ] as const) {
    expect((await bank(sid, url, method === 'GET' ? undefined : {}, method)).status).toBe(403);
  }
});

it('dispatches both jobs in order at minute 55 even when removal fails', async () => {
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) } as unknown as ExecutionContext;
  const order: string[] = [];
  vi.spyOn(reminders, 'sendDueReminders').mockResolvedValue(undefined);
  vi.spyOn(bankChecks, 'purgeBankChecks').mockImplementation(async () => {
    order.push('purge');
    throw new Error('purge failed');
  });
  vi.spyOn(bankImports, 'finishLeftChecks').mockImplementation(async () => {
    order.push('leave');
  });
  try {
    await runScheduled(
      { cron: '*/5 * * * *', scheduledTime: Date.parse('2026-08-01T12:55:00Z') } as ScheduledController,
      env as Env,
      ctx,
    );
    const results = await Promise.allSettled(pending);
    expect(order).toEqual(['purge', 'leave']);
    expect(results.some((r) => r.status === 'rejected')).toBe(true);
  } finally {
    vi.restoreAllMocks();
  }
});

it('saves a kept overlap, excludes the dropped copy and uses batch confirmation', async () => {
  const input = batch({ ...bankLine(), doubts: ['overlap'] }, { ...bankLine(2), doubts: ['overlap'] });
  const { sid, path, lines, row } = await setup(input);
  for (const [i, line] of lines.entries())
    await ok(bank(sid, path + '/decide', { action: 'overlap', lineId: line.id, keep: i === 0 }));
  expect((await bank(sid, path + '/save', { rows: [choice(lines[1]!.id)] })).status).toBe(422);
  const { rows } = await save(sid, path, row);
  await ok(request(sid, 'inbox/confirm-batch', { ids: [rows[0]!.itemId] }));
  expect(await count('personal_transactions')).toBe(1);
  expect(await leave(sid, path)).toEqual({ moved: 0 });
});

it('reopens a left check on another upload without moving earlier items again', async () => {
  const { sid, path } = await setup();
  expect(await leave(sid, path)).toEqual({ moved: 1 });
  await ok(put(sid, path, batch(bankLine(2))));
  expect(await leave(sid, path)).toEqual({ moved: 1 });
  expect(await count('personal_import_items')).toBe(2);
});

it('uses a confirmed inbox title as a sender clue before any more writes to that check', async () => {
  const { sid, path, row } = await setup(batch({ ...bankLine(), direction: 'in', words: 'Example 11' }));
  const { rows } = await save(sid, path, { ...row, categoryId: 'a:cat-other-income' });
  await confirm(sid, rows[0]!.itemId);
  const next = await start(sid);
  const view = await ok<BankCheckView>(
    put(sid, next, batch({ ...bankLine(2), direction: 'in', date: '2026-08-02', words: 'Example 12' })),
  );
  expect(view.lines[0]?.before).toEqual({ title: 'other-income' });
});

it('tags picture imports with kind and bank in GET /inbox and hides expired unconfirmed card shop names', async () => {
  const { sid, path } = await setup(
    batch(
      { ...bankLine(1), words: 'CT tu ··1234 LE VAN TEST toi CUA HANG BA' },
      { ...bankLine(2), kind: 'card', words: 'MOCK COFFEE' },
    ),
  );
  expect(await leave(sid, path)).toEqual({ moved: 2 });
  const live = await ok<{
    imports: { id: string; kind?: string; bank?: string; tags: string[] }[];
    days: { items: { id: string; capture?: { draft: { merchant: string | null }; meta: { bankWords?: string; merchantKey: string | null } } }[] }[];
  }>(request(sid, 'inbox'));
  expect(live.imports).toMatchObject([{ id: path.slice(1), kind: 'pictures', bank: 'VCB', tags: [] }]);
  const liveItems = live.days.flatMap((d) => d.items);
  const liveCard = liveItems.find((i) => i.capture?.draft.merchant === 'MOCK COFFEE');
  expect(liveCard?.capture?.meta.merchantKey).toBe('MOCK COFFEE');

  // After expiry (before hourly purge runs), an unconfirmed card payment loses its shop name and merchantKey
  // both on read and if confirmed through the inbox.
  await run("UPDATE personal_bank_lines SET delete_after = '2000-01-01T00:00:00.000Z'");
  const expired = await ok<typeof live>(request(sid, 'inbox'));
  const expiredCard = expired.days.flatMap((d) => d.items).find((i) => i.id === liveCard!.id);
  expect(expiredCard?.capture?.draft.merchant).toBeNull();
  expect(expiredCard?.capture?.meta.merchantKey).toBeNull();
  expect(expiredCard?.capture?.meta.bankWords).toBeUndefined();

  await ok(
    request(sid, 'planned/' + liveCard!.id + '/confirm', {
      entry: {
        type: 'expense', walletId: 'a:w', categoryId: 'a:cat-food', amount: 50002,
        date: '2026-08-01', time: '12:00', note: null, tags: [],
      },
    }),
  );
  expect(await all('SELECT note FROM personal_transactions')).toEqual([{ note: null }]);
  expect(await count('personal_merchant_memory')).toBe(0);
});
