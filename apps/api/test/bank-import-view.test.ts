import { expect, it } from 'vitest';
import type { BankCheckView, BankDecision, ImportView } from '@cc/core-capture';
import { merchantKey } from '@cc/api-domain';
import { all, count, person, run } from './bank-check-helpers';
import { memberSid } from './helpers';
import { bank, bankLine, batch, ok, put, request, start } from './bank-import-helpers';

async function setup() {
  const sid = await person('a');
  const path = await start(sid);
  const decide = (d: BankDecision) => ok<BankCheckView>(bank(sid, path + '/decide', d));
  const read = () => ok<BankCheckView>(bank(sid, path));
  const wallet = () => decide({ action: 'wallet', last4: '1234', walletId: 'a:w' });
  return { sid, path, decide, read, wallet };
}
const entry = (n = 1, date = '2026-08-01', type = 'expense') =>
  run(
    `INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,category_id,date,time,note,created_at,updated_at)
   VALUES (?,'a','a:w',?,?,'a:cat-food',?,'12:01','Dinner',?,?)`,
    'tx' + n,
    type,
    50000 + n,
    date,
    date,
    date,
  );

it('compares on each device, without writing on GET, and identifies the import in list and detail', async () => {
  const { sid, path, read, wallet } = await setup();
  const first = await ok<BankCheckView>(put(sid, path, batch(bankLine())));
  expect(first.lines[0]?.state).toBe('missing');
  await wallet();
  const before = await all('SELECT * FROM personal_bank_lines');
  await entry();
  const view = await read();
  expect(view.lines[0]).toMatchObject({ state: 'matched', match: { id: 'tx1', editable: true, walletName: 'Bank' } });
  expect(await ok(bank(await memberSid('a'), path))).toEqual(view);
  expect(await all('SELECT * FROM personal_bank_lines')).toEqual(before);
  expect(await count('personal_bank_checked')).toBe(0);
  const list = await ok<{ imports: ImportView[] }>(request(sid, 'imports'));
  expect(list.imports[0]).toMatchObject({ kind: 'pictures', check: { read: 1, missing: 1 } });
  expect(await ok(request(sid, 'imports' + path))).toMatchObject(list.imports[0]!);
});

it('rejects access to another owner and hidden fields', async () => {
  const { sid, path } = await setup();
  const other = await person('b');
  for (const [suffix, method] of [
    ['', 'GET'],
    ['/lines', 'PUT'],
    ['/differences', 'PUT'],
    ['/decide', 'POST'],
    ['/check', 'DELETE'],
  ] as const) {
    expect((await bank(other, path + suffix, method === 'GET' ? undefined : {}, method)).status).toBe(404);
  }
  expect(
    (await bank(sid, path + '/decide', { action: 'wallet', last4: '1234', walletId: 'a:w', balance: 1 })).status,
  ).toBe(422);
  expect((await bank(sid, path + '/decide', { action: 'wallet', last4: '1234', walletId: 'b:w' })).status).toBe(422);
});

it('persists match decisions across readings and imports', async () => {
  const { sid, path, wallet, decide, read } = await setup();
  await entry(1, '2026-08-02');
  await put(sid, path, batch(bankLine()));
  const line = (await wallet()).lines[0]!;
  expect(line.state).toBe('different_date');
  const target = { lineId: line.id, matchKind: 'transaction' as const, matchId: 'tx1' };
  expect((await decide({ ...target, action: 'keep_mine' })).lines[0]?.state).toBe('matched');
  expect((await decide({ ...target, action: 'not_same' })).lines[0]?.state).toBe('missing');
  expect((await read()).lines[0]?.state).toBe('missing');
  const next = await start(sid);
  expect((await ok<BankCheckView>(put(sid, next, batch(bankLine())))).lines[0]?.state).toBe('missing');
});

it('keeps each confirmed field and resolves only its own doubt', async () => {
  const { sid, path, decide } = await setup();
  const input = batch({ ...bankLine(), doubts: ['amount', 'account', 'moment', 'direction'] });
  const lineId = (await ok<BankCheckView>(put(sid, path, input))).lines[0]!.id;
  expect((await decide({ lineId, action: 'amount', amount: 77 })).lines[0]?.doubts).toEqual([
    'account',
    'moment',
    'direction',
  ]);
  await decide({ lineId, action: 'moment', date: '2026-08-03', time: '10:30:00' });
  await decide({ lineId, action: 'direction', direction: 'in' });
  await decide({ lineId, action: 'account', last4: '5555' });
  expect((await ok<BankCheckView>(put(sid, path, input))).lines[0]).toMatchObject({
    amount: 77,
    date: '2026-08-03',
    time: '10:30:00',
    direction: 'in',
    last4: '5555',
    doubts: [],
  });
});

it('keeps or drops only the exact overlap key on retry and in a new import', async () => {
  const { sid, path, decide } = await setup();
  const copy = (n: number) => ({ ...bankLine(), refKey: bankLine().refKey + '#' + n, doubts: ['overlap' as const] });
  const input = batch(copy(2), copy(3));
  const { lines } = await ok<BankCheckView>(put(sid, path, input));
  await decide({ action: 'overlap', lineId: lines[0]!.id, keep: true });
  await decide({ action: 'overlap', lineId: lines[1]!.id, keep: false });
  for (const p of [path, await start(sid)]) {
    const view = await ok<BankCheckView>(put(sid, p, batch(...input.lines, copy(4))));
    expect(view.lines.map((l) => [l.refKey, l.doubts])).toEqual([
      [copy(2).refKey, []],
      [copy(4).refKey, ['overlap']],
    ]);
    expect(view.import.check?.read).toBe(2);
  }
});

it('advances through an accepted gap, stops for unread cards, retains only summaries after expiry', async () => {
  const { sid, path, wallet, decide, read } = await setup();
  await entry();
  const gap = {
    id: 'gap',
    from: '2026-08-01T10:00:00',
    to: '2026-08-01T12:00:00',
    amount: 20,
    hint: false,
    last4: '1234',
  };
  const input = { ...batch(bankLine()), gaps: [gap] };
  await put(sid, path, input);
  expect((await wallet()).checkedUpTo).toEqual([]);
  expect((await decide({ action: 'accept_gap', gapId: 'gap' })).checkedUpTo).toEqual([{ walletId: 'a:w', at: gap.to }]);
  expect(await count('personal_bank_checked')).toBe(1);
  expect((await ok<BankCheckView>(put(sid, path, { ...input, unreadCards: 1 }))).checkedUpTo).toEqual([]);
  const differences = [{ last4: '1234', at: gap.to, amount: 20, unexplained: 0 }];
  expect((await bank(sid, path + '/differences', { differences }, 'PUT')).status).toBe(204);
  expect(
    await all(
      "SELECT json_extract(gaps,'$[0].walletId') AS g,json_extract(differences,'$[0].walletId') AS d FROM personal_import_details",
    ),
  ).toEqual([{ g: 'a:w', d: 'a:w' }]);
  await run("UPDATE personal_import_details SET keep_until='2000-01-01'");
  expect(await read()).toMatchObject({
    removed: true,
    lines: [],
    differences,
    import: { check: { read: 1, removed: true } },
  });
});

it('shows card memory, nearby entries and the earlier sender title without assigning a shop to a transfer', async () => {
  const { sid, path, wallet } = await setup();
  await run(
    "INSERT INTO personal_merchant_memory VALUES ('a',?,'midday','a:cat-food','a:w',4,'2026-08-01')",
    merchantKey('River Cafe'),
  );
  await entry(3, '2026-07-31', 'income');
  await entry(8);
  await put(sid, path, batch({ ...bankLine(3), date: '2026-07-31', direction: 'in', words: 'Ríver Cafe 1' }));
  await wallet();
  const view = await ok<BankCheckView>(
    put(
      sid,
      await start(sid),
      batch(bankLine(), { ...bankLine(2), kind: 'card' }, { ...bankLine(4), direction: 'in' }),
    ),
  );
  expect(view.lines[0]).toMatchObject({ usual: null, nearby: [{ title: 'Dinner', time: '12:01' }] });
  expect(view.lines[1]?.usual).toEqual({ categoryId: 'a:cat-food', count: 4 });
  expect(view.lines[2]?.before).toEqual({ title: 'Dinner' });
});
