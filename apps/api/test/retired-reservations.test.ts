import { expect, it } from 'vitest';
import { call, json, memberSid } from './helpers';
import { addWallet, postJson, switchOn } from './personal-helpers';

const base = '/api/me/personal';
const path = base + '/reservations';

it('an old app sees nothing reserved', async () => {
  const sid = await memberSid('old-reader');
  await switchOn('old-reader');
  const response = await addWallet(sid, {
    name: 'Savings', kind: 'saving', startAmount: 1000, startDate: '2026-01-01',
  });
  expect(response.status).toBe(201);
  const { wallet: { id: walletId } } = await json<{ wallet: { id: string } }>(response);
  expect((await postJson(base + '/deposits', sid, {
    walletId, amount: 500, rateBps: 600, startDate: '2026-01-01', endDate: '2030-01-01', requestId: 'deposit',
  })).status).toBe(201);
  const result = await call(path, { headers: { Cookie: `sid=${sid}` } });
  expect(result.status).toBe(200);
  expect(await json(result)).toEqual({
    reservations: [], lots: [],
    wallets: [{ walletId, reservedMinor: 0, liquidMinor: 500, availableMinor: 500, lockedMinor: 500 }],
  });
});

it('an old app gets a clear answer when it reserves', async () => {
  const sid = await memberSid('old-writer');
  await switchOn('old-writer');
  for (const url of [path, path + '/old/movements']) {
    const result = await postJson(url, sid, {});
    expect(result.status).toBe(409);
    expect(await json(result)).toMatchObject({
      error: { code: 'CONFLICT', message: 'Reserving money was removed. Refresh the app.' },
    });
  }
});
