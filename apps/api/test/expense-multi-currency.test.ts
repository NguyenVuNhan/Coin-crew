import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import type { ExpenseFxInput, ExpenseInput, ExpensePayView } from '@cc/core-groups';
import type { ExpenseMeta, TripView } from '@cc/core';
import { call, guestHeaders, json, memberSid, PID, seedMinhBank, seedTrip, T, U } from './helpers';
import { bumpVersion, makeSport } from './fund-helpers';

const base = `/api/trips/${T.tripId}`;
const send = (method: string, path: string, headers: Record<string, string>, body?: unknown) =>
  call(`${base}${path}`, {
    method,
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const minh = async () => ({ Cookie: `sid=${await memberSid(U.minh, 'Minh')}` });
const view = (headers: Record<string, string>) => json<TripView>(call(base, { headers }));

async function sql(query: string, ...binds: unknown[]): Promise<void> {
  await env.DB.prepare(query).bind(...binds).run();
}

async function setMultiCurrency(on: boolean): Promise<void> {
  await sql('UPDATE trips SET multi_currency = ? WHERE id = ?', on ? 1 : 0, T.tripId);
  await bumpVersion();
}

type TxRow = { id: string; amount: number; currency: string; meta_json: string | null; status: string; is_latest: number };
type ShareRow = { participant_id: string; input_value: number; input_auto: number; amount: number };

async function txRow(id: string): Promise<TxRow> {
  return (await env.DB.prepare('SELECT id, amount, currency, meta_json, status, is_latest FROM transactions WHERE id = ?').bind(id).first<TxRow>())!;
}
async function headOf(rootId: string): Promise<TxRow> {
  return (await env.DB.prepare('SELECT id, amount, currency, meta_json, status, is_latest FROM transactions WHERE root_id = ? AND is_latest = 1').bind(rootId).first<TxRow>())!;
}
async function sharesOf(id: string): Promise<ShareRow[]> {
  const res = await env.DB.prepare(
    'SELECT ts.participant_id, ts.input_value, ts.input_auto, ts.amount FROM transaction_shares ts JOIN participants p ON p.id = ts.participant_id WHERE ts.transaction_id = ? ORDER BY p.sort_order',
  ).bind(id).all<ShareRow>();
  return res.results;
}
const metaOf = (row: TxRow) => (row.meta_json ? (JSON.parse(row.meta_json) as ExpenseMeta) : null);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const THREE = [PID.M, PID.A, PID.B];
const CNY_TOTAL: ExpenseFxInput = { currency: 'CNY', amount: 18500, rate: 3613.243243, rateMode: 'total', rateSource: 'manual' };

const cnyEqual = (over: Partial<ExpenseInput> = {}): ExpenseInput => ({
  description: 'Lẩu Trùng Khánh',
  amount: 668450,
  spentOn: '2026-10-11',
  payerId: PID.M,
  mode: 'equal',
  entries: THREE.map((participantId) => ({ participantId, value: 1 })),
  fx: CNY_TOTAL,
  ...over,
});

const add = async (headers: Record<string, string>, input: ExpenseInput) => {
  const res = await send('POST', '/expenses', headers, input);
  expect(res.status).toBe(201);
  return (await json<{ expenseId: string }>(res)).expenseId;
};

beforeEach(async () => {
  await seedTrip();
  await setMultiCurrency(true);
});

describe('foreign-currency expenses: add', () => {
  it('stores VND amount + exact VND shares, meta.fx with foreign shares, and updates fxContext', async () => {
    const headers = await minh();
    const id = await add(headers, cnyEqual());

    const row = await txRow(id);
    expect(row.amount).toBe(668450);
    expect(row.currency).toBe('VND');
    const shares = await sharesOf(id);
    expect(shares.map((s) => s.participant_id)).toEqual(THREE);
    expect(sum(shares.map((s) => s.amount))).toBe(668450);

    const fx = metaOf(row)!.fx!;
    expect(fx).toMatchObject({ currency: 'CNY', amount: 18500, rate: 3613.243243, rateMode: 'total', rateSource: 'manual' });
    expect(sum(fx.shares.map((s) => s.amount))).toBe(18500);
    expect(fx.shares.map((s) => s.participantId)).toEqual(THREE);

    const v = await view(headers);
    expect(v.fxContext?.lastCurrency).toBe('CNY');
    expect(v.fxContext?.rates.CNY?.rate).toBe(3613.243243);

    const activity = await env.DB.prepare("SELECT details_json FROM activity WHERE action = 'expense_added' ORDER BY created_at DESC LIMIT 1").first<{ details_json: string }>();
    expect(JSON.parse(activity!.details_json)).toMatchObject({ fxCurrency: 'CNY', fxAmount: 18500, fxRate: 3613.243243 });
  });

  it('canonicalizes the stored rate from the bank VND total in total mode', async () => {
    const headers = await minh();
    const id = await add(headers, cnyEqual({ fx: { ...CNY_TOTAL, rate: 3615 } }));
    expect(metaOf(await txRow(id))!.fx!.rate).toBe(3613.243243);
  });

  it('amounts split with a blank box: foreign shares from inputs, proportional VND shares summing to amount', async () => {
    const headers = await minh();
    const id = await add(headers, cnyEqual({
      mode: 'amounts',
      entries: [
        { participantId: PID.M, value: 10000 },
        { participantId: PID.A, value: 5000 },
        { participantId: PID.B, value: null },
      ],
    }));
    const fx = metaOf(await txRow(id))!.fx!;
    expect(fx.shares).toEqual([
      { participantId: PID.M, amount: 10000, inputValue: 10000 },
      { participantId: PID.A, amount: 5000, inputValue: 5000 },
      { participantId: PID.B, amount: 3500, inputValue: null },
    ]);
    const shares = await sharesOf(id);
    expect(sum(shares.map((s) => s.amount))).toBe(668450);
    // Proportional: 10000/18500 of 668450 ≈ 361324.
    expect(Math.abs(shares[0]!.amount - 361324)).toBeLessThanOrEqual(1);
    // Legacy VND readers see the VND share as a fixed box.
    for (const s of shares) {
      expect(s.input_value).toBe(s.amount);
      expect(s.input_auto).toBe(0);
    }
  });

  it('zero foreign share gets 0₫ in an amounts split', async () => {
    const headers = await minh();
    const id = await add(headers, cnyEqual({
      mode: 'amounts',
      entries: [
        { participantId: PID.M, value: 0 },
        { participantId: PID.A, value: 10000 },
        { participantId: PID.B, value: 8500 },
      ],
    }));
    const shares = await sharesOf(id);
    expect(shares[0]!.amount).toBe(0);
    expect(sum(shares.map((s) => s.amount))).toBe(668450);
  });

  it('adjust split computes foreign shares and VND shares summing to their totals', async () => {
    const headers = await minh();
    const id = await add(headers, cnyEqual({
      mode: 'adjust',
      entries: [
        { participantId: PID.M, value: 1500 },
        { participantId: PID.A, value: 0 },
        { participantId: PID.B, value: 0 },
      ],
    }));
    const fx = metaOf(await txRow(id))!.fx!;
    expect(sum(fx.shares.map((s) => s.amount))).toBe(18500);
    expect(fx.shares.map((s) => s.inputValue)).toEqual([1500, 0, 0]);
    expect(fx.shares[0]!.amount).toBeGreaterThan(fx.shares[1]!.amount);
    const shares = await sharesOf(id);
    expect(sum(shares.map((s) => s.amount))).toBe(668450);
  });
});

describe('foreign-currency expenses: guards', () => {
  it('rejects fx on a sport group (403)', async () => {
    await makeSport();
    const res = await send('POST', '/expenses', await minh(), cnyEqual());
    expect(res.status).toBe(403);
  });

  it('rejects fx on a direct group (403)', async () => {
    await sql("UPDATE trips SET preset = 'direct' WHERE id = ?", T.tripId);
    await bumpVersion();
    const res = await send('POST', '/expenses', await minh(), cnyEqual());
    expect(res.status).toBe(403);
  });

  it('rejects a new foreign expense when multiCurrency is off (403)', async () => {
    await setMultiCurrency(false);
    const res = await send('POST', '/expenses', await minh(), cnyEqual());
    expect(res.status).toBe(403);
  });

  it('rejects fx combined with paidFromFund or sport meta (422)', async () => {
    const headers = await minh();
    const fund = await send('POST', '/expenses', headers, cnyEqual({ entries: [], meta: { paidFromFund: true } }));
    expect(fund.status).toBe(422);
    const sport = await send('POST', '/expenses', headers, cnyEqual({
      mode: 'amounts',
      meta: { sport: { court: 668450, extra: 0, shuttlecocks: [], rule: { kind: 'equal' }, entries: [], maleSlotRate: 0, femaleSlotRate: 0 } },
    }));
    expect(sport.status).toBe(422);
  });

  it('rejects a VND amount that does not match fx.amount × rate (422)', async () => {
    const headers = await minh();
    const rateMode = await send('POST', '/expenses', headers, cnyEqual({ amount: 700000, fx: { ...CNY_TOTAL, rate: 3613, rateMode: 'rate' } }));
    expect(rateMode.status).toBe(422);
    const totalMode = await send('POST', '/expenses', headers, cnyEqual({ amount: 700000 }));
    expect(totalMode.status).toBe(422);
  });

  it('rejects invalid fx fields (422)', async () => {
    const headers = await minh();
    for (const fx of [
      { ...CNY_TOTAL, currency: 'VND' },
      { ...CNY_TOTAL, currency: 'XXX' },
      { ...CNY_TOTAL, amount: 0 },
      { ...CNY_TOTAL, amount: 185.5 },
      { ...CNY_TOTAL, rate: 0 },
      { ...CNY_TOTAL, rateMode: 'other' },
      { ...CNY_TOTAL, rateSource: 'bank' },
      'CNY',
    ]) {
      const res = await send('POST', '/expenses', headers, { ...cnyEqual(), fx });
      expect(res.status).toBe(422);
    }
  });

  it('ignores a client-supplied meta.fx when fx is not sent (VND expense)', async () => {
    const headers = await minh();
    const id = await add(headers, cnyEqual({ fx: undefined, meta: { fx: { ...CNY_TOTAL, shares: [] } } }));
    expect(metaOf(await txRow(id))?.fx).toBeUndefined();
  });

  it('after the switch is turned off: keeps editing in the same currency or back to VND, but not a new currency', async () => {
    const headers = await minh();
    const id = await add(headers, cnyEqual());
    await setMultiCurrency(false);

    const sameCurrency = await send('PATCH', `/expenses/${id}`, headers, cnyEqual({
      amount: 722649,
      fx: { currency: 'CNY', amount: 20000, rate: 3613.243243, rateMode: 'rate', rateSource: 'group' },
    }));
    expect(sameCurrency.status).toBe(200);
    const afterSame = await headOf(id);
    expect(afterSame.amount).toBe(722649);
    expect(metaOf(afterSame)!.fx).toMatchObject({ currency: 'CNY', amount: 20000, rate: 3613.243243 });

    const usd = await send('PATCH', `/expenses/${id}`, headers, cnyEqual({
      amount: 259000,
      fx: { currency: 'USD', amount: 1000, rate: 25900, rateMode: 'rate' },
    }));
    expect(usd.status).toBe(403);

    const backToVnd = await send('PATCH', `/expenses/${id}`, headers, cnyEqual({ amount: 600000, fx: null }));
    expect(backToVnd.status).toBe(200);
    const afterVnd = await headOf(id);
    expect(afterVnd.amount).toBe(600000);
    expect(metaOf(afterVnd)?.fx).toBeUndefined();
    expect(sum((await sharesOf(afterVnd.id)).map((s) => s.amount))).toBe(600000);
  });
});

describe('fxContext ordering and pending isolation', () => {
  it('editing an older expense keeps the newer rate; a pending guest expense counts only once approved', async () => {
    const headers = await minh();
    const day1 = await add(headers, cnyEqual({
      description: 'Day 1',
      amount: 355000,
      fx: { currency: 'CNY', amount: 10000, rate: 3550, rateMode: 'rate' },
    }));
    const day3 = await add(headers, cnyEqual({
      description: 'Day 3',
      amount: 362000,
      fx: { currency: 'CNY', amount: 10000, rate: 3620, rateMode: 'rate' },
    }));
    // Pin creation times so ordering does not depend on the test clock.
    await sql('UPDATE transactions SET created_at = ? WHERE id = ?', '2026-10-10T00:00:00.000Z', day1);
    await sql('UPDATE transactions SET created_at = ? WHERE id = ?', '2026-10-12T00:00:00.000Z', day3);
    await bumpVersion();

    const edit = await send('PATCH', `/expenses/${day1}`, headers, cnyEqual({
      description: 'Day 1 · edited',
      amount: 355000,
      fx: { currency: 'CNY', amount: 10000, rate: 3550, rateMode: 'rate' },
    }));
    expect(edit.status).toBe(200);
    let v = await view(headers);
    expect(v.fxContext?.rates.CNY?.rate).toBe(3620);
    expect(v.fxContext?.lastCurrency).toBe('CNY');

    const guest = await guestHeaders(PID.A);
    const pendingId = await add(guest, cnyEqual({
      description: 'Guest dinner',
      payerId: PID.A,
      amount: 259000,
      fx: { currency: 'USD', amount: 1000, rate: 25900, rateMode: 'rate' },
    }));
    expect((await txRow(pendingId)).status).toBe('pending');
    v = await view(headers);
    expect(v.fxContext?.lastCurrency).toBe('CNY');
    expect(v.fxContext?.rates.USD).toBeUndefined();

    const approve = await send('POST', `/expenses/${pendingId}/approve`, headers, {});
    expect(approve.status).toBeLessThan(300);
    v = await view(headers);
    expect(v.fxContext?.rates.USD?.rate).toBe(25900);
    expect(v.fxContext?.rates.CNY?.rate).toBe(3620);
  });
});

describe('rollback and pay view', () => {
  it('rollback restores the target version meta.fx and VND shares', async () => {
    const headers = await minh();
    const id = await add(headers, cnyEqual());
    const originalShares = await sharesOf(id);
    const originalFx = metaOf(await txRow(id))!.fx;

    const toVnd = await send('PATCH', `/expenses/${id}`, headers, cnyEqual({ amount: 600000, fx: null }));
    expect(toVnd.status).toBe(200);
    const res = await send('POST', `/expenses/${id}/rollback`, headers, { targetHistoryId: id });
    expect(res.status).toBe(200);

    const head = await headOf(id);
    expect(head.amount).toBe(668450);
    expect(metaOf(head)!.fx).toEqual(originalFx);
    expect((await sharesOf(head.id)).map((s) => [s.participant_id, s.amount])).toEqual(
      originalShares.map((s) => [s.participant_id, s.amount]),
    );
  });

  it('pay view includes fx with the row foreign share next to the exact VND share', async () => {
    await seedMinhBank();
    const id = await add(await minh(), cnyEqual());
    const vndShare = (await sharesOf(id)).find((s) => s.participant_id === PID.A)!.amount;

    const pv = await json<ExpensePayView>(call(`${base}/expenses/${id}/pay`, { headers: await guestHeaders(PID.A) }));
    expect(pv.expense.fx).toEqual({ currency: 'CNY', amount: 18500, rate: 3613.243243, rateMode: 'total', shareAmount: 6167 });
    expect(pv.row.share).toBe(vndShare);
    expect(pv.pay?.amount).toBe(vndShare);
    expect(pv.pay?.payload).toBeTruthy();
  });

  it('pay view of a VND expense has no fx', async () => {
    await seedMinhBank();
    const id = await add(await minh(), cnyEqual({ fx: undefined }));
    const pv = await json<ExpensePayView>(call(`${base}/expenses/${id}/pay`, { headers: await guestHeaders(PID.A) }));
    expect(pv.expense.fx).toBeUndefined();
  });
});
