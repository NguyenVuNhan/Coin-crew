import { describe, expect, it } from 'vitest';
import type { ReservationsResponse } from '@cc/core-loans';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, seedLegacyStarters, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const date = '2026-12-20';
const M = 1_000_000;

async function setup(user: string) {
  const sid = await memberSid(user);
  await switchOn(user);
  await seedLegacyStarters(user);
  const { wallet } = await json<{ wallet: { id: string } }>(
    await addWallet(sid, { name: 'Cash', startAmount: 60 * M, startDate: date }),
  );
  return { sid, walletId: wallet.id };
}

async function purpose(sid: string, requestId = 'purpose') {
  const response = await postJson(`${base}/reservations`, sid, { name: 'House', requestId });
  expect(response.status).toBe(201);
  return (await json<{ reservation: { id: string; revision: number } }>(response)).reservation;
}

function movement(sid: string, id: string, walletId: string, requestId: string, changes = {}) {
  return postJson(`${base}/reservations/${id}/movements`, sid, {
    kind: 'reserve', amount: 40 * M, walletId, date, requestId, ...changes,
  });
}

function get(sid: string, path: string, method = 'GET') {
  return call(`${base}/${path}`, { headers: { Cookie: `sid=${sid}` }, method });
}

async function totals(sid: string, walletId: string) {
  const response = await get(sid, 'reservations');
  expect(response.status).toBe(200);
  const { wallets } = await json<ReservationsResponse>(response);
  return wallets.find((wallet) => wallet.walletId === walletId);
}

describe('cash reservations', () => {
  it('lets the starting balance change only while it still covers reserved cash', async () => {
    const { sid, walletId } = await setup('reservation-start-balance');
    const { id } = await purpose(sid);
    expect((await movement(sid, id, walletId, 'claim')).status).toBe(200);

    const edit = (startAmount: number) => postJson(`${base}/wallets/${walletId}`, sid, { startAmount }, 'PATCH');
    expect((await edit(39 * M)).status).toBe(409);
    expect(await totals(sid, walletId)).toMatchObject({ availableMinor: 20 * M, reservedMinor: 40 * M });

    expect((await edit(45 * M)).status).toBe(200);
    expect(await totals(sid, walletId)).toMatchObject({ availableMinor: 5 * M, reservedMinor: 40 * M });
  });

  it('races two 40M claims against 60M', async () => {
    const { sid, walletId } = await setup('reservation-race');
    const a = await purpose(sid, 'purpose-a');
    const b = await purpose(sid, 'purpose-b');
    const responses = await Promise.all([
      movement(sid, a.id, walletId, 'claim-a'),
      movement(sid, b.id, walletId, 'claim-b'),
    ]);
    expect(responses.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await totals(sid, walletId)).toMatchObject({
      availableMinor: 20 * M, reservedMinor: 40 * M, lockedMinor: 0,
    });
    expect(await json(await get(sid, 'wallets'))).toMatchObject({
      wallets: [{ id: walletId, balance: 60 * M, liquidMinor: 60 * M, availableMinor: 20 * M, reservedMinor: 40 * M }],
    });
  });

  it('replays committed request IDs and rejects changed commands or stale revisions', async () => {
    const { sid, walletId } = await setup('reservation-retry');
    const a = await purpose(sid);
    const claims = await Promise.all([
      movement(sid, a.id, walletId, 'claim', { revision: a.revision }),
      movement(sid, a.id, walletId, 'claim', { revision: a.revision }),
    ]);
    expect(claims.map((response) => response.status)).toEqual([200, 200]);
    expect(await json(claims[0]!)).toEqual(await json(claims[1]!));
    expect((await movement(sid, a.id, walletId, 'claim', { amount: 1 })).status).toBe(409);
    expect((await movement(sid, a.id, walletId, 'stale', { amount: 1, revision: a.revision })).status).toBe(409);
  });

  it('serializes the first reservation against a concurrent ordinary debit', async () => {
    const owner = 'reservation-first-debit';
    const { sid, walletId } = await setup(owner);
    const a = await purpose(sid);
    const [claim, entry] = await Promise.all([
      movement(sid, a.id, walletId, 'claim'),
      postJson(`${base}/transactions`, sid, {
        type: 'expense', walletId, categoryId: `${owner}:food`, amount: 40 * M, date,
      }),
    ]);
    expect([200, 409]).toContain(claim.status);
    expect(entry.status).toBe(claim.status === 200 ? 409 : 201);
    expect(await totals(sid, walletId)).toMatchObject({ availableMinor: 20 * M });
  });

  it('rejects foreign IDs and wallet deletion while history references the wallet', async () => {
    const { sid, walletId } = await setup('reservation-owner');
    const foreign = await setup('reservation-foreign');
    const a = await purpose(sid);
    expect((await movement(foreign.sid, a.id, foreign.walletId, 'foreign-purpose')).status).toBe(404);
    expect((await movement(sid, a.id, foreign.walletId, 'foreign-wallet')).status).toBe(404);
    expect((await movement(sid, a.id, walletId, 'claim')).status).toBe(200);
    expect((await get(sid, `wallets/${walletId}`, 'DELETE')).status).toBe(409);
  });

  it('reverses confirmed reserved spending on edit and deletion', async () => {
    const owner = 'reservation-spend';
    const { sid, walletId } = await setup(owner);
    const a = await purpose(sid);
    expect((await movement(sid, a.id, walletId, 'claim')).status).toBe(200);
    const expense = { type: 'expense', walletId, categoryId: `${owner}:food`, date, amount: 30 * M };
    expect((await postJson(`${base}/transactions`, sid, expense)).status).toBe(409);
    const created = await postJson(`${base}/transactions`, sid, {
      ...expense, reservationReleases: [{ reservationId: a.id, amount: 10 * M }],
    });
    expect(created.status).toBe(201);
    const { entries: [{ id }] } = await json<{ entries: [{ id: string }] }>(created);
    expect(await totals(sid, walletId)).toMatchObject({ availableMinor: 0, reservedMinor: 30 * M });
    const detail = await get(sid, `transactions/${id}`);
    expect(await json(detail)).toMatchObject({
      entry: { reservationReleases: [{ reservationId: a.id, amount: 10 * M }] },
    });
    expect((await postJson(`${base}/transactions/${id}`, sid, { ...expense, amount: 15 * M }, 'PATCH')).status).toBe(200);
    expect(await totals(sid, walletId)).toMatchObject({ availableMinor: 5 * M, reservedMinor: 40 * M });
    expect((await get(sid, `transactions/${id}`, 'DELETE')).status).toBe(200);
    expect(await totals(sid, walletId)).toMatchObject({ availableMinor: 20 * M, reservedMinor: 40 * M });
    const restore = await postJson(`${base}/transactions/restore`, sid, {
      entries: [{
        ...expense, id, tags: [], createdAt: `${date}T00:00:00.000Z`,
        reservationReleases: [{ reservationId: a.id, amount: 10 * M }],
      }],
    });
    expect(restore.status).toBe(200);
    expect(await totals(sid, walletId)).toMatchObject({ availableMinor: 0, reservedMinor: 30 * M });
  });

  it('carries selected reserved lots across a transfer and restores them on delete', async () => {
    const { sid, walletId } = await setup('reservation-transfer');
    const a = await purpose(sid);
    const claim = await movement(sid, a.id, walletId, 'claim');
    expect(claim.status).toBe(200);
    const { movements: [{ id: lotId }] } = await json<{ movements: [{ id: string }] }>(claim);
    const { wallet } = await json<{ wallet: { id: string } }>(
      await addWallet(sid, { name: 'Destination', startAmount: 0, startDate: date }),
    );
    const input = { type: 'transfer', fromWalletId: walletId, toWalletId: wallet.id, amountSent: 30 * M, date };
    expect((await postJson(`${base}/transactions`, sid, input)).status).toBe(409);
    const response = await postJson(`${base}/transactions`, sid, {
      ...input,
      reservationTransfers: [{ reservationId: a.id, amount: 10 * M, lots: [{ lotId, amount: 10 * M }] }],
    });
    expect(response.status).toBe(201);
    expect(await totals(sid, walletId)).toMatchObject({ reservedMinor: 30 * M, availableMinor: 0 });
    expect(await totals(sid, wallet.id)).toMatchObject({ reservedMinor: 10 * M, availableMinor: 20 * M });
    const { entries: [{ id }] } = await json<{ entries: [{ id: string }] }>(response);
    expect((await get(sid, `transactions/${id}`, 'DELETE')).status).toBe(200);
    expect(await totals(sid, wallet.id)).toMatchObject({ reservedMinor: 0, availableMinor: 0 });
    expect(await totals(sid, walletId)).toMatchObject({ reservedMinor: 40 * M, availableMinor: 20 * M });
  });
});
