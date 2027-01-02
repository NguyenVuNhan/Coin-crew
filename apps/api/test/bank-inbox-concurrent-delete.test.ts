import { env } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import type { BankCheckView } from '@cc/core-capture';
import { all, person, run } from './bank-check-helpers';
import { bank, bankLine, batch, ok, put, request, start } from './bank-import-helpers';

const leave = (sid: string, path: string) => ok<{ moved: number }>(bank(sid, path + '/leave', undefined, 'POST'));

async function personalDump(): Promise<string> {
  const tables = await all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'personal%'",
  );
  const rows = await Promise.all(tables.map(({ name }) => all(`SELECT * FROM "${name}"`)));
  return JSON.stringify(rows);
}

async function setupPictureItem(opts: { kind?: 'account' | 'card'; time?: string; words?: string } = {}) {
  const sid = await person('a');
  await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
  const path = await start(sid);
  const words = opts.words ?? 'CANARYWORDS';
  await ok<BankCheckView>(
    put(
      sid,
      path,
      batch({
        ...bankLine(1),
        kind: opts.kind ?? 'account',
        time: opts.time ?? '12:00:00',
        words,
        amount: 50001,
      }),
    ),
  );
  await leave(sid, path);
  const [row] = await all<{ id: string }>(
    "SELECT id FROM personal_planned_items WHERE json_extract(meta, '$.importId') = ?",
    path.slice(1),
  );
  return { sid, path, itemId: row!.id, words };
}

async function deleteCheck(sid: string, path: string) {
  const res = await bank(sid, path + '/check', undefined, 'DELETE');
  expect(res.status).toBe(204);
}

/**
 * Intercepts the first write to `personal_planned_items` (via `DB.batch` or `DB.prepare(...).run()`)
 * and runs `beforeWrite` right before that write executes, simulating a concurrent check deletion
 * between the handler's read and write.
 */
function interleaveBeforePlannedWrite(beforeWrite: () => Promise<void>) {
  const origBatch = env.DB.batch.bind(env.DB);
  const origPrepare = env.DB.prepare.bind(env.DB);
  let fired = false;

  const batchSpy = vi.spyOn(env.DB, 'batch').mockImplementation(async (statements) => {
    if (!fired) {
      fired = true;
      batchSpy.mockRestore();
      prepareSpy.mockRestore();
      await beforeWrite();
    }
    return origBatch(statements);
  });

  const prepareSpy = vi.spyOn(env.DB, 'prepare').mockImplementation((query: string) => {
    const stmt = origPrepare(query);
    if (!fired && /^\s*update\s+"?personal_planned_items"?/i.test(query)) {
      const wrapBind = (target: D1PreparedStatement): D1PreparedStatement => {
        const origRun = target.run.bind(target);
        const origBind = target.bind.bind(target);
        target.bind = (...values: unknown[]) => wrapBind(origBind(...values));
        target.run = async <T = Record<string, unknown>>() => {
          if (!fired) {
            fired = true;
            batchSpy.mockRestore();
            prepareSpy.mockRestore();
            await beforeWrite();
          }
          return origRun<T>();
        };
        return target;
      };
      return wrapBind(stmt);
    }
    return stmt;
  });

  return () => {
    batchSpy.mockRestore();
    prepareSpy.mockRestore();
    expect(fired, 'expected write interception to fire').toBe(true);
  };
}

describe('concurrent check deletion between read and inbox write', () => {
  it.each([undefined, 'duplicate'] as const)(
    'dismiss (reason=%s) never puts deleted bank words back',
    async (reason) => {
      const { sid, path, itemId, words } = await setupPictureItem();
      const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
      const res = await request(sid, `inbox/${itemId}/dismiss`, reason ? { reason } : {});
      verify();
      expect(res.status).toBe(200);
      expect(await personalDump()).not.toContain(words);
    },
  );

  it.each([undefined, 'duplicate'] as const)(
    'dismiss-batch (reason=%s) never puts deleted bank words back',
    async (reason) => {
      const { sid, path, itemId, words } = await setupPictureItem();
      const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
      const res = await request(
        sid,
        'inbox/dismiss-batch',
        reason ? { ids: [itemId], reason } : { ids: [itemId] },
      );
      verify();
      expect(res.status).toBe(200);
      expect(await personalDump()).not.toContain(words);
    },
  );

  it.each([undefined, 'duplicate'] as const)(
    'restore (previous reason=%s) never puts deleted bank words back',
    async (reason) => {
      const { sid, path, itemId, words } = await setupPictureItem();
      expect((await request(sid, `inbox/${itemId}/dismiss`, reason ? { reason } : {})).status).toBe(200);

      const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
      const res = await request(sid, `inbox/${itemId}/restore`, {});
      verify();
      expect(res.status).toBe(200);
      expect(await personalDump()).not.toContain(words);
    },
  );

  it('resolve same=false never puts deleted bank words back', async () => {
    const { sid, path, itemId, words } = await setupPictureItem();
    const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
    const res = await request(sid, `inbox/${itemId}/resolve`, {
      matchKind: 'transaction',
      matchId: 'tx-other',
      same: false,
    });
    verify();
    expect(res.status).toBe(200);
    expect(await personalDump()).not.toContain(words);
    const [row] = await all<{ meta: string }>('SELECT meta FROM personal_planned_items WHERE id = ?', itemId);
    expect(JSON.parse(row!.meta).ignoredFlags).toEqual(['transaction:tx-other']);
  });

  it('resolve same=true against transaction (transfer) never puts deleted bank words back', async () => {
    const { sid, path, itemId, words } = await setupPictureItem({ kind: 'account', words: 'CANARYWORDS' });
    await run(
      `INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,category_id,date,time,note,created_at,updated_at)
       VALUES ('tx-blank','a','a:w','expense',50001,'a:cat-food','2026-08-01','12:00',NULL,'2026-08-01','2026-08-01')`,
    );
    const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
    const res = await request(sid, `inbox/${itemId}/resolve`, {
      matchKind: 'transaction',
      matchId: 'tx-blank',
      same: true,
    });
    verify();
    expect(res.status).toBe(200);
    expect(await personalDump()).not.toContain(words);
  });

  it('resolve same=true against transaction (card) never puts deleted bank words or card merchant back', async () => {
    const { sid, path, itemId, words } = await setupPictureItem({ kind: 'card', words: 'CANARYSHOP' });
    await run(
      `INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,category_id,date,time,note,created_at,updated_at)
       VALUES ('tx-blank','a','a:w','expense',50001,'a:cat-food','2026-08-01','12:00',NULL,'2026-08-01','2026-08-01')`,
    );
    const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
    const res = await request(sid, `inbox/${itemId}/resolve`, {
      matchKind: 'transaction',
      matchId: 'tx-blank',
      same: true,
    });
    verify();
    expect([200, 409]).toContain(res.status);
    expect(await personalDump()).not.toContain(words);
  });

  it('resolve same=true against another item (picture dismissed) never puts deleted bank words back', async () => {
    const { sid, path, itemId, words } = await setupPictureItem({ time: '12:05:00' });
    await run(
      `INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on)
       VALUES ('other-1','a','capture','notif:1','2026-08-01',?,'{"source":"notif:VCB"}','waiting','2026-08-01')`,
      JSON.stringify({
        type: 'expense', amount: 50001, currency: 'VND', walletId: 'a:w', categoryId: 'a:cat-food',
        merchant: null, occurredAt: '2026-08-01T05:00:00.000Z', time: '12:00', note: null, tags: [],
      }),
    );
    const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
    const res = await request(sid, `inbox/${itemId}/resolve`, {
      matchKind: 'item',
      matchId: 'other-1',
      same: true,
    });
    verify();
    expect(res.status).toBe(200);
    expect(await personalDump()).not.toContain(words);
  });

  it('resolve same=true against another item (picture keeper updated) never puts deleted card shop back', async () => {
    const { sid, path, itemId, words } = await setupPictureItem({ kind: 'card', time: '12:00:00', words: 'CANARYSHOP' });
    await run(
      `INSERT INTO personal_planned_items (id,user_id,kind,ref_key,due_on,draft,meta,status,created_on)
       VALUES ('other-2','a','capture','notif:2','2026-08-01',?,'{"source":"notif:VCB"}','waiting','2026-08-01')`,
      JSON.stringify({
        type: 'expense', amount: 50001, currency: 'VND', walletId: 'a:w', categoryId: 'a:cat-food',
        merchant: null, occurredAt: '2026-08-01T05:05:00.000Z', time: '12:05', note: null, tags: [],
      }),
    );
    const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
    const res = await request(sid, 'inbox/other-2/resolve', {
      matchKind: 'item',
      matchId: itemId,
      same: true,
    });
    verify();
    expect(res.status).toBe(200);
    expect(await personalDump()).not.toContain(words);
  });

  it('resolve same=true against group_expense never puts deleted bank words back', async () => {
    const { sid, path, itemId, words } = await setupPictureItem();
    await run(
      "INSERT INTO trips (id, name, currency, fewest_transfers, organiser_user_id, group_token, view_token, version, created_at) VALUES ('trip-1', 'Trip', 'VND', 1, 'a', 'gt-1', 'vt-1', 0, '2026-08-01T00:00:00.000Z')",
    );
    await run(
      "INSERT INTO participants (id, trip_id, name, normalized_name, user_id, status, sort_order, created_at) VALUES ('p-1', 'trip-1', 'Me', 'me', 'a', 'active', 0, '2026-08-01T00:00:00.000Z')",
    );
    await run(
      "INSERT INTO transactions (id, root_id, parent_id, is_latest, trip_id, type, description, amount, currency, spent_on, payer_id, split_mode, status, created_by_participant_id, created_at, updated_at) VALUES ('gt-1', 'gt-1', NULL, 1, 'trip-1', 'expense', 'Lunch', 50001, 'VND', '2026-08-01', 'p-1', 'equal', 'approved', 'p-1', '2026-08-01T05:00:00.000Z', '2026-08-01T05:00:00.000Z')",
    );
    const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
    const res = await request(sid, `inbox/${itemId}/resolve`, {
      matchKind: 'group_expense',
      matchId: 'gt-1',
      same: true,
    });
    verify();
    expect(res.status).toBe(200);
    expect(await personalDump()).not.toContain(words);
    const [row] = await all<{ meta: string }>('SELECT meta FROM personal_planned_items WHERE id = ?', itemId);
    expect(JSON.parse(row!.meta).alreadyInGroup).toBe(true);
  });

  it.each(['single', 'batch'] as const)(
    'confirm (%s) never stores deleted bank words or card merchant when check is deleted concurrently',
    async (mode) => {
      const { sid, path, itemId, words } = await setupPictureItem({ kind: 'card', words: 'CANARYSHOP' });
      await run(
        "UPDATE personal_planned_items SET draft = json_set(draft, '$.categoryId', 'a:cat-food') WHERE id = ?",
        itemId,
      );
      const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
      const res =
        mode === 'single'
          ? await request(sid, `planned/${itemId}/confirm`, {})
          : await request(sid, 'inbox/confirm-batch', { ids: [itemId] });
      verify();
      expect([200, 409]).toContain(res.status);
      expect(await personalDump()).not.toContain(words);
    },
  );

  it('undo never puts deleted bank words back when check is deleted concurrently', async () => {
    const { sid, path, words } = await setupPictureItem();
    const verify = interleaveBeforePlannedWrite(() => deleteCheck(sid, path));
    const res = await request(sid, 'imports' + path + '/undo', {});
    verify();
    expect(res.status).toBe(200);
    expect(await personalDump()).not.toContain(words);
  });
});
