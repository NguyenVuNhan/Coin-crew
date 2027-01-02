import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import type { BankCheckView } from '@cc/core-capture';
import type { InboxResponse, LearnedResponse } from '@cc/core';
import { app } from './helpers';
import { all, person, run } from './bank-check-helpers';
import { bank, bankLine, batch, ok, put, start } from './bank-import-helpers';

function req(sid: string, path: string, users: string) {
  return Promise.resolve(
    app.request(
      '/api/me/personal/' + path,
      { headers: { Cookie: 'sid=' + sid, 'Content-Type': 'application/json' } },
      { ...env, PICTURE_IMPORT_USERS: users },
    ),
  );
}

describe('picture import deadline metadata and access-off gating (API)', () => {
  it('exposes bankWordsUntil while live and hides picture source labels and learned picture accounts when access is off', async () => {
    const sid = await person('a');
    await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
    await run("INSERT INTO personal_capture_accounts VALUES ('a','android:com.VCB','5678','a:w','2026-08-01')");
    const path = await start(sid);
    await ok<BankCheckView>(
      put(
        sid,
        path,
        batch(
          { ...bankLine(1), words: 'CT tu ··1234 LE VAN TEST toi CANARY PAYEE' },
          { ...bankLine(2), kind: 'card', words: 'CANARY CAFE' },
        ),
      ),
    );
    await ok(bank(sid, path + '/leave', undefined, 'POST'));

    // With access ON: inbox has picture kind/bank, picture:VCB source, and bankWordsUntil deadline
    const onInbox = await ok<InboxResponse>(req(sid, 'inbox', '*'));
    expect(onInbox.imports).toMatchObject([{ id: path.slice(1), kind: 'pictures', bank: 'VCB' }]);
    const onItems = onInbox.days.flatMap((d) => d.items);
    expect(onItems).toHaveLength(2);
    for (const item of onItems) {
      expect(item.capture?.meta.bankWords).toBeTruthy();
      expect(item.capture?.meta.bankWordsUntil).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }

    // With access OFF: no bank words, no bankWordsUntil, no picture kind/bank, no picture:* source, no picture learned accounts
    const offInbox = await ok<InboxResponse>(req(sid, 'inbox', 'someone-else'));
    expect(offInbox.imports).toHaveLength(1);
    expect(offInbox.imports![0]!.kind).toBeUndefined();
    expect(offInbox.imports![0]!.bank).toBeUndefined();
    const offItems = offInbox.days.flatMap((d) => d.items);
    expect(offItems).toHaveLength(2); // waiting items remain usable
    for (const item of offItems) {
      expect(item.capture?.meta.bankWords).toBeUndefined();
      expect(item.capture?.meta.bankWordsUntil).toBeUndefined();
      expect(item.capture?.draft.merchant).toBeNull();
      expect(item.capture?.meta.source).not.toMatch(/^picture:/);
    }

    const offLearned = await ok<LearnedResponse>(req(sid, 'inbox/learned', 'someone-else'));
    expect(offLearned.accounts.map((a) => a.source)).toEqual(['android:com.VCB']);

    // Existing wallets remain usable with access off
    const walletsRes = await req(sid, 'wallets', 'someone-else');
    expect(walletsRes.status).toBe(200);
    const walletsJson = (await walletsRes.json()) as { wallets: { id: string }[] };
    expect(walletsJson.wallets.some((w) => w.id === 'a:w')).toBe(true);

    // After expiry (with access ON): bankWords and bankWordsUntil are both omitted
    await run("UPDATE personal_bank_lines SET delete_after = '2000-01-01T00:00:00.000Z'");
    const expiredInbox = await ok<InboxResponse>(req(sid, 'inbox', '*'));
    for (const item of expiredInbox.days.flatMap((d) => d.items)) {
      expect(item.capture?.meta.bankWords).toBeUndefined();
      expect(item.capture?.meta.bankWordsUntil).toBeUndefined();
    }
  });

  it('confirming a waiting picture item with access off does not record it as a sheet import', async () => {
    const sid = await person('a');
    await run("INSERT INTO personal_capture_accounts VALUES ('a','picture:VCB','1234','a:w','2026-08-01')");
    const path = await start(sid);
    await ok<BankCheckView>(put(sid, path, batch(bankLine(1))));
    await ok(bank(sid, path + '/leave', undefined, 'POST'));
    await run("UPDATE personal_planned_items SET draft = json_set(draft, '$.categoryId', 'a:cat-food')");
    const [item] = await all<{ id: string }>('SELECT id FROM personal_planned_items');

    const res = await app.request(
      `/api/me/personal/planned/${item!.id}/confirm`,
      { method: 'POST', headers: { Cookie: 'sid=' + sid, 'Content-Type': 'application/json' }, body: '{}' },
      { ...env, PICTURE_IMPORT_USERS: 'someone-else' },
    );
    expect(res.status).toBe(200);
    expect(await all('SELECT source FROM personal_transactions')).toEqual([{ source: 'capture' }]);
    expect(await all('SELECT source FROM personal_capture_accounts')).toEqual([{ source: 'picture:VCB' }]);
  });
});
