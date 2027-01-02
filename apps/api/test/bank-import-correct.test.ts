import { env } from 'cloudflare:test';
import { expect, it, vi } from 'vitest';
import type { BankCheckView, BankSaveResult, ImportDetailView, ImportUndoResult } from '@cc/core-capture';
import { all, count, person, run } from './bank-check-helpers';
import { bank, bankLine, batch, budget, ok, put, request, start } from './bank-import-helpers';
import { memberSid } from './helpers';

const ENTRY_DAY = '2026-08-02';

async function setup(wallet: 'a:w' | 'a:w2' = 'a:w', date = ENTRY_DAY) {
  const sid = await person('a');
  await run(`INSERT INTO personal_wallets (id,user_id,name,currency,start_amount,start_date,created_at,updated_at)
    VALUES ('a:w2','a','Other','VND',500000,'2026-01-01','2026-08-01','2026-08-01')`);
  await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
  const made = await ok<{ entry?: { id: string }; entries?: { id: string }[] }>(
    request(sid, 'transactions', {
      type: 'expense', walletId: wallet, amount: 50001, categoryId: 'a:cat-general',
      date, time: '08:15', note: 'Dinner', tags: ['trip'],
    }),
  );
  const path = await start(sid);
  const view = await ok<BankCheckView>(put(sid, path, batch(bankLine())));
  return { sid, path, line: view.lines[0]!, made };
}
const entries = () =>
  all(`SELECT t.wallet_id, t.amount, t.category_id, t.date, t.time, t.note,
    (SELECT count(*) FROM personal_transaction_tags WHERE transaction_id=t.id) AS tags
    FROM personal_transactions t ORDER BY t.id`);
const balances = () =>
  all(`SELECT w.id, w.start_amount + coalesce((SELECT sum(CASE WHEN type='income' THEN amount ELSE -amount END)
    FROM personal_transactions WHERE wallet_id=w.id),0) AS balance FROM personal_wallets w ORDER BY w.id`);
// A wallet an entry only passed through keeps an all-zero row.
const cached = () => all('SELECT * FROM personal_wallet_balances WHERE entry_count<>0 OR personal_net<>0 ORDER BY wallet_id');
const correct = (sid: string, path: string, lineId: string, use: 'date' | 'wallet') =>
  bank(sid, path + '/correct', { lineId, use });
async function undo(sid: string, path: string) {
  for (let i = 0; i < 5; i++) {
    if ((await ok<ImportUndoResult>(request(sid, 'imports' + path + '/undo', {}))).done) return;
  }
  throw new Error('undo did not finish');
}

it.each([
  ['date', 'a:w', ENTRY_DAY, { date: '2026-08-01', time: '12:00', wallet_id: 'a:w' }],
  ['wallet', 'a:w2', '2026-08-01', { date: '2026-08-01', time: '08:15', wallet_id: 'a:w' }],
] as const)('correct: moves the %s; undo restores entry and balances exactly', async (use, wallet, date, expected) => {
  const { sid, path, line } = await setup(wallet, date);
  expect(line.state).toBe('different_' + use);
  const before = [await entries(), await balances(), await cached()];
  const view = await budget('correct', () => ok<BankCheckView>(correct(sid, path, line.id, use)));
  expect(await entries()).toEqual([
    { ...expected, amount: 50001, category_id: 'a:cat-general', note: 'Dinner', tags: 1 },
  ]);
  expect(view.lines[0]?.state).toBe('matched');
  expect(await count('personal_planned_items', "status='confirmed'")).toBe(1);
  expect(await count('personal_import_replaced')).toBe(1);
  expect((await correct(sid, path, line.id, use)).status).toBe(422);
  await undo(sid, path);
  const restored = await entries();
  expect(restored).toEqual(before[0]);
  expect(await balances()).toEqual(before[1]);
  expect((await cached()).map((r) => ({ ...r, updated_at: 0 }))).toEqual(
    (before[2] as Record<string, unknown>[]).map((r) => ({ ...r, updated_at: 0 })),
  );
  expect(await count('personal_planned_items')).toBe(0);
});

it('correct: the line says corrected, not added by this import, also when opened again', async () => {
  const { sid, path, line } = await setup();
  expect(line.corrected).toBe(false);
  const view = await ok<BankCheckView>(correct(sid, path, line.id, 'date'));
  expect(view.lines[0]?.corrected).toBe(true);
  expect((await ok<BankCheckView>(bank(sid, path))).lines[0]?.corrected).toBe(true);
});

it('a line saved as a new entry is added, not corrected', async () => {
  const { sid, path, line } = await setup();
  await run('DELETE FROM personal_transactions');
  const { rows } = await ok<BankSaveResult>(
    bank(sid, path + '/save', { rows: [{ lineId: line.id, walletId: 'a:w', categoryId: 'a:cat-general', toUpdate: false }] }),
  );
  await ok(request(sid, 'inbox/confirm-batch', { ids: [rows[0]!.itemId] }));
  const again = await ok<BankCheckView>(bank(sid, path));
  expect(again.lines[0]).toMatchObject({ added: true, corrected: false });
});

it('correct: an entry on the to-update list stays on it', async () => {
  const { sid, path, line } = await setup();
  await run(`INSERT INTO personal_entries_to_update (user_id,transaction_id,created_at)
    SELECT user_id,id,'2026-08-02' FROM personal_transactions`);
  await ok(correct(sid, path, line.id, 'date'));
  expect(
    await count('personal_entries_to_update', 'transaction_id IN (SELECT id FROM personal_transactions)'),
  ).toBe(1);
});

it('correct: a dismissed item of the same line is reused, one item per reference', async () => {
  const { sid, path, line } = await setup();
  await run("DELETE FROM personal_transactions");
  const { rows } = await ok<BankSaveResult>(
    bank(sid, path + '/save', { rows: [{ lineId: line.id, walletId: 'a:w', categoryId: null, toUpdate: false }] }),
  );
  await run("UPDATE personal_planned_items SET status='dismissed'");
  await run(`INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,category_id,date,time,created_at,updated_at)
    VALUES ('tx','a','a:w','expense',50001,'a:cat-food','2026-08-02','08:15','2026-08-02','2026-08-02')`);
  await ok(correct(sid, path, line.id, 'date'));
  expect(await all('SELECT id, status FROM personal_planned_items')).toEqual([
    { id: rows[0]!.itemId, status: 'confirmed' },
  ]);
});

it('correct: refuses transfers, loan payments and other people\'s entries', async () => {
  const { sid, path, line } = await setup();
  const snapshot = await entries();
  await run("UPDATE personal_transactions SET type='transfer_out', category_id=NULL");
  expect((await correct(sid, path, line.id, 'date')).status).toBe(422);
  await run("UPDATE personal_transactions SET type='expense', category_id='a:cat-general'");
  await run(`INSERT INTO personal_contract_loans (id,user_id,name,principal,start_date,end_date,interest_json,created_at,updated_at)
    VALUES ('loan','a','Loan',1000000,'2026-01-01','2027-01-01','{}','2026-08-02','2026-08-02')`);
  await run(`INSERT INTO personal_contract_loan_payments (id,loan_id,user_id,date,part,amount,transaction_id,source,created_at)
    SELECT 'pay','loan',user_id,date,'principal',amount,id,'wallet','2026-08-02' FROM personal_transactions`);
  expect((await correct(sid, path, line.id, 'date')).status).toBe(422);
  const other = await person('b');
  expect((await correct(other, path, line.id, 'date')).status).toBe(404);
  expect(await entries()).toEqual(snapshot);
  expect(await count('personal_import_replaced')).toBe(0);
});

it('a stale undo request cannot restore a replacement twice', async () => {
  const { sid, path, line } = await setup();
  const before = await entries();
  await ok(correct(sid, path, line.id, 'date'));
  const step = () => request(sid, 'imports' + path + '/undo', {});
  expect((await ok<ImportUndoResult>(step())).done).toBe(false);
  expect(await entries()).toHaveLength(0);
  const write = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
    spy.mockRestore();
    await ok(step());
    return write(statements);
  });
  const stale = await step();
  expect(await entries()).toEqual(before);
  expect(stale.status).toBe(409);
  await undo(sid, path);
  expect(await entries()).toEqual(before);
});

it('undo restores the Other reminder with the entry', async () => {
  const { sid, path, line } = await setup();
  await run(`INSERT INTO personal_entries_to_update (user_id,transaction_id,created_at)
    SELECT user_id,id,'2026-08-02' FROM personal_transactions`);
  await ok(correct(sid, path, line.id, 'date'));
  await undo(sid, path);
  expect(await count('personal_entries_to_update', 'transaction_id IN (SELECT id FROM personal_transactions)')).toBe(1);
});

it('rejects a wallet correction on a date mismatch', async () => {
  const { sid, path, line } = await setup();
  expect((await correct(sid, path, line.id, 'wallet')).status).toBe(422);
  expect(await count('personal_import_replaced')).toBe(0);
});

it('a check decision after comparison rolls back the whole correction', async () => {
  const { sid, path, line } = await setup();
  const before = [await entries(), await cached()];
  const write = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'batch').mockImplementationOnce(async statements => {
    spy.mockRestore();
    await run("UPDATE personal_import_details SET updated_at='2026-08-06'");
    return write(statements);
  });
  expect((await correct(sid, path, line.id, 'date')).status).toBe(409);
  expect([await entries(), await cached()]).toEqual(before);
  expect(await count('personal_import_replaced')).toBe(0);
  expect(await count('personal_planned_items')).toBe(0);
});

it('a personal write during comparison invalidates correction', async () => {
  const { sid, path, line } = await setup();
  const before = await entries();
  const prepare = env.DB.prepare.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'prepare').mockImplementation(query => {
    const stmt = prepare(query);
    if (query.includes('AS corrected')) {
      const bind = stmt.bind.bind(stmt);
      stmt.bind = (...params) => {
        const bound = bind(...params);
        const read = bound.all.bind(bound);
        bound.all = async <T>() => {
          const result = await read<T>();
          await run('UPDATE personal_sync_state SET version=version+1');
          return result;
        };
        return bound;
      };
    }
    return stmt;
  });
  try {
    expect((await correct(sid, path, line.id, 'date')).status).toBe(409);
    expect(await entries()).toEqual(before);
  } finally {
    spy.mockRestore();
  }
});

it.each([true, false])('undo of the original import follows the link (correction undone first %s)', async first => {
  const { sid, path, line } = await setup();
  const original = await start(sid);
  await run(`INSERT INTO personal_planned_items
    (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on,transaction_id)
    SELECT 'original','a','capture','original','2026-08-02','{}','{}','confirmed','2026-08-02',id FROM personal_transactions`);
  await run("INSERT INTO personal_import_items VALUES (?,'original','original','a')", original.slice(1));
  await ok(correct(sid, path, line.id, 'date'));
  if (first) await undo(sid, path);
  await undo(sid, original);
  expect(await entries()).toEqual([]);
  if (!first) await undo(sid, path);
  expect(await entries()).toEqual([]);
});

it.each([true, false])('two successive corrections (newest undone first %s)', async newest => {
  const { sid, path, line } = await setup();
  const before = await entries();
  await ok(correct(sid, path, line.id, 'date'));
  const middle = await entries();
  const second = await start(sid);
  const view = await ok<BankCheckView>(put(sid, second, batch({
    ...bankLine(), refKey: bankLine(2).refKey, date: '2026-08-02',
  })));
  await ok(correct(sid, second, view.lines[0]!.id, 'date'));
  const latest = await entries();
  if (newest) {
    await undo(sid, second);
    expect(await entries()).toEqual(middle);
    await undo(sid, path);
    expect(await entries()).toEqual(before);
  } else {
    const step = await ok<{ kept?: string[] }>(request(sid, 'imports' + path + '/undo', {}));
    expect(step.kept).toEqual(['Dinner']);
    await undo(sid, path);
    expect(await entries()).toEqual(latest);
    await undo(sid, second);
    expect(await entries()).toEqual(middle);
  }
});

it('undoing an older correction between delete and restore never duplicates an entry', async () => {
  const { sid, path, line } = await setup();
  await ok(correct(sid, path, line.id, 'date'));
  const middle = await entries();
  const second = await start(sid);
  const view = await ok<BankCheckView>(put(sid, second, batch({
    ...bankLine(), refKey: bankLine(2).refKey, date: '2026-08-02',
  })));
  await ok(correct(sid, second, view.lines[0]!.id, 'date'));
  await ok(request(sid, 'imports' + second + '/undo', {}));
  expect(await entries()).toEqual([]);
  const step = await ok<{ kept?: string[] }>(request(sid, 'imports' + path + '/undo', {}));
  expect(step.kept).toEqual(['Dinner']);
  await undo(sid, path);
  await undo(sid, second);
  expect(await entries()).toEqual(middle);
});

it.each(['deleted', 'replaced'])('undo does not bring back an entry %s after its correction', async how => {
  const { sid, path, line } = await setup();
  await ok(correct(sid, path, line.id, 'date'));
  const [entry] = await all<{ id: string }>('SELECT id FROM personal_transactions');
  if (how === 'deleted') {
    expect((await request(sid, 'transactions/' + entry!.id, undefined, 'DELETE')).ok).toBe(true);
  } else {
    // A spreadsheet import says it was a transfer between two wallets.
    const sheet = (await start(sid)).slice(1);
    await run("UPDATE personal_imports SET header_fingerprint='sheet' WHERE id=?", sheet);
    await run(`INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on)
      VALUES ('moved','a','capture','moved','2026-08-01',?,?,'waiting','2026-08-01')`,
      JSON.stringify({ type: 'transfer', amount: 50001, currency: 'VND', walletId: 'a:w', categoryId: null,
        merchant: null, occurredAt: '2026-08-01T12:00:00+07:00', time: '12:00', note: null, tags: [] }),
      JSON.stringify({ source: 'sheet', importId: sheet }));
    await ok(request(sid, 'inbox/moved/resolve', { same: true, replace: true, matchKind: 'transaction', matchId: entry!.id,
      entry: { type: 'transfer', fromWalletId: 'a:w', toWalletId: 'a:w2', amountSent: 50001, date: '2026-08-01', time: '12:00' } }));
  }
  const after = [await entries(), await cached()];
  const detail = await ok<ImportDetailView>(request(sid, 'imports' + path));
  expect(detail.undoPreview).toMatchObject({ confirmed: 0, replaced: 0 });
  await undo(sid, path);
  expect([await entries(), await cached()]).toEqual(after);
  expect(await count('personal_import_replaced', "import_id='" + path.slice(1) + "'")).toBe(0);
});

it('correct stays within 50 queries for a person in a group, with an earlier decision, item and reminder', async () => {
  const { sid, path, line } = await setup();
  await memberSid('m', 'Minh');
  await run(`INSERT INTO trips (id,name,preset,currency,fewest_transfers,organiser_user_id,group_token,view_token,version,created_at)
    VALUES ('t','Badminton','trip','VND',1,'a','g','v',0,'2026-07-20')`);
  await run(`INSERT INTO participants (id,trip_id,name,normalized_name,user_id,status,sort_order,created_at)
    VALUES ('ta','t','Owen','owen','a','active',0,'2026-07-20'),('tm','t','Minh','minh','m','active',1,'2026-07-20')`);
  await run("INSERT INTO personal_entries_to_update SELECT user_id,id,'2026-08-02' FROM personal_transactions");
  await run(`INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on,transaction_id)
    SELECT 'earlier','a','capture','earlier','2026-08-02','{}','{}','confirmed','2026-08-02',id FROM personal_transactions`);
  await run(`INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on)
    VALUES ('own','a','capture',?,'2026-08-02','{}','{}','dismissed','2026-08-02')`, bankLine().refKey);
  await run(`UPDATE personal_bank_lines SET kind='card', not_same='["item:other"]'`);
  expect((await budget('correct', () => correct(sid, path, line.id, 'date'))).status).toBe(200);
});

it('correct stays within 50 queries even when reusing an earlier import item and writing a checked-up-to mark', async () => {
  const { sid } = await setup();
  await memberSid('m', 'Minh');
  await run(`INSERT INTO trips (id,name,preset,currency,fewest_transfers,organiser_user_id,group_token,view_token,version,created_at)
    VALUES ('t','Badminton','trip','VND',1,'a','g','v',0,'2026-07-20')`);
  await run(`INSERT INTO participants (id,trip_id,name,normalized_name,user_id,status,sort_order,created_at)
    VALUES ('ta','t','Owen','owen','a','active',0,'2026-07-20'),('tm','t','Minh','minh','m','active',1,'2026-07-20')`);
  // A second matched line on the same check writes a checked-up-to mark.
  await ok(
    request(sid, 'transactions', {
      type: 'expense', walletId: 'a:w', amount: 50002, categoryId: 'a:cat-general',
      date: '2026-07-31', time: '12:00', note: 'Older', tags: [],
    }),
  );
  const olderImport = (await start(sid)).slice(1);
  const path = await start(sid);
  const view = await ok<BankCheckView>(
    put(sid, path, batch(bankLine(1), { ...bankLine(2), date: '2026-07-31', time: '12:00:00' })),
  );
  const diffLine = view.lines.find((l) => l.amount === 50001)!;
  await run("INSERT INTO personal_entries_to_update SELECT user_id,id,'2026-08-02' FROM personal_transactions WHERE amount=50001");
  await run(`INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on,transaction_id)
    SELECT 'earlier','a','capture','earlier','2026-08-02','{}','{}','confirmed','2026-08-02',id FROM personal_transactions WHERE amount=50001`);
  await run(`INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on)
    VALUES ('own','a','capture',?,'2026-08-02','{}','{}','dismissed','2026-08-02')`, bankLine(1).refKey);
  await run("INSERT INTO personal_import_items (import_id,item_id,ref_key,user_id) VALUES (?,'own',?,'a')", olderImport, bankLine(1).refKey);
  await run(`UPDATE personal_bank_lines SET kind='card', not_same='["item:other"]' WHERE id=?`, diffLine.id);

  expect((await budget('correct with mark', () => correct(sid, path, diffLine.id, 'date'), 49)).status).toBe(200);
  expect(await all("SELECT import_id FROM personal_import_items WHERE item_id='own'")).toEqual([
    { import_id: path.slice(1) },
  ]);
  expect(await count('personal_bank_checked', `import_id='${path.slice(1)}'`)).toBe(1);
});

it('undo preview leaves out a corrected entry that a later check corrected again', async () => {
  const { sid, path, line } = await setup();
  await ok(correct(sid, path, line.id, 'date'));
  const second = await start(sid);
  const view = await ok<BankCheckView>(put(sid, second, batch({
    ...bankLine(), refKey: bankLine(2).refKey, date: '2026-08-02',
  })));
  await ok(correct(sid, second, view.lines[0]!.id, 'date'));

  const olderDetail = await ok<ImportDetailView>(request(sid, 'imports' + path));
  const newerDetail = await ok<ImportDetailView>(request(sid, 'imports' + second));
  expect(olderDetail.undoPreview.replaced).toBe(0);
  expect(newerDetail.undoPreview.replaced).toBe(1);
});

it('undo of an ordinary import does not read every replaced entry again for each waiting item', async () => {
  const { sid } = await setup();
  const sheet = (await start(sid)).slice(1);
  await run("UPDATE personal_imports SET header_fingerprint='sheet' WHERE id=?", sheet);
  await run(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<300)
    INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on)
    SELECT 'p'||i,'a','capture','p'||i,'2026-08-02','{}','{}','waiting','2026-08-02' FROM n`);
  await run("INSERT INTO personal_import_items (import_id,item_id,ref_key,user_id) SELECT ?,id,id,'a' FROM personal_planned_items", sheet);
  // Another person's, in an import of their own.
  await person('b');
  const other = (await start(await memberSid('b'))).slice(1);
  await run(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<300)
    INSERT INTO personal_import_replaced (import_id,item_id,user_id,snapshot,created_at) SELECT ?,'x'||i,'b','{}','2026-08-02' FROM n`, other);
  let reads = 0;
  const prepare = env.DB.prepare.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'prepare').mockImplementation(query => {
    const stmt = prepare(query);
    if (!query.includes("'$.links') link")) return stmt;
    const bind = stmt.bind.bind(stmt);
    stmt.bind = (...params) => {
      const bound = bind(...params);
      const raw = bound.raw.bind(bound);
      bound.raw = (async () => {
        reads += (await bound.all()).meta.rows_read;
        return raw();
      }) as typeof bound.raw;
      return bound;
    };
    return stmt;
  });
  try {
    await ok(request(sid, 'imports/' + sheet + '/undo', {}));
  } finally {
    spy.mockRestore();
  }
  expect(reads).toBeGreaterThan(300);
  expect(reads).toBeLessThan(3000);
});
