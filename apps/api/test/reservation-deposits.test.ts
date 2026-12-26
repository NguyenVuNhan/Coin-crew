import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays, contributionForMonth } from '@cc/api-domain';
import { vnDate, type TermDepositView } from '@cc/core';
import { type ReservationsResponse } from '@cc/core-loans';
import { runTermDeposits } from '../src/personal/termDepositJob';
import { getDb } from '@cc/api-db/client';
import { loadReservationLedger, ReservationWritePlan } from '../src/personal/reservations';
import { commitGuardedWrite } from '../src/personal/writeGuards';
import { call, json, memberSid } from './helpers';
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
  const purpose = async (name: string) => {
    const response = await postJson(`${base}/reservations`, sid, { name, requestId: name });
    expect(response.status).toBe(201);
    return (await json<{ reservation: { id: string } }>(response)).reservation.id;
  };
  return { sid, walletId: await wallet('Savings', 20 * M), wallet, purpose };
}

afterEach(() => vi.useRealTimers());

async function deposit(response: Response, status = 201) {
  expect(response.status).toBe(status);
  return (await json<{ deposit: TermDepositView }>(response)).deposit;
}

async function reservations(sid: string) {
  const response = await call(`${base}/reservations`, { headers: { Cookie: `sid=${sid}` } });
  expect(response.status).toBe(200);
  return json<ReservationsResponse>(response);
}

async function credit(userId: string, purposeId: string, date = today) {
  const ledger = await loadReservationLedger(getDb(env), userId);
  const plan = new ReservationWritePlan(ledger, userId, new Date().toISOString());
  return contributionForMonth(plan.state(), purposeId, date.slice(0, 7));
}

describe('term deposit reservations', () => {
  it('matures twice then reinvests across wallets with only the top-up counting as new credit', async () => {
    const userId = 'reserved-deposit-renew';
    const { sid, walletId, wallet, purpose } = await setup(userId);
    const reservationId = await purpose('House');
    const opening = {
      walletId, amount: 10 * M, rateBps: 600, startDate: today, endDate: later, reservationId, requestId: 'open',
    };
    const original = await deposit(await postJson(`${base}/deposits`, sid, opening));
    expect(original.reservationId).toBe(reservationId);
    expect((await deposit(await postJson(`${base}/deposits`, sid, opening))).id).toBe(original.id);
    expect((await reservations(sid)).wallets.find((w) => w.walletId === walletId)).toMatchObject({
      liquidMinor: 10 * M, reservedMinor: 0, lockedMinor: 10 * M,
    });

    const runAt = new Date(`${later}T00:00:00.000Z`);
    vi.setSystemTime(runAt);
    await Promise.all([runTermDeposits(env, runAt), runTermDeposits(env, runAt)]);
    const { wallets, lots } = await reservations(sid);
    const reservedCash = wallets.find((w) => w.walletId === walletId)?.reservedMinor;
    const earned = lots.filter((lot) => lot.kind === 'earnings');
    const income = await env.DB.prepare(
      'SELECT amount FROM personal_transactions WHERE user_id = ? AND external_ref = ?',
    ).bind(userId, `deposit:${original.id}:interest`).all<{ amount: number }>();
    expect(income.results).toEqual([{ amount: 600_000 }]);
    expect(earned.map((lot) => lot.amount)).toEqual([600_000]);

    const destination = await wallet('Another bank', 2 * M);
    const fundingLots = lots.map((lot) => ({ lotId: lot.id, amount: lot.amount }));
    const transfer = await postJson(`${base}/transactions`, sid, {
      type: 'transfer', fromWalletId: walletId, toWalletId: destination,
      amountSent: 10_600_000, date: later, reservationTransfers: [{ reservationId, amount: 10_600_000, lots: fundingLots }],
    });
    expect(transfer.status).toBe(201);
    const renewed = await deposit(await postJson(`${base}/deposits`, sid, {
      ...opening, walletId: destination, amount: 12_600_000, startDate: later, endDate: addDays(later, 365),
      requestId: 'renew', fundingLots,
    }));
    expect(renewed.reservationId).toBe(reservationId);
    const newCredit = await credit(userId, reservationId, later);
    expect([reservedCash, income.results[0]?.amount, newCredit]).toEqual([10_600_000, 600_000, 2 * M]);
  });

  it('assigns and reassigns an existing deposit, then releases it while the principal stays locked', async () => {
    const userId = 'reserved-deposit-assign';
    const { sid, walletId, purpose } = await setup(userId);
    const house = await purpose('House');
    const car = await purpose('Car');
    const saved = await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 10 * M, rateBps: 600, startDate: addDays(today, -30), endDate: later,
    }));
    const update = (reservationId: string | null, requestId: string) =>
      postJson(`${base}/deposits/${saved.id}`, sid, { reservationId, requestId }, 'PATCH');
    const assigned = await postJson(`${base}/deposits/${saved.id}`, sid, {
      reservationId: house, requestId: 'assign', fundingLots: [],
    }, 'PATCH');
    expect((await deposit(assigned, 200)).reservationId).toBe(house);
    expect(await credit(userId, house)).toBe(10 * M);
    expect((await deposit(await update(car, 'reassign'), 200)).reservationId).toBe(car);
    expect((await credit(userId, house)) + (await credit(userId, car))).toBe(10 * M);
    expect((await deposit(await update(null, 'release'), 200)).reservationId).toBeNull();
    expect(await credit(userId, car)).toBe(0);
    expect((await deposit(await update(house, 'restore'), 200)).reservationId).toBe(house);
    expect(await credit(userId, house)).toBe(10 * M);
    expect((await reservations(sid)).wallets.find((w) => w.walletId === walletId)).toMatchObject({
      liquidMinor: 10 * M, reservedMinor: 0, lockedMinor: 10 * M,
    });
    expect((await call(`${base}/deposits/${saved.id}`, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } })).status).toBe(204);
    expect((await reservations(sid)).lots).toEqual([]);
  });

  it('corrects opening credit and reserves the actual interest credited on early close once', async () => {
    const { sid, walletId, purpose } = await setup('reserved-deposit-close');
    const reservationId = await purpose('House');
    const original = await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 10 * M, rateBps: 600, startDate: today, endDate: later, reservationId,
    }));
    const path = `${base}/deposits/${original.id}`;
    await deposit(await postJson(path, sid, { amount: 8 * M, requestId: 'edit' }, 'PATCH'), 200);
    expect(await credit('reserved-deposit-close', reservationId)).toBe(8 * M);
    const close = { interest: 20_000, requestId: 'close' };
    const [a, b] = await Promise.all([postJson(`${path}/close`, sid, close), postJson(`${path}/close`, sid, close)]);
    const closed = await deposit(a, 200);
    expect(await deposit(b, 200)).toEqual(closed);
    expect(closed).toMatchObject({ status: 'closed_early', interest: 20_000, returnAmount: 8_020_000 });
    expect((await reservations(sid)).wallets.find((w) => w.walletId === walletId)).toMatchObject({
      reservedMinor: 8_020_000, liquidMinor: 20_020_000, lockedMinor: 0,
    });
    const remove = () => call(`${path}?requestId=delete`, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } });
    expect((await remove()).status).toBe(204);
    expect((await remove()).status).toBe(204);
    expect((await reservations(sid)).lots).toEqual([]);
  });

  it('corrects local fresh principal repeatedly after reassignment while preserving the carried lot', async () => {
    const userId = 'reserved-deposit-correct-after-move';
    const { sid, walletId, purpose } = await setup(userId);
    const first = await purpose('First');
    const second = await purpose('Second');
    const opened = await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 10 * M, rateBps: 600, startDate: addDays(today, -30), endDate: later,
    }));
    const path = `${base}/deposits/${opened.id}`;
    await deposit(await postJson(path, sid, { reservationId: first }, 'PATCH'), 200);
    const carried = (await reservations(sid)).lots[0];
    const reassignedOn = addDays(today, 31);
    vi.setSystemTime(new Date(`${reassignedOn}T00:00:00Z`));
    await deposit(await postJson(path, sid, { reservationId: second }, 'PATCH'), 200);

    for (const amount of [11 * M, 10 * M, 12 * M]) {
      await deposit(await postJson(path, sid, { amount }, 'PATCH'), 200);
      const { lots } = await reservations(sid);
      expect(lots.find((lot) => lot.id === carried?.id)).toMatchObject({
        amount: 10 * M, originDate: today, location: { purposeId: second, depositId: opened.id },
      });
      expect(await credit(userId, first)).toBe(10 * M);
      expect(await credit(userId, second, reassignedOn)).toBe(amount - 10 * M);
    }
    const invalid = await postJson(path, sid, { amount: 9 * M }, 'PATCH');
    expect(invalid.status).toBe(409);
    expect(await json(invalid)).toMatchObject({ error: { message: expect.stringContaining('lots carried') } });
    expect(await credit(userId, second, reassignedOn)).toBe(2 * M);
  });

  it.each(['early close', 'maturity'])('records a retroactive %s before the first assignment', async (event) => {
    const userId = `reserved-deposit-retro-${event}`;
    const { sid, walletId, purpose } = await setup(userId);
    const reservationId = await purpose('House');
    const returnedOn = addDays(today, -1);
    const opened = await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 10 * M, rateBps: 600, startDate: addDays(returnedOn, -365), endDate: later,
    }));
    const path = `${base}/deposits/${opened.id}`;
    await deposit(await postJson(path, sid, { reservationId }, 'PATCH'), 200);
    const closing = event === 'early close'
      ? await postJson(`${path}/close`, sid, { date: returnedOn, interest: 20_000 })
      : await postJson(path, sid, { endDate: returnedOn }, 'PATCH');
    const returned = await deposit(closing, 200);
    const interest = event === 'early close' ? 20_000 : 600_000;
    expect(returned).toMatchObject({ reservationId, returnAmount: 10 * M + interest });
    const principal = await env.DB.prepare('SELECT date FROM personal_transactions WHERE id = ?')
      .bind(returned.principalTxId).first();
    const income = await env.DB.prepare('SELECT date, amount FROM personal_transactions WHERE id = ?')
      .bind(returned.interestTxId).first();
    expect(principal).toEqual({ date: returnedOn });
    expect(income).toEqual({ date: returnedOn, amount: interest });
    const ledger = new ReservationWritePlan(await loadReservationLedger(getDb(env), userId), userId, openingTime.toISOString());
    expect(ledger.state(returnedOn).lots).toEqual([]);
    const { lots } = await reservations(sid);
    expect(lots).toEqual([
      expect.objectContaining({ kind: 'principal', amount: 10 * M, originDate: today, location: { walletId, purposeId: reservationId } }),
      expect.objectContaining({ kind: 'earnings', amount: interest, location: { walletId, purposeId: reservationId } }),
    ]);
    expect(await credit(userId, reservationId)).toBe(10 * M);
    expect((await call(path, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } })).status).toBe(204);
    expect((await reservations(sid)).lots).toEqual([]);
  });

  it('returns funds to the purpose in effect on the bank date and carries them across a later reassignment', async () => {
    const userId = 'reserved-deposit-retro-move';
    const { sid, walletId, purpose } = await setup(userId);
    const first = await purpose('First');
    const second = await purpose('Second');
    const returnedOn = addDays(today, -1);
    const reservedOn = addDays(today, -2);
    const original = await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 10 * M, rateBps: 600, startDate: reservedOn, endDate: later, reservationId: first,
    }));
    const originalLot = (await reservations(sid)).lots[0];
    const path = `${base}/deposits/${original.id}`;
    await deposit(await postJson(path, sid, { reservationId: second }, 'PATCH'), 200);
    await deposit(await postJson(`${path}/close`, sid, { date: returnedOn, interest: 20_000 }), 200);

    const db = getDb(env);
    const ledger = new ReservationWritePlan(await loadReservationLedger(db, userId), userId, openingTime.toISOString());
    const [principal, earned] = ledger.state(returnedOn).lots;
    expect(principal).toMatchObject({ id: originalLot?.id, originDate: reservedOn, location: { walletId, purposeId: first } });
    expect(earned).toMatchObject({ originDate: returnedOn, amount: 20_000, location: { walletId, purposeId: first } });
    const { lots } = await reservations(sid);
    expect(lots).toEqual([
      expect.objectContaining({ id: principal?.id, location: { walletId, purposeId: second } }),
      expect.objectContaining({ id: earned?.id, location: { walletId, purposeId: second } }),
    ]);
    expect(await credit(userId, first)).toBe(0);
    expect(await credit(userId, second)).toBe(10 * M);

    const destination = await purpose('Third');
    expect((await postJson(`${base}/reservations/${second}/movements`, sid, {
      kind: 'move', requestId: 'move-returned', date: today, walletId, toReservationId: destination, amount: M,
    })).status).toBe(200);
    const removed = await call(path, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } });
    expect(removed.status).toBe(409);
    expect(await json(removed)).toMatchObject({ error: { message: expect.stringContaining('already used') } });
    expect(await credit(userId, destination)).toBe(M);
  });

  it.each([false, true])('protects reserved cash when deleting interest (interest moved = %s)', async (moved) => {
    const userId = `reserved-deposit-delete-${moved}`;
    const { sid, walletId, wallet, purpose } = await setup(userId);
    const reservationId = await purpose('House');
    const returned = await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 10 * M, rateBps: 600, startDate: addDays(today, -365), endDate: today,
    }));
    const interestWalletId = moved ? await wallet('Interest bank', 20 * M) : walletId;
    if (moved) {
      const edit = await postJson(`${base}/transactions/${returned.interestTxId}`, sid, {
        type: 'income', walletId: interestWalletId, categoryId: `${userId}:interest`, amount: 600_000, date: today,
      }, 'PATCH');
      expect(edit.status).toBe(200);
    }
    const reserve = await postJson(`${base}/reservations/${reservationId}/movements`, sid, {
      kind: 'reserve', requestId: 'reserve', date: today, walletId: interestWalletId, amount: 20_600_000,
    });
    expect(reserve.status).toBe(200);

    const response = await call(`${base}/deposits/${returned.id}`, { method: 'DELETE', headers: { Cookie: `sid=${sid}` } });
    expect(response.status).toBe(409);
    expect((await reservations(sid)).wallets.find((w) => w.walletId === interestWalletId)).toMatchObject({
      reservedMinor: 20_600_000, liquidMinor: 20_600_000, availableMinor: 0,
    });
  });

  it('matures a deposit assembled from many lots within the job statement budget', async () => {
    const userId = 'reserved-deposit-many-lots';
    const { sid, walletId, purpose } = await setup(userId);
    const reservationId = await purpose('House');
    const db = getDb(env);
    const plan = new ReservationWritePlan(await loadReservationLedger(db, userId), userId, openingTime.toISOString());
    const cash = plan.cash(walletId, reservationId);
    for (let i = 0; i < 35; i++) {
      plan.append({
        kind: 'contribution', amount: 100_000, date: today, reservationId, toHoldingId: cash.id,
        fromHoldingId: null, originMovementId: null, reversesMovementId: null, transactionId: null,
      });
    }
    await commitGuardedWrite(db, userId, () => [plan.guard(db), ...plan.items(db)]);
    await deposit(await postJson(`${base}/deposits`, sid, {
      walletId, amount: 3_500_000, rateBps: 600, startDate: today, endDate: later, reservationId,
      fundingLots: plan.nextMovements.map(({ id }) => ({ lotId: id, amount: 100_000 })),
    }));

    const runAt = new Date(`${later}T00:00:00.000Z`);
    vi.setSystemTime(runAt);
    expect((await runTermDeposits(env, runAt)).matured).toBe(1);
    const { lots } = await reservations(sid);
    expect(lots).toHaveLength(36);
    expect(lots.every(({ location }) => !location.depositId && location.purposeId === reservationId)).toBe(true);
  });
});
