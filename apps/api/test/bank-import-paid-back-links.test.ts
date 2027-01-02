import { describe, expect, it } from 'vitest';
import type { BankCheckView, ImportGroupPayment } from '@cc/core-capture';
import { person, run } from './bank-check-helpers';
import { bank, bankLine, batch, ok, put, request, start } from './bank-import-helpers';
import { memberSid } from './helpers';

const NOW = '2026-07-20T00:00:00.000Z';
const income = (amount = 240000) => ({ ...bankLine(), direction: 'in' as const, amount });

async function group(id: string, name: string, owed: number) {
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
  await run(
    `INSERT INTO transactions (id,root_id,parent_id,is_latest,trip_id,type,description,amount,currency,spent_on,payer_id,split_mode,status,created_by_participant_id,created_at,updated_at)
     VALUES (?,?,NULL,1,?,'expense','x',?,'VND','2026-07-10',?,'equal','approved',?,?,?)`,
    id + '-e', id + '-e', id, owed * 2, id + '-a', id + '-a', NOW, NOW,
  );
  for (const p of [id + '-a', id + '-m']) {
    await run('INSERT INTO transaction_shares (transaction_id,participant_id,input_value,amount) VALUES (?,?,1,?)', id + '-e', p, owed);
  }
}

async function setup(groups: [string, number][]) {
  const sid = await person('a');
  await memberSid('m', 'Minh');
  for (const [i, [name, owed]] of groups.entries()) await group('t' + i, name, owed);
  await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
  const path = await start(sid);
  const view = await ok<BankCheckView>(put(sid, path, batch(income())));
  return { sid, path, lineId: view.lines[0]!.id };
}

async function paid(sid: string, path: string, lineId: string, tripId: string | null) {
  const callPay = () => bank(sid, path + '/paid-back', { lineId, personKey: 'u:m', tripId });
  let res = await callPay();
  if (res.status === 409 && (await res.clone().text()).includes('TRY_AGAIN')) res = await callPay();
  return (await ok<{ payments: ImportGroupPayment[] }>(Promise.resolve(res))).payments;
}

describe('paid-back outstanding wallet links', () => {
  it('reports unlinked payment ids for a single group payment and clears once linked', async () => {
    const { sid, path, lineId } = await setup([['Badminton', 240000]]);
    const [p1] = await paid(sid, path, lineId, 't0');

    const before = await ok<BankCheckView>(bank(sid, path));
    expect(before.lines[0]?.unlinkedPayments).toEqual([p1!.paymentId]);

    await ok(request(sid, `group-links/${p1!.paymentId}`, { walletId: 'a:w' }, 'PUT'));
    const after = await ok<BankCheckView>(bank(sid, path));
    expect(after.lines[0]?.unlinkedPayments).toBeUndefined();
  });

  it('reports only the still-unlinked payment id when a split settlement across two groups is half-linked', async () => {
    const { sid, path, lineId } = await setup([['Badminton', 140000], ['Dinner', 100000]]);
    const [p1, p2] = await paid(sid, path, lineId, null);

    const noneLinked = await ok<BankCheckView>(bank(sid, path));
    expect(noneLinked.lines[0]?.unlinkedPayments?.sort()).toEqual([p1!.paymentId, p2!.paymentId].sort());

    // Link only the first payment; the second was interrupted
    await ok(request(sid, `group-links/${p1!.paymentId}`, { walletId: 'a:w' }, 'PUT'));
    const halfLinked = await ok<BankCheckView>(bank(sid, path));
    expect(halfLinked.lines[0]?.unlinkedPayments).toEqual([p2!.paymentId]);

    // Link the second payment -> nothing left to link
    await ok(request(sid, `group-links/${p2!.paymentId}`, { walletId: 'a:w' }, 'PUT'));
    const allLinked = await ok<BankCheckView>(bank(sid, path));
    expect(allLinked.lines[0]?.unlinkedPayments).toBeUndefined();
  });

  it.each([
    ['left', "UPDATE participants SET status='left' WHERE id='t0-a'"],
    ['deleted', "UPDATE trips SET delete_after='2099-01-01T00:00:00.000Z' WHERE id='t0'"],
  ])('offers no wallet link for a payment of a group that was %s, as linking it would always fail', async (_, change) => {
    const { sid, path, lineId } = await setup([['Badminton', 240000]]);
    const [p1] = await paid(sid, path, lineId, 't0');
    await run(change);

    expect((await request(sid, `group-links/${p1!.paymentId}`, { walletId: 'a:w' }, 'PUT')).status).toBe(404);
    const view = await ok<BankCheckView>(bank(sid, path));
    expect(view.lines[0]?.state).toBe('matched');
    expect(view.lines[0]?.unlinkedPayments).toBeUndefined();
  });
});
