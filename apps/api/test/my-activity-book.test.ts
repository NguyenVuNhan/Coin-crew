import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import {
  isBookActivity,
  type ActivityFilter,
  type BookActivityItem,
  type MyActivityItem,
  type MyActivityPage,
  type PersonalActivityAction,
  type PersonalActivityDetails,
  type PersonalActivityOrigin,
} from '@cc/core';
import { call, json, memberSid, seedUser, U } from './helpers';
import { switchOn } from './personal-helpers';

const NOW = '2026-10-20T00:00:00.000Z';

function trip(id: string, preset: string, organiser: string = U.an, archivedAt: string | null = null) {
  return env.DB.prepare(
    "INSERT INTO trips (id, name, preset, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at, archived_at) VALUES (?, ?, ?, 'VND', 1, ?, ?, ?, 0, ?, ?)",
  ).bind(id, `Trip ${id}`, preset, organiser, `g-${id}`, `v-${id}`, NOW, archivedAt);
}

function person(id: string, tripId: string, name: string, userId: string | null, sort: number, status = 'active') {
  return env.DB.prepare(
    'INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, tripId, name, name.toLowerCase(), userId, status, sort, NOW);
}

function act(
  id: string,
  tripId: string,
  createdAt: string,
  actorParticipantId: string | null,
  action = 'expense_added',
  details: Record<string, unknown> = {},
  actorUserId: string | null = null,
) {
  return env.DB.prepare(
    'INSERT INTO activity (id, trip_id, actor_participant_id, actor_user_id, actor_device, action, details_json, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)',
  ).bind(id, tripId, actorParticipantId, actorUserId, action, JSON.stringify(details), createdAt);
}

interface BookActOpts {
  id: string;
  userId?: string;
  action?: PersonalActivityAction;
  origin?: PersonalActivityOrigin;
  transactionId?: string | null;
  batchRef?: string | null;
  details?: PersonalActivityDetails;
  actorDevice?: string | null;
  createdAt: string;
}

const SAMPLE_ENTRY: PersonalActivityDetails = {
  entry: {
    type: 'expense',
    amount: 55000,
    currency: 'VND',
    note: 'Cà phê',
    date: '2026-10-20',
    time: '09:30',
    walletName: 'Tiền mặt',
    counterpartWalletName: null,
    categoryName: 'Ăn uống',
    tags: [],
    assetName: null,
    quantity: null,
  },
};

function bookAct(opts: BookActOpts) {
  return env.DB.prepare(
    'INSERT INTO personal_activity (id, user_id, action, origin, transaction_id, batch_ref, details_json, actor_device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(
    opts.id,
    opts.userId ?? U.an,
    opts.action ?? 'entry_added',
    opts.origin ?? 'manual',
    opts.transactionId ?? null,
    opts.batchRef ?? null,
    JSON.stringify(opts.details ?? SAMPLE_ENTRY),
    opts.actorDevice ?? null,
    opts.createdAt,
  );
}

function wallet(id: string, userId: string = U.an, name = 'Tiền mặt') {
  return env.DB.prepare(
    "INSERT INTO personal_wallets (id, user_id, name, currency, start_amount, start_date, is_default, created_at, updated_at) VALUES (?, ?, ?, 'VND', 0, '2026-10-01', 1, ?, ?)",
  ).bind(id, userId, name, NOW, NOW);
}

function personalTx(id: string, walletId: string, userId: string = U.an) {
  return env.DB.prepare(
    "INSERT INTO personal_transactions (id, user_id, wallet_id, type, amount, date, created_at, updated_at) VALUES (?, ?, ?, 'expense', 55000, '2026-10-20', ?, ?)",
  ).bind(id, userId, walletId, NOW, NOW);
}

const at = (minute: number) => `2026-10-20T10:${String(minute).padStart(2, '0')}:00.000Z`;

async function fetchPage(sid: string, opts?: { filter?: ActivityFilter | string; before?: string }): Promise<MyActivityPage> {
  const params = new URLSearchParams();
  if (opts?.filter !== undefined) params.set('filter', opts.filter);
  if (opts?.before !== undefined) params.set('before', opts.before);
  const qs = params.toString();
  return json<MyActivityPage>(call(`/api/me/activity${qs ? `?${qs}` : ''}`, { headers: { Cookie: `sid=${sid}` } }));
}

describe('GET /api/me/activity with Book activity', () => {
  it('mixes Book and group rows newest first', async () => {
    const sid = await memberSid(U.an, 'An');
    await switchOn(U.an, 1);
    await env.DB.batch([
      trip('g1', 'trip'),
      person('g1-an', 'g1', 'An', U.an, 0),
      wallet('w1'),
      personalTx('tx1', 'w1'),
      act('a1', 'g1', at(1), 'g1-an'),
      bookAct({
        id: 'b1',
        createdAt: at(2),
        transactionId: 'tx1',
        actorDevice: 'abcdef123456',
      }),
      act('a2', 'g1', at(3), 'g1-an'),
      bookAct({
        id: 'b2',
        createdAt: at(4),
        action: 'batch_added',
        origin: 'import',
        batchRef: 'import:imp1',
        details: { batch: { count: 3, totals: [{ currency: 'VND', amount: 150000 }], preview: [], label: 'oct.csv' } },
      }),
    ]);

    const res = await fetchPage(sid);
    expect(res.next).toBeNull();
    expect(res.items.map((i) => [i.id, i.kind])).toEqual([
      ['b2', 'book'],
      ['a2', 'group'],
      ['b1', 'book'],
      ['a1', 'group'],
    ]);

    const b1 = res.items[2] as BookActivityItem;
    expect(isBookActivity(b1)).toBe(true);
    expect(b1).toMatchObject({
      id: 'b1',
      kind: 'book',
      action: 'entry_added',
      origin: 'manual',
      transactionId: 'tx1',
      batchRef: null,
      deviceShort: 'abcdef',
      createdAt: at(2),
      exists: true,
      details: SAMPLE_ENTRY,
    });

    const b2 = res.items[0] as BookActivityItem;
    expect(b2).toMatchObject({
      id: 'b2',
      kind: 'book',
      action: 'batch_added',
      origin: 'import',
      transactionId: null,
      batchRef: 'import:imp1',
      deviceShort: null,
      exists: false,
    });
  });

  it('filter=book returns only Book rows; filter=group only group rows', async () => {
    const sid = await memberSid(U.an, 'An');
    await switchOn(U.an, 1);
    await env.DB.batch([
      trip('g1', 'trip'),
      trip('led', 'direct'),
      person('g1-an', 'g1', 'An', U.an, 0),
      person('l-an', 'led', 'An', U.an, 0),
      act('a1', 'g1', at(1), 'g1-an'),
      act('a2', 'led', at(3), 'l-an'),
      bookAct({ id: 'b1', createdAt: at(2) }),
      bookAct({ id: 'b2', createdAt: at(4) }),
    ]);

    const bookRes = await fetchPage(sid, { filter: 'book' });
    expect(bookRes.items.map((i) => i.id)).toEqual(['b2', 'b1']);
    expect(bookRes.items.every((i) => isBookActivity(i))).toBe(true);

    const groupRes = await fetchPage(sid, { filter: 'group' });
    expect(groupRes.items.map((i) => i.id)).toEqual(['a2', 'a1']);
    expect(groupRes.items.every((i) => !isBookActivity(i))).toBe(true);
  });

  it('filter=mine returns all Book rows plus group rows I did myself, including my quick ledger', async () => {
    const sid = await memberSid(U.an, 'An');
    await seedUser(U.minh, 'Minh');
    await switchOn(U.an, 1);
    await env.DB.batch([
      trip('g1', 'trip', U.minh),
      trip('led', 'direct', U.an),
      person('g1-an', 'g1', 'An', U.an, 0),
      person('g1-minh', 'g1', 'Minh', U.minh, 1),
      person('l-an', 'led', 'An', U.an, 0),
      // Group row by Minh (not mine)
      act('a-minh', 'g1', at(1), 'g1-minh'),
      // Group row by An via participant id (mine)
      act('a-an-pid', 'g1', at(2), 'g1-an'),
      // Group row by An via actor_user_id only (mine)
      act('a-an-uid', 'g1', at(3), null, 'trip_archived', {}, U.an),
      // Quick ledger row by An (mine)
      act('a-led', 'led', at(4), 'l-an'),
      // Manual Book row (mine)
      bookAct({ id: 'b-manual', createdAt: at(5) }),
      // Automatic Book row without device (mine)
      bookAct({ id: 'b-auto', createdAt: at(6), action: 'entry_auto_added', origin: 'recurring', actorDevice: null }),
    ]);

    const res = await fetchPage(sid, { filter: 'mine' });
    expect(res.items.map((i) => i.id)).toEqual(['b-auto', 'b-manual', 'a-led', 'a-an-uid', 'a-an-pid']);
  });

  it('pages across both sources with equal timestamps without gaps or repeats', async () => {
    const sid = await memberSid(U.an, 'An');
    await switchOn(U.an, 1);
    const stmts: D1PreparedStatement[] = [trip('g1', 'trip'), person('g1-an', 'g1', 'An', U.an, 0)];
    const expected: { id: string; createdAt: string }[] = [];

    // 40 newer rows: 20 timestamps each shared by 1 group row and 1 book row.
    for (let i = 0; i < 20; i++) {
      const ts = at(20 + i);
      const gid = `g-${String(i).padStart(2, '0')}`;
      const bid = `b-${String(i).padStart(2, '0')}`;
      stmts.push(act(gid, 'g1', ts, 'g1-an'));
      stmts.push(bookAct({ id: bid, createdAt: ts }));
      expected.push({ id: gid, createdAt: ts }, { id: bid, createdAt: ts });
    }

    // 20 older rows: 10 group + 10 book ALL sharing at(10), straddling the 50-row page boundary.
    for (let i = 0; i < 10; i++) {
      const ts = at(10);
      const gid = `tie-g-${String(i).padStart(2, '0')}`;
      const bid = `tie-b-${String(i).padStart(2, '0')}`;
      stmts.push(act(gid, 'g1', ts, 'g1-an'));
      stmts.push(bookAct({ id: bid, createdAt: ts }));
      expected.push({ id: gid, createdAt: ts }, { id: bid, createdAt: ts });
    }

    await env.DB.batch(stmts);

    expected.sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt > b.createdAt ? -1 : 1;
      if (a.id !== b.id) return a.id > b.id ? -1 : 1;
      return 0;
    });

    const collected: MyActivityItem[] = [];
    let cursor: string | undefined;
    let pages = 0;
    while (pages < 5) {
      const res = await fetchPage(sid, { before: cursor });
      collected.push(...res.items);
      pages += 1;
      if (!res.next) break;
      cursor = res.next;
    }

    expect(pages).toBe(2);
    expect(collected).toHaveLength(60);
    const ids = collected.map((i) => i.id);
    expect(new Set(ids).size).toBe(60);
    expect(ids).toEqual(expected.map((e) => e.id));
  });

  it('marks rows of deleted entries as not existing', async () => {
    const sid = await memberSid(U.an, 'An');
    await switchOn(U.an, 1);
    await env.DB.batch([
      wallet('w1'),
      personalTx('tx-alive', 'w1'),
      bookAct({ id: 'b-alive', createdAt: at(3), transactionId: 'tx-alive', action: 'entry_added' }),
      bookAct({ id: 'b-gone', createdAt: at(2), transactionId: 'tx-deleted', action: 'entry_edited' }),
      bookAct({ id: 'b-batch', createdAt: at(1), transactionId: null, action: 'batch_added', origin: 'import', batchRef: 'import:1' }),
    ]);

    const res = await fetchPage(sid, { filter: 'book' });
    expect(
      res.items.map((i) => [i.id, isBookActivity(i) ? i.exists : null]),
    ).toEqual([
      ['b-alive', true],
      ['b-gone', false],
      ['b-batch', false],
    ]);
  });

  it('ignores the Book part when the personal area is off', async () => {
    const sid = await memberSid(U.an, 'An');
    await switchOn(U.an, 0);
    await env.DB.batch([
      trip('g1', 'trip'),
      person('g1-an', 'g1', 'An', U.an, 0),
      act('a1', 'g1', at(1), 'g1-an'),
      bookAct({ id: 'b1', createdAt: at(2) }),
    ]);

    const allRes = await fetchPage(sid);
    expect(allRes.items.map((i) => i.id)).toEqual(['a1']);
    expect(allRes.next).toBeNull();

    const bookRes = await fetchPage(sid, { filter: 'book' });
    expect(bookRes.items).toEqual([]);
    expect(bookRes.next).toBeNull();
  });

  it("never returns another user's Book rows", async () => {
    const sid = await memberSid(U.an, 'An');
    await seedUser(U.minh, 'Minh');
    await switchOn(U.an, 1);
    await switchOn(U.minh, 1);
    await env.DB.batch([
      bookAct({ id: 'b-an', userId: U.an, createdAt: at(1) }),
      bookAct({ id: 'b-minh', userId: U.minh, createdAt: at(2) }),
    ]);

    const allRes = await fetchPage(sid);
    expect(allRes.items.map((i) => i.id)).toEqual(['b-an']);

    const bookRes = await fetchPage(sid, { filter: 'book' });
    expect(bookRes.items.map((i) => i.id)).toEqual(['b-an']);
  });

  it('rejects an unknown filter with 422', async () => {
    const sid = await memberSid(U.an, 'An');
    const res = await call('/api/me/activity?filter=unknown', { headers: { Cookie: `sid=${sid}` } });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('VALIDATION');
  });
});
