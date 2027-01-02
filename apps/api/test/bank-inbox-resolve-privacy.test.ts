import { describe, expect, it } from 'vitest';
import type { BankCheckView } from '@cc/core-capture';
import { all, person, run } from './bank-check-helpers';
import { bank, bankLine, batch, ok, put, request, start } from './bank-import-helpers';

const leave = (sid: string, path: string) => ok<{ moved: number }>(bank(sid, path + '/leave', undefined, 'POST'));
const confirm = (sid: string, itemId: string, body: unknown = {}) =>
  ok<{ ok: true; transactionId: string }>(request(sid, 'planned/' + itemId + '/confirm', body));
const resolve = (sid: string, itemId: string, body: unknown) =>
  ok<{ ok: true }>(request(sid, 'inbox/' + itemId + '/resolve', body));

async function seedPictureCardItem(sid: string, time: string, words = 'CANARY SHOP', n = 1) {
  const path = await start(sid);
  await ok<BankCheckView>(
    put(sid, path, batch({ ...bankLine(n), kind: 'card', time, words, amount: 50000 + n })),
  );
  await leave(sid, path);
  const [row] = await all<{ id: string }>(
    "SELECT id FROM personal_planned_items WHERE json_extract(meta, '$.importId') = ?",
    path.slice(1),
  );
  return { path, itemId: row!.id };
}

async function seedOtherCaptureItem(id: string, occurredAt: string, merchant: string | null = null, amount = 50001) {
  await run(
    `INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on)
     VALUES (?,'a','capture',?,'2026-08-01',?,'{"source":"notif:VCB"}','waiting','2026-08-01')`,
    id,
    'notif:' + id,
    JSON.stringify({
      type: 'expense',
      amount,
      currency: 'VND',
      walletId: 'a:w',
      categoryId: 'a:cat-food',
      merchant,
      occurredAt,
      time: occurredAt.slice(11, 16),
      note: null,
      tags: [],
    }),
  );
}

async function setupUser() {
  const sid = await person('a');
  await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
  return sid;
}

describe('inbox resolution with unconfirmed picture card shop names', () => {
  it('never copies an unconfirmed picture merchant into an earlier non-picture keeper', async () => {
    const sid = await setupUser();
    const { path, itemId: picId } = await seedPictureCardItem(sid, '12:05:00');
    await seedOtherCaptureItem('other-earlier', '2026-08-01T05:00:00.000Z');

    await resolve(sid, picId, { matchKind: 'item', matchId: 'other-earlier', same: true });

    const [keeper] = await all<{ draft: string }>(
      'SELECT draft FROM personal_planned_items WHERE id = ?',
      'other-earlier',
    );
    expect(JSON.parse(keeper!.draft).merchant).toBeNull();

    const del = await bank(sid, path + '/check', undefined, 'DELETE');
    expect(del.status).toBe(204);

    const confirmed = await confirm(sid, 'other-earlier');
    const [tx] = await all<{ note: string | null }>(
      'SELECT note FROM personal_transactions WHERE id = ?',
      confirmed.transactionId,
    );
    expect(tx!.note).toBeNull();

    const learned = await ok<{ merchants: { merchantKey: string }[] }>(request(sid, 'inbox/learned'));
    expect(learned.merchants).toEqual([]);
  });

  it('scrubs an earlier picture keeper on check delete before confirmation and learned memory reads', async () => {
    const sid = await setupUser();
    const { path, itemId: picId } = await seedPictureCardItem(sid, '12:00:00');
    await seedOtherCaptureItem('other-later', '2026-08-01T05:05:00.000Z');

    await resolve(sid, 'other-later', { matchKind: 'item', matchId: picId, same: true });

    const del = await bank(sid, path + '/check', undefined, 'DELETE');
    expect(del.status).toBe(204);

    const confirmed = await confirm(sid, picId);
    const [tx] = await all<{ note: string | null }>(
      'SELECT note FROM personal_transactions WHERE id = ?',
      confirmed.transactionId,
    );
    expect(tx!.note).toBeNull();

    const learned = await ok<{ merchants: { merchantKey: string }[] }>(request(sid, 'inbox/learned'));
    expect(learned.merchants).toEqual([]);
  });

  it('hides an expired picture card merchant when resolving against a transaction before cleanup', async () => {
    const sid = await setupUser();
    const { itemId: picId } = await seedPictureCardItem(sid, '12:00:00');
    await run(
      `INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,category_id,date,time,note,created_at,updated_at)
       VALUES ('tx-blank','a','a:w','expense',50001,'a:cat-food','2026-08-01','12:00',NULL,'2026-08-01','2026-08-01')`,
    );
    await run("UPDATE personal_bank_lines SET delete_after = '2000-01-01T00:00:00.000Z'");

    await resolve(sid, picId, { matchKind: 'transaction', matchId: 'tx-blank', same: true });

    const [tx] = await all<{ note: string | null }>(
      "SELECT note FROM personal_transactions WHERE id = 'tx-blank'",
    );
    expect(tx!.note).toBeNull();
  });

  it('hides an expired picture card merchant when resolving against another waiting item (both keeper orders)', async () => {
    const sid = await setupUser();

    // Order A: expired picture item is keeper, later non-picture item is dismissed
    const { itemId: picId } = await seedPictureCardItem(sid, '12:00:00');
    await seedOtherCaptureItem('other-later', '2026-08-01T05:05:00.000Z');
    await run("UPDATE personal_bank_lines SET delete_after = '2000-01-01T00:00:00.000Z'");

    await resolve(sid, 'other-later', { matchKind: 'item', matchId: picId, same: true });

    const inbox = await ok<{ days: { items: { id: string; capture?: { draft: { merchant: string | null } } }[] }[] }>(
      request(sid, 'inbox'),
    );
    const liveKeeper = inbox.days.flatMap((d) => d.items).find((i) => i.id === picId);
    expect(liveKeeper?.capture?.draft.merchant).toBeNull();

    const confirmed = await confirm(sid, picId);
    const [tx] = await all<{ note: string | null }>(
      'SELECT note FROM personal_transactions WHERE id = ?',
      confirmed.transactionId,
    );
    expect(tx!.note).toBeNull();

    // Order B: earlier non-picture item is keeper, expired picture item is dismissed
    const { itemId: picId2 } = await seedPictureCardItem(sid, '12:10:00', 'CANARY SHOP', 2);
    await seedOtherCaptureItem('other-earlier-exp', '2026-08-01T05:08:00.000Z', null, 50002);
    await run("UPDATE personal_bank_lines SET delete_after = '2000-01-01T00:00:00.000Z'");

    await resolve(sid, picId2, { matchKind: 'item', matchId: 'other-earlier-exp', same: true });

    const [keeperB] = await all<{ draft: string }>(
      'SELECT draft FROM personal_planned_items WHERE id = ?',
      'other-earlier-exp',
    );
    expect(JSON.parse(keeperB!.draft).merchant).toBeNull();

    const confirmedB = await confirm(sid, 'other-earlier-exp');
    const [txB] = await all<{ note: string | null }>(
      'SELECT note FROM personal_transactions WHERE id = ?',
      confirmedB.transactionId,
    );
    expect(txB!.note).toBeNull();

    const learned = await ok<{ merchants: { merchantKey: string }[] }>(request(sid, 'inbox/learned'));
    expect(learned.merchants).toEqual([]);
  });

  it('still copies a non-picture merchant to a keeper with no merchant', async () => {
    const sid = await setupUser();
    await seedOtherCaptureItem('notif-earlier', '2026-08-01T05:00:00.000Z', null);
    await seedOtherCaptureItem('notif-later', '2026-08-01T05:05:00.000Z', 'Normal Cafe');

    await resolve(sid, 'notif-later', { matchKind: 'item', matchId: 'notif-earlier', same: true });

    const [keeper] = await all<{ draft: string }>(
      'SELECT draft FROM personal_planned_items WHERE id = ?',
      'notif-earlier',
    );
    expect(JSON.parse(keeper!.draft).merchant).toBe('Normal Cafe');
  });
});
