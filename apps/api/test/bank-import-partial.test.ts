import { expect, it } from 'vitest';
import type { BankCheckView, BankDecision, BankDoubt } from '@cc/core-capture';
import { person } from './bank-check-helpers';
import { bank, bankLine, batch, ok, put, start } from './bank-import-helpers';

const both: BankDoubt[] = ['partial', 'overlap'];
const line = (doubts: BankDoubt[]) => ({ ...bankLine(), doubts });

async function check(doubts: BankDoubt[]) {
  const sid = await person('a');
  const path = await start(sid);
  const send = (d: BankDoubt[], to = path) => ok<BankCheckView>(put(sid, to, batch(line(d))));
  const id = (await send(doubts)).lines[0]!.id;
  const decide = (d: BankDecision) => ok<BankCheckView>(bank(sid, path + '/decide', d));
  return { sid, path, id, send, decide };
}

it('"keep" answers only its own doubt, here and in a new check', async () => {
  const { sid, id, send, decide } = await check(both);
  expect((await decide({ action: 'partial', lineId: id, keep: true })).lines[0]?.doubts).toEqual(['overlap']);
  expect((await send(both)).lines[0]?.doubts).toEqual(['overlap']);
  expect((await send(both, await start(sid))).lines[0]?.doubts).toEqual(['overlap']);
  expect((await decide({ action: 'overlap', lineId: id, keep: true })).lines[0]?.doubts).toEqual([]);
});

it('a removed partly read line stays out while it is partly read, and returns once read whole', async () => {
  const { sid, id, send, decide } = await check(['partial']);
  expect((await decide({ action: 'partial', lineId: id, keep: false })).lines).toEqual([]);
  expect((await send(['partial'])).lines).toEqual([]);
  expect((await send(['partial'], await start(sid))).lines).toEqual([]);
  expect((await send([])).lines[0]).toMatchObject({ doubts: [], state: 'missing' });
  expect((await send([], await start(sid))).lines).toHaveLength(1);
});

it('refuses an answer to a doubt the line does not have', async () => {
  const { sid, path, id } = await check(['overlap']);
  expect((await bank(sid, path + '/decide', { action: 'partial', lineId: id, keep: true })).status).toBe(422);
});
