import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '@cc/api-domain';
import { vnDate, type TermDepositView, type WalletDetailsResponse } from '@cc/core';
import { runTermDeposits } from '../src/personal/termDepositJob';
import { call, json, memberSid, PID, seedTrip, T, U } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const M = 1_000_000;
const openingTime = new Date('2026-12-20T00:00:00.000Z');
const today = vnDate(openingTime);
const later = addDays(today, 365);

async function setup(userId: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(openingTime);
  const sid = await memberSid(userId);
  await switchOn(userId);
  const wallet = async (name: string, startAmount: number) => {
    const response = await addWallet(sid, { name, kind: 'saving', startAmount, startDate: addDays(today, -30) });
    expect(response.status).toBe(201);
    return (await json<{ wallet: { id: string } }>(response)).wallet.id;
  };
  return { sid, walletId: await wallet('Savings', 20 * M), wallet };
}

afterEach(() => vi.useRealTimers());

async function deposit(response: Response, status = 201) {
  expect(response.status).toBe(status);
  return (await json<{ deposit: TermDepositView }>(response)).deposit;
}


async function expectBalance(sid: string, walletId: string, balance: number) {
  const response = await call(`${base}/wallets`, { headers: { Cookie: `sid=${sid}` } });
  expect(response.status).toBe(200);
  const { wallets } = await json<WalletDetailsResponse>(response);
  expect(wallets.find((wallet) => wallet.id === walletId)?.balance).toBe(balance);
}

const opening = { amount: 10 * M, rateBps: 600, startDate: today, endDate: later };

describe('deposits without reservations', () => {
  it('an old app can still open a deposit with a purpose and lots', async () => {
    const { sid, walletId, wallet } = await setup('old-app');
    const cashWalletId = await wallet('Bank', opening.amount);
    const saved = await deposit(await postJson(`${base}/deposits`, sid, {
      ...opening, walletId, cashWalletId, reservationId: 'old', fundingLots: [{ lotId: 'old', amount: opening.amount }],
    }));
    expect(saved.cashWalletId).toBe(cashWalletId);
    expect(saved.reservationId).toBeNull();
    expect(await env.DB.prepare('SELECT 1 FROM personal_reservation_movements').first()).toBeNull();
  });

  it.each([false, true])("a deposit larger than the paying wallet's balance is refused (linked = %s)", async (linked) => {
    const { sid, walletId, wallet } = await setup(`over-${linked}`);
    const cashWalletId = linked ? await wallet('Bank', M) : undefined;
    const response = await postJson(`${base}/deposits`, sid, {
      ...opening, walletId, cashWalletId, amount: linked ? M + 1 : 20 * M + 1,
    });
    expect(response.status).toBe(422);
    expect(await json(response)).toMatchObject({ error: { reason: 'depositExceedsBalance' } });
  });

  it("money assigned from a group counts as the paying wallet's cash", async () => {
    await seedTrip();
    const { sid, walletId, wallet } = await setup(U.minh);
    const cashWalletId = await wallet('Bank', 0);
    await env.DB.prepare(`INSERT INTO transactions (
      id, root_id, is_latest, trip_id, type, description, amount, amount_confirmed,
      currency, spent_on, payer_id, to_id, split_mode, status, created_by_participant_id, created_at, updated_at
    ) VALUES ('paid', 'paid', 1, ?, 'payment', 'Paid', ?, ?, 'VND', ?, ?, ?, 'equal', 'confirmed', ?, ?, ?)`)
      .bind(T.tripId, opening.amount, opening.amount, today, PID.A, PID.M, PID.A, today, today).run();
    expect((await postJson(`${base}/group-links/paid`, sid, { walletId: cashWalletId }, 'PUT')).status).toBe(200);
    await deposit(await postJson(`${base}/deposits`, sid, { ...opening, walletId, cashWalletId }));
  });

  it.each(['maturity', 'early close'])('a formerly reserved deposit can be edited before %s', async (event) => {
    const userId = `past-${event}`;
    const { sid, walletId } = await setup(userId);
    const saved = await deposit(await postJson(`${base}/deposits`, sid, { ...opening, walletId }));
    await env.DB.prepare(`INSERT INTO personal_reservations (id, user_id, name, created_at, updated_at)
      VALUES ('old', ?, 'Past', ?, ?)`).bind(userId, today, today).run();
    await env.DB.prepare(`INSERT INTO personal_reservation_holdings
      (id, user_id, reservation_id, wallet_id, kind, deposit_id, created_at)
      VALUES ('past', ?, 'old', ?, 'deposit', ?, ?)`).bind(userId, walletId, saved.id, today).run();
    // Preserve the many-lot maturity regression with a pre-existing deposit holding.
    await env.DB.batch(Array.from({ length: 40 }, (_, index) =>
      env.DB.prepare(`INSERT INTO personal_reservation_movements
        (id, user_id, reservation_id, to_holding_id, kind, amount, date, created_at)
        VALUES (?, ?, 'old', 'past', 'contribution', ?, ?, ?)`)
        .bind(String(index), userId, saved.amount / 40, today, today),
    ));
    const path = `${base}/deposits/${saved.id}`;
    for (const amount of [11 * M, 10 * M, 12 * M]) {
      expect((await deposit(await postJson(path, sid, { amount }, 'PATCH'), 200)).amount).toBe(amount);
    }
    if (event === 'early close') {
      expect((await deposit(await postJson(`${path}/close`, sid, {}), 200)).status).toBe('closed_early');
    } else {
      const runAt = new Date(`${later}T00:00:00Z`);
      vi.setSystemTime(runAt);
      expect((await runTermDeposits(env, runAt)).matured).toBe(1);
    }
  });

  it('two closes at once return the money once', async () => {
    const { sid, walletId } = await setup('race');
    const saved = await deposit(await postJson(`${base}/deposits`, sid, { ...opening, walletId }));
    const close = () => postJson(`${base}/deposits/${saved.id}/close`, sid, { interest: M });
    const responses = await Promise.all([close(), close()]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    const rows = await env.DB.prepare('SELECT amount FROM personal_transactions WHERE wallet_id = ? AND type = ? ORDER BY amount')
      .bind(walletId, 'income').all();
    expect(rows.results).toEqual([{ amount: M }, { amount: opening.amount }]);
  });

  it('matures once across simultaneous runs and reinvests across wallets', async () => {
    const userId = 'reserved-deposit-renew';
    const { sid, walletId, wallet } = await setup(userId);
    const opening = {
      walletId, amount: 10 * M, rateBps: 600, startDate: today, endDate: later, requestId: 'open',
    };
    const original = await deposit(await postJson(`${base}/deposits`, sid, opening));
    expect((await deposit(await postJson(`${base}/deposits`, sid, opening))).id).toBe(original.id);
    await expectBalance(sid, walletId, 10 * M);
    const runAt = new Date(`${later}T00:00:00.000Z`);
    vi.setSystemTime(runAt);
    await Promise.all([runTermDeposits(env, runAt), runTermDeposits(env, runAt)]);
    const income = await env.DB.prepare(
      'SELECT amount FROM personal_transactions WHERE user_id = ? AND external_ref = ?',
    ).bind(userId, `deposit:${original.id}:interest`).all<{ amount: number }>();
    expect(income.results).toEqual([{ amount: 600_000 }]);
    const destination = await wallet('Another bank', 2 * M);
    const transfer = await postJson(`${base}/transactions`, sid, {
      type: 'transfer', fromWalletId: walletId, toWalletId: destination,
      amountSent: 10_600_000, date: later,
    });
    expect(transfer.status).toBe(201);
    const renewed = await deposit(await postJson(`${base}/deposits`, sid, {
      ...opening, walletId: destination, amount: 12_600_000, startDate: later, endDate: addDays(later, 365),
      requestId: 'renew',
    }));
    expect(renewed.amount).toBe(12_600_000);
  });

  it('replays early close and deletion after an edit', async () => {
    const { sid, walletId } = await setup('reserved-deposit-close');
    const original = await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 10 * M, rateBps: 600, startDate: today, endDate: later,
    }));
    const path = `${base}/deposits/${original.id}`;
    await deposit(await postJson(path, sid, { amount: 8 * M, requestId: 'edit' }, 'PATCH'), 200);
    const close = { interest: 20_000, requestId: 'close' };
    const [a, b] = await Promise.all([postJson(`${path}/close`, sid, close), postJson(`${path}/close`, sid, close)]);
    const closed = await deposit(a, 200);
    expect(await deposit(b, 200)).toEqual(closed);
    expect(closed).toMatchObject({ status: 'closed_early', interest: 20_000, returnAmount: 8_020_000 });
    await expectBalance(sid, walletId, 20_020_000);
    const remove = () => call(`${path}?requestId=delete`, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } });
    expect((await remove()).status).toBe(204);
    expect((await remove()).status).toBe(204);
  });

  it.each(['early close', 'maturity'])('records a retroactive %s', async (event) => {
    const userId = `reserved-deposit-retro-${event}`;
    const { sid, walletId } = await setup(userId);
    const returnedOn = addDays(today, -1);
    const opened = await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 10 * M, rateBps: 600, startDate: addDays(returnedOn, -365), endDate: later,
    }));
    const path = `${base}/deposits/${opened.id}`;
    const closing = event === 'early close'
      ? await postJson(`${path}/close`, sid, { date: returnedOn, interest: 20_000 })
      : await postJson(path, sid, { endDate: returnedOn }, 'PATCH');
    const returned = await deposit(closing, 200);
    const interest = event === 'early close' ? 20_000 : 600_000;
    expect(returned).toMatchObject({ returnAmount: 10 * M + interest });
    const principal = await env.DB.prepare('SELECT date FROM personal_transactions WHERE id = ?')
      .bind(returned.principalTxId).first();
    const income = await env.DB.prepare('SELECT date, amount FROM personal_transactions WHERE id = ?')
      .bind(returned.interestTxId).first();
    expect(principal).toEqual({ date: returnedOn });
    expect(income).toEqual({ date: returnedOn, amount: interest });
    expect((await call(path, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } })).status).toBe(204);
  });

  it('interest of an ended deposit can be edited like other income', async () => {
    const userId = 'interest-edit';
    const { sid, walletId, wallet } = await setup(userId);
    const returned = await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 10 * M, rateBps: 600, startDate: addDays(today, -365), endDate: today,
    }));
    const interestWalletId = await wallet('Interest bank', 20 * M);
    const edit = await postJson(`${base}/transactions/${returned.interestTxId}`, sid, {
      type: 'income', walletId: interestWalletId, categoryId: `${userId}:interest`, amount: 600_000, date: today,
    }, 'PATCH');
    expect(edit.status).toBe(200);
  });
});
