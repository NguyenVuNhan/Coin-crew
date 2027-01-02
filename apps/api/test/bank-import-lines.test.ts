import { env } from 'cloudflare:test';
import { setSharing } from './personal-helpers';
import type { BankCheckView, BankSaveResult } from '@cc/core-capture';
import { expect, it, vi } from 'vitest';
import { all, count, person, run } from './bank-check-helpers';
import { bank, bankLine, batch, budget, ok, request, put, start } from './bank-import-helpers';

it.each(['balance', 'balanceAfter', 'account', 'picture', 'image', 'fileName', 'password', 'anythingElse'])(
  'rejects %s and writes nothing',
  async (key) => {
    const sid = await person('a');
    const path = await start(sid);
    const line = { ...bankLine(), [key]: 'secret' };
    expect((await put(sid, path, batch(bankLine(2), line))).status).toBe(422);
    expect(await count('personal_bank_lines')).toBe(0);
    expect(await count('personal_capture_counters')).toBe(0);
  },
);

it('checks the envelope, gaps, differences and unsafe bank text', async () => {
  const sid = await person('a');
  expect((await bank(sid, '', { kind: 'pictures', requestId: 'r', picture: 1 })).status).toBe(422);
  expect(await count('personal_imports')).toBe(0);
  const path = await start(sid);
  const input = batch(bankLine());
  const gap = {
    id: 'gap',
    last4: '1234',
    amount: 55,
    from: '2026-08-01T10:00:00',
    to: '2026-08-01T12:00:00',
    hint: false,
  };
  for (const body of [
    { ...input, password: 1 },
    { ...input, gaps: [{ ...gap, balance: 5 }] },
    ...[
      { words: 'abc123456' },
      { last4: '1234567890' },
      { code: '001234567' },
      { words: 'Số dư 500' },
      { refKey: bankLine().refKey + '#01' },
      { doubts: [{}] },
      { words: 'x'.repeat(201) },
      { code: 'x'.repeat(65) },
    ].map((patch) => ({ ...input, lines: [{ ...bankLine(), ...patch }] })),
  ]) {
    expect((await put(sid, path, body)).status).toBe(422);
  }
  expect(
    (
      await bank(
        sid,
        path + '/differences',
        {
          differences: [{ last4: '1234', amount: 55, unexplained: 1, at: gap.from, balance: 5 }],
        },
        'PUT',
      )
    ).status,
  ).toBe(422);
  expect(await count('personal_bank_lines')).toBe(0);
});

it('keeps the listed fields, a common deadline and confirmed values on retries', async () => {
  const sid = await person('a');
  const path = await start(sid, 'one');
  expect(await start(sid, 'one')).toBe(path);
  const input = { ...batch(bankLine()), last: false };
  for (let i = 0; i < 2; i++) expect((await put(sid, path, input)).status).toBe(204);
  const [detail] = await all<{ keep_until: string; created_at: string }>('SELECT * FROM personal_import_details');
  expect(Date.parse(detail!.keep_until) - Date.parse(detail!.created_at)).toBe(90 * 86400000);
  const { refKey, doubts, ...fields } = bankLine();
  expect(await all('SELECT * FROM personal_bank_lines')).toMatchObject([
    { ...fields, ref_key: refKey, doubts: JSON.stringify(doubts), confirmed: '[]', delete_after: detail!.keep_until },
  ]);
  await run('UPDATE personal_bank_lines SET confirmed = ?', '["amount"]');
  expect(
    (await put(sid, path, batch({ ...bankLine(), amount: 7, words: 'Updated', doubts: ['amount', 'moment'] }))).status,
  ).toBe(200);
  expect(await all('SELECT amount, words, doubts FROM personal_bank_lines')).toEqual([
    { amount: 50001, words: 'Updated', doubts: '["moment"]' },
  ]);
  expect(await all("SELECT count FROM personal_capture_counters WHERE scope = 'import:all'")).toEqual([{ count: 1 }]);
});

it('200 lines stay within budget and the daily limit rejects a whole part', async () => {
  const sid = await person('a');
  const path = await start(sid);
  const input = batch(...Array.from({ length: 200 }, (_, i) => bankLine(i)));
  expect((await budget('200 lines', () => put(sid, path, input))).status).toBe(200);
  await run("UPDATE personal_capture_counters SET count = 2500 WHERE scope = 'import:user:a'");
  expect((await put(sid, path, batch(bankLine(999), { ...bankLine(), words: 'Rejected' }))).status).toBe(429);
  expect(await count('personal_bank_lines')).toBe(200);
  expect(await count('personal_bank_lines', "words='Rejected'")).toBe(0);
  expect((await put(sid, path, input)).status).toBe(200);
});

it('never shares bank lines even with consent and keys, and undoes entries, words, marks and balances', async () => {
  const sid = await person('a');
  await setSharing('a', { messages: 'yes', samples: 'yes', bookingPictures: 'yes' });
  await run("INSERT INTO personal_wallet_balances (wallet_id,user_id,updated_at) VALUES ('a:w','a','2026-08-01')");
  const spy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected request'));
  try {
    const path = await start(sid);
    const { lines } = await ok<BankCheckView>(put(sid, path, batch(bankLine())));
    const { rows } = await ok<BankSaveResult>(
      bank(sid, path + '/save', {
        rows: [
          {
            lineId: lines[0]!.id,
            walletId: 'a:w',
            categoryId: 'a:cat-food',
            toUpdate: false,
          },
        ],
      }),
    );
    for (const table of ['personal_capture_raw', 'personal_capture_ai_queue', 'capture_samples'])
      expect(await count(table)).toBe(0);
    await ok(request(sid, 'planned/' + rows[0]!.itemId + '/confirm', {}));
    for (const table of ['personal_capture_raw', 'personal_capture_ai_queue', 'capture_samples'])
      expect(await count(table)).toBe(0);
    await ok(bank(sid, path + '/decide', { action: 'wallet', last4: '1234', walletId: 'a:w' }));
    expect(await count('personal_bank_checked')).toBe(1);
    expect(await all('SELECT personal_net FROM personal_wallet_balances')).toEqual([{ personal_net: -50001 }]);
    for (let n = 0; n < 5; n++)
      if ((await ok<{ done: boolean }>(request(sid, 'imports' + path + '/undo', {}))).done) break;
    for (const table of [
      'personal_transactions',
      'personal_bank_lines',
      'personal_bank_checked',
      'personal_planned_items',
      'personal_capture_raw',
      'personal_capture_ai_queue',
      'capture_samples',
    ])
      expect(await count(table)).toBe(0);
    expect(await all('SELECT personal_net FROM personal_wallet_balances')).toEqual([{ personal_net: 0 }]);
    expect(spy).not.toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
});

it('rolls back a racing upload when another import used the last daily slot', async () => {
  const sid = await person('a');
  const path = await start(sid);
  await put(sid, path, batch(bankLine()));
  const batchWrite = env.DB.batch.bind(env.DB);
  const spy = vi.spyOn(env.DB, 'batch').mockImplementationOnce(async (statements) => {
    await run("UPDATE personal_capture_counters SET count=6000 WHERE scope='import:all'");
    return batchWrite(statements);
  });
  try {
    expect((await put(sid, path, batch(bankLine(2)))).status).toBe(429);
    expect(await count('personal_bank_lines')).toBe(1);
    expect(await all("SELECT count FROM personal_capture_counters WHERE scope='import:user:a'")).toEqual([
      { count: 1 },
    ]);
  } finally {
    spy.mockRestore();
  }
});
