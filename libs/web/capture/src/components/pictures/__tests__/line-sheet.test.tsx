import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CheckedLine } from '@cc/core-capture';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { checkedLine } from '../../../test/pictures';
import { CHECK, baseRoutes, renderResult, resultView } from '../../../test/resultApi';

type Api = Awaited<ReturnType<typeof renderResult>>;
const sent = (api: Api, method: string, path: string) => api.calls.filter((c) => c.method === method && c.path === path);
const CONFIRM = '/api/me/personal/planned/item-1/confirm';

const saveRoutes = {
  [`POST ${CHECK}/save`]: { rows: [{ lineId: 'a', itemId: 'item-1', state: 'added' }] },
  [`POST ${CONFIRM}`]: { ok: true, transactionId: 't1' },
};

async function openLine(over: Partial<CheckedLine> = {}, routes: Record<string, unknown> = {}, more: CheckedLine[] = []) {
  const lines = [checkedLine('a', over), ...more];
  const api = await renderResult({ ...baseRoutes(resultView({ lines })), ...routes });
  await userEvent.click(screen.getByTestId('bank-line-a'));
  await screen.findByTestId('line-sheet');
  return api;
}

const pickFood = async () => userEvent.click(await screen.findByTestId('line-recent-category-food'));

afterEach(() => {
  act(() => hideUndo());
  vi.unstubAllGlobals();
});

describe('the sheet of one bank line', () => {
  it('still moves missing lines on exit after Edit more fails', async () => {
    const api = await openLine({}, {
      [`POST ${CHECK}/save`]: () => Response.json({ error: { code: 'CONFLICT', message: 'changed' } }, { status: 409 }),
      [`POST ${CHECK}/leave`]: { moved: 1 },
    });
    await userEvent.click(screen.getByTestId('line-edit'));
    await screen.findByText('This one changed meanwhile. The check was loaded again.');
    act(() => void window.dispatchEvent(new Event('pagehide')));
    await waitFor(() => expect(sent(api, 'POST', `${CHECK}/leave`)).toHaveLength(1));
  });

  it('a doubtful amount says where to look on this device, and cannot be saved before it is confirmed', async () => {
    const api = await openLine(
      { state: 'unsure', doubts: ['amount'], usual: { categoryId: 'food', count: 4 } },
      { [`POST ${CHECK}/decide`]: resultView({ lines: [checkedLine('a')] }) },
    );
    expect(await screen.findByText('The picture is only on the device that read it. Compare with your bank app.')).toBeVisible();
    expect(screen.getByTestId('line-confirm')).toBeDisabled();
    expect(screen.getByTestId('line-other')).toBeDisabled();
    await userEvent.click(screen.getByTestId('doubt-amount-ok'));
    await waitFor(() => expect(sent(api, 'POST', `${CHECK}/decide`)[0]!.body).toEqual({ action: 'amount', lineId: 'a', amount: 38_000 }));
  });

  it.each([
    ['direction', 'doubt-direction-ok', { action: 'direction', lineId: 'a', direction: 'out' }],
    ['moment', 'doubt-moment-ok', { action: 'moment', lineId: 'a', date: '2026-08-31', time: '10:55:03' }],
    ['account', 'doubt-account-ok', { action: 'account', lineId: 'a', last4: '7890' }],
    ['overlap', 'doubt-separate', { action: 'overlap', lineId: 'a', keep: true }],
  ] as const)('a %s doubt is answered with one tap of what was read', async (doubt, button, body) => {
    const api = await openLine({ state: 'unsure', doubts: [doubt] }, { [`POST ${CHECK}/decide`]: resultView({ lines: [checkedLine('a')] }) });
    await userEvent.click(screen.getByTestId(button));
    await waitFor(() => expect(sent(api, 'POST', `${CHECK}/decide`)[0]!.body).toEqual(body));
  });

  it('says so and offers no save when the answered line matches a record', async () => {
    const match = {
      kind: 'transaction' as const, id: 't1', amount: 38_000, currency: 'VND', walletId: 'w1', at: '2026-08-31T10:55:00+07:00',
      hasTime: true, direction: 'out' as const, title: 'Coffee', categoryId: null, walletName: null, group: null, editable: true,
    };
    await openLine(
      { state: 'unsure', doubts: ['amount'] },
      { [`POST ${CHECK}/decide`]: resultView({ lines: [checkedLine('a', { state: 'matched', match })] }) },
    );
    await userEvent.click(screen.getByTestId('doubt-amount-ok'));
    expect(await screen.findByTestId('line-taken')).toHaveTextContent('This is already in CoinCrew: Coffee.');
    expect(screen.queryByTestId('line-confirm')).toBeNull();
  });

  it('removes a copy after its Undo has passed, and Undo keeps it', async () => {
    const api = await openLine({ state: 'unsure', doubts: ['overlap'] }, { [`POST ${CHECK}/decide`]: resultView({ lines: [] }) });
    await userEvent.click(screen.getByTestId('doubt-copy'));
    await waitFor(() => expect(screen.queryByTestId('bank-line-a')).toBeNull());
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(screen.getByTestId('bank-line-a')).toBeVisible();
    expect(sent(api, 'POST', `${CHECK}/decide`)).toHaveLength(0);

    await userEvent.click(screen.getByTestId('bank-line-a'));
    await userEvent.click(await screen.findByTestId('doubt-copy'));
    await screen.findByRole('button', { name: 'Undo' });
    act(() => void window.dispatchEvent(new Event('pagehide')));
    await waitFor(() => expect(sent(api, 'POST', `${CHECK}/decide`)[0]!.body).toEqual({ action: 'overlap', lineId: 'a', keep: false }));
  });

  it('saves one row, confirms it and opens the next line', async () => {
    const api = await openLine({ kind: 'card' }, saveRoutes, [checkedLine('b')]);
    await pickFood();
    await userEvent.click(screen.getByTestId('line-confirm'));
    await waitFor(() => expect(screen.getByTestId('line-sheet')).toHaveTextContent('SHOP b'));
    expect(sent(api, 'POST', `${CHECK}/save`)[0]!.body).toEqual({ rows: [{ lineId: 'a', walletId: 'w1', categoryId: 'food', toUpdate: false }] });
    expect(sent(api, 'POST', CONFIRM)[0]!.body).toMatchObject({
      entry: { type: 'expense', walletId: 'w1', categoryId: 'food', amount: 38_000, date: '2026-08-31', time: '10:55', note: 'SHOP a' },
    });
  });

  it('a lost connection before confirming: trying again confirms the same item', async () => {
    let tries = 0;
    const api = await openLine({}, {
      ...saveRoutes,
      [`POST ${CONFIRM}`]: () => {
        if (tries++ === 0) throw new TypeError('offline');
        return Response.json({ ok: true, transactionId: 't1' });
      },
    });
    await pickFood();
    await userEvent.click(screen.getByTestId('line-confirm'));
    expect(await screen.findByRole('alert')).toBeVisible();
    await userEvent.click(screen.getByTestId('line-confirm'));
    await waitFor(() => expect(screen.queryByTestId('line-sheet')).toBeNull());
    expect(sent(api, 'POST', CONFIRM)).toHaveLength(2);
    // A transfer's words never become the entry's note.
    expect(sent(api, 'POST', CONFIRM)[0]!.body).toMatchObject({ entry: { note: null } });
  });

  it.each([
    ['out', 'general'],
    ['in', 'other-in'],
  ] as const)('save as Other, money %s, sends toUpdate with %s', async (direction, category) => {
    const api = await openLine({ direction }, saveRoutes);
    await waitFor(() => expect(screen.getByTestId('line-other')).toBeEnabled());
    await userEvent.click(screen.getByTestId('line-other'));
    await waitFor(() => expect(sent(api, 'POST', CONFIRM)).toHaveLength(1));
    expect(sent(api, 'POST', `${CHECK}/save`)[0]!.body).toMatchObject({ rows: [{ categoryId: category, toUpdate: true }] });
  });

  it('a 409 saves nothing and loads the check again', async () => {
    const api = await openLine({}, {
      [`POST ${CHECK}/save`]: () => Response.json({ error: { code: 'CONFLICT', message: 'changed' } }, { status: 409 }),
    });
    await pickFood();
    const before = sent(api, 'GET', CHECK).length;
    await userEvent.click(screen.getByTestId('line-confirm'));
    expect(await screen.findByText('This one changed meanwhile. The check was loaded again.')).toBeVisible();
    await waitFor(() => expect(sent(api, 'GET', CHECK).length).toBeGreaterThan(before));
    expect(sent(api, 'POST', CONFIRM)).toHaveLength(0);
  });

  it('asks for an unknown wallet once for the lines of one account', async () => {
    let known: string | null = null;
    const view = () => resultView({ lines: [checkedLine('a', { walletId: known }), checkedLine('b', { walletId: known })] });
    const api = await renderResult({
      ...baseRoutes(view),
      [`POST ${CHECK}/decide`]: () => {
        known = 'w2';
        return Response.json(view());
      },
    });
    await userEvent.click(screen.getByTestId('bank-line-a'));
    await userEvent.click(await screen.findByTestId('line-wallet'));
    await userEvent.click(await screen.findByRole('button', { name: /Cash/ }));
    await waitFor(() => expect(screen.queryByTestId('line-wallet')).toBeNull());
    expect(sent(api, 'POST', `${CHECK}/decide`)[0]!.body).toEqual({ action: 'wallet', last4: '7890', walletId: 'w2' });
    expect(screen.getByTestId('bank-line-b')).not.toHaveTextContent('Which wallet?');
  });

  const person = (key: string, name: string) => ({
    key, name, nickname: null, userId: null, groupLabel: null, total: 38_000, waiting: [], linked: [],
    items: [{ tripId: 't1', tripName: 'Badminton Tuesday', kind: 'group', amount: 38_000, oldestOpenAt: '2026-08-01' }],
  });

  it('"Yes, Minh paid me back" records one payment, puts it in the wallet and adds no income', async () => {
    const api = await openLine({ direction: 'in' }, {
      'GET /api/me/people/summary': { people: [person('p:1', 'Minh')], incomplete: false },
      [`POST ${CHECK}/paid-back`]: { payments: [{ tripId: 't1', paymentId: 'pay-1', personName: 'Minh', amount: 38_000, open: true, tripName: 'Badminton Tuesday' }] },
      'PUT /api/me/personal/group-links/pay-1': { link: {} },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Yes, Minh paid me back' }));
    await waitFor(() => expect(sent(api, 'PUT', '/api/me/personal/group-links/pay-1')[0]!.body).toEqual({ walletId: 'w1' }));
    expect(sent(api, 'POST', `${CHECK}/paid-back`)[0]!.body).toEqual({ lineId: 'a', personKey: 'p:1', tripId: 't1' });
    expect(sent(api, 'POST', `${CHECK}/save`)).toHaveLength(0);
  });

  it('chooses nobody when several people owe this amount', async () => {
    const api = await openLine({ direction: 'in' }, {
      'GET /api/me/people/summary': { people: [person('p:1', 'Minh'), person('p:2', 'An')], incomplete: false },
    });
    const debts = await screen.findByTestId('line-debts');
    expect(within(debts).getAllByRole('button')).toHaveLength(2);
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    expect(sent(api, 'POST', `${CHECK}/paid-back`)).toHaveLength(0);
  });

  it('shows what the same sender was last time', async () => {
    await openLine({ direction: 'in', before: { title: 'Badminton' } });
    expect(screen.getByTestId('line-clue')).toHaveTextContent('Last time from this sender: Badminton.');
  });

  it('another currency only goes to the inbox', async () => {
    const api = await openLine({ currency: 'USD' }, saveRoutes);
    expect(screen.queryByTestId('line-confirm')).toBeNull();
    await userEvent.click(screen.getByTestId('line-send-inbox'));
    await waitFor(() => expect(sent(api, 'POST', `${CHECK}/save`)).toHaveLength(1));
    expect(sent(api, 'POST', CONFIRM)).toHaveLength(0);
  });

  it('"Edit more" saves the line first, opens the entry form and does not count as leaving', async () => {
    const api = await openLine({}, saveRoutes);
    await userEvent.click(screen.getByTestId('line-edit'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/entries/new'));
    expect(sent(api, 'POST', `${CHECK}/save`)[0]!.body).toMatchObject({ rows: [{ lineId: 'a', walletId: 'w1', toUpdate: false }] });
    expect(sent(api, 'POST', `${CHECK}/leave`)).toHaveLength(0);
  });

  it('says why Confirm is off', async () => {
    await openLine({ walletId: null });
    expect(screen.getByTestId('line-confirm')).toHaveAccessibleDescription('Pick a wallet to confirm');
  });

  it('names the record a doubtful line may already have, and offers no save', async () => {
    const match = {
      kind: 'transaction' as const, id: 't1', amount: 38_000, currency: 'VND', walletId: 'w1', at: '2026-08-31T10:55:00+07:00',
      hasTime: true, direction: 'out' as const, title: 'Coffee', categoryId: null, walletName: null, group: null, editable: true,
    };
    await openLine({ state: 'unsure', doubts: ['moment'], match });
    expect(screen.getByTestId('line-maybe-there')).toHaveTextContent('This may already be in CoinCrew: Coffee.');
    expect(screen.getByTestId('doubt-moment-ok')).toBeEnabled();
    expect(screen.queryByTestId('line-confirm')).toBeNull();
  });
});
