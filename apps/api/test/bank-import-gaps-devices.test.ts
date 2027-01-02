import { describe, expect, it } from 'vitest';
import type { BankCheckView, CheckedUpToResponse } from '@cc/core-capture';
import { person, run } from './bank-check-helpers';
import { bank, bankLine, batch, ok, put, start } from './bank-import-helpers';

const entry = (n: number, time: string) =>
  run(
    `INSERT INTO personal_transactions (id,user_id,wallet_id,type,amount,category_id,date,time,note,created_at,updated_at)
     VALUES (?,'a','a:w','expense',?,'a:cat-food','2026-08-01',?,'Item','2026-08-01','2026-08-01')`,
    'tx' + n,
    50000 + n,
    time,
  );

const lineAt = (n: number, time: string) => ({ ...bankLine(n), time });

const gapB = {
  id: 'account|1234|2026-08-01T14:00:00|2026-08-01T16:00:00',
  last4: '1234',
  from: '2026-08-01T14:00:00',
  to: '2026-08-01T16:00:00',
  amount: -25000,
  hint: false,
};

async function setupMatched() {
  const sid = await person('a');
  await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
  await entry(1, '10:00');
  await entry(2, '12:00');
  await entry(3, '14:00');
  await entry(4, '16:00');
  await entry(5, '18:00');
  const path = await start(sid);
  return { sid, path };
}

describe('multi-device gap and unread preservation (A/B/A)', () => {
  it('keeps B gap and older checked-up-to mark when A later uploads with stale revision', async () => {
    const { sid, path } = await setupMatched();
    const l1 = lineAt(1, '10:00:00');
    const l2 = lineAt(2, '12:00:00');
    const l3 = lineAt(3, '14:00:00');
    const l4 = lineAt(4, '16:00:00');
    const l5 = lineAt(5, '18:00:00');

    // A uploads initial pictures (complete: true)
    const a1 = await ok<BankCheckView>(put(sid, path, batch(l1, l2)));
    expect(a1.gaps).toEqual([]);
    expect(a1.checkedUpTo).toEqual([{ walletId: 'a:w', at: '2026-08-01T12:00:00' }]);

    // B adds pictures with a gap between 14:00 and 16:00
    const b1 = await ok<BankCheckView>(
      put(sid, path, { ...batch(l3, l4), complete: false, gaps: [gapB] }),
    );
    expect(b1.gaps).toMatchObject([{ id: gapB.id, accepted: false }]);
    expect(b1.checkedUpTo).toEqual([{ walletId: 'a:w', at: '2026-08-01T14:00:00' }]);

    // A still holds its own local pictures and adds a later picture, reporting complete with stale revision
    const a2 = await ok<BankCheckView>(
      put(sid, path, {
        ...batch(l1, l2, l5),
        complete: true,
        gaps: [],
        ...(a1.revision ? { baseRevision: a1.revision } : {}),
      }),
    );

    expect(a2.gaps).toMatchObject([{ id: gapB.id, accepted: false }]);
    expect(a2.checkedUpTo).toEqual([{ walletId: 'a:w', at: '2026-08-01T14:00:00' }]);
    const storedMarks = await ok<CheckedUpToResponse>(bank(sid, '/checked-up-to'));
    expect(storedMarks.marks).toEqual([{ walletId: 'a:w', at: '2026-08-01T14:00:00' }]);
  });

  it('keeps B unread counts and blocks checked-up-to when A later uploads with stale revision', async () => {
    const { sid, path } = await setupMatched();
    const l1 = lineAt(1, '10:00:00');
    const l2 = lineAt(2, '12:00:00');
    const l3 = lineAt(3, '14:00:00');

    const a1 = await ok<BankCheckView>(put(sid, path, batch(l1)));
    const b1 = await ok<BankCheckView>(
      put(sid, path, { ...batch(l2), complete: false, unreadCards: 2, unknownPictures: 1 }),
    );
    expect(b1.unreadCards).toBe(2);
    expect(b1.checkedUpTo).toEqual([]);

    const a2 = await ok<BankCheckView>(
      put(sid, path, {
        ...batch(l1, l3),
        complete: true,
        unreadCards: 0,
        unknownPictures: 0,
        ...(a1.revision ? { baseRevision: a1.revision } : {}),
      }),
    );
    expect(a2.unreadCards).toBe(2);
    expect(a2.unknownPictures).toBe(1);
    expect(a2.checkedUpTo).toEqual([]);
  });

  it('allows A to replace gaps and unread counts when its baseRevision matches the server', async () => {
    const { sid, path } = await setupMatched();
    const l1 = lineAt(1, '10:00:00');
    const l2 = lineAt(2, '12:00:00');
    const l3 = lineAt(3, '14:00:00');

    const a1 = await ok<BankCheckView>(
      put(sid, path, {
        ...batch(l1, l3),
        gaps: [{ ...gapB, from: '2026-08-01T10:00:00', to: '2026-08-01T14:00:00', id: 'account|1234|2026-08-01T10:00:00|2026-08-01T14:00:00' }],
        unreadCards: 1,
        unknownPictures: 1,
      }),
    );
    expect(a1.revision).toBeTruthy();
    expect(a1.checkedUpTo).toEqual([]);

    const a2 = await ok<BankCheckView>(
      put(sid, path, {
        ...batch(l1, l2, l3),
        complete: true,
        gaps: [],
        unreadCards: 0,
        unknownPictures: 0,
        baseRevision: a1.revision,
      }),
    );
    expect(a2.gaps).toEqual([]);
    expect(a2.unreadCards).toBe(0);
    expect(a2.unknownPictures).toBe(0);
    expect(a2.checkedUpTo).toEqual([{ walletId: 'a:w', at: '2026-08-01T14:00:00' }]);
  });

  it.each(['differences', 'decide'] as const)(
    'still lets A replace its own gap and unread counts after A itself changed the check (%s)',
    async (change) => {
      const { sid, path } = await setupMatched();
      const l3 = lineAt(3, '14:00:00');
      const l4 = lineAt(4, '16:00:00');
      const a1 = await ok<BankCheckView>(put(sid, path, { ...batch(l3, l4), gaps: [gapB], unreadCards: 1 }));
      if (change === 'differences') {
        const differences = [{ last4: '1234', at: '2026-08-01T16:00:00', amount: -25000, unexplained: 0 }];
        expect((await bank(sid, path + '/differences', { differences }, 'PUT')).status).toBe(204);
      } else {
        await ok(bank(sid, path + '/decide', { action: 'accept_gap', gapId: gapB.id }));
      }

      // The pictures now read line 4 again, whole this time: no new line fills the gap.
      const a2 = await ok<BankCheckView>(
        put(sid, path, { ...batch(l3, { ...l4, amount: 75004 }), baseRevision: a1.revision }),
      );
      expect(a2.gaps).toEqual([]);
      expect(a2.unreadCards).toBe(0);
    },
  );

  it.each([false, true])('replaces at the last part of a long upload, unless B came in between (%s)', async (between) => {
    const { sid, path } = await setupMatched();
    const l1 = lineAt(1, '10:00:00');
    const l3 = lineAt(3, '14:00:00');
    const l4 = lineAt(4, '16:00:00');
    const a1 = await ok<BankCheckView>(put(sid, path, { ...batch(l3, l4), unreadCards: 1 }));
    const part = { ...batch(l1, l3), complete: false, last: false, baseRevision: a1.revision };
    expect((await put(sid, path, part)).status).toBe(204);
    if (between) {
      // B's own long upload, interrupted after its first part.
      const b = { ...batch(lineAt(2, '12:00:00')), complete: false, last: false, gaps: [gapB] };
      expect((await put(sid, path, b)).status).toBe(204);
    }
    const a2 = await ok<BankCheckView>(put(sid, path, { ...batch(l4), baseRevision: a1.revision }));
    expect(a2.gaps).toHaveLength(between ? 1 : 0);
    expect(a2.unreadCards).toBe(between ? 1 : 0);
  });
});
