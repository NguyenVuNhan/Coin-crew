import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BankCheckView, CheckedLine } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { checkedLine } from '../../../test/pictures';
import { BASE, CHECK, baseRoutes, renderResult, resultView } from '../../../test/resultApi';
import { InboxRow } from '../../inbox/InboxRow';

const matched = (id: string) => checkedLine(id, { state: 'matched' });
const calls = (api: Awaited<ReturnType<typeof renderResult>>, method: string, path: string) =>
  api.calls.filter((c) => c.method === method && c.path === path);

const record = {
  kind: 'transaction' as const, id: 't1', amount: 38_000, currency: 'VND', walletId: 'w1', at: '2026-08-31T10:00:00+07:00',
  hasTime: true, direction: 'out' as const, title: 'Coffee', categoryId: null, walletName: null, group: null, editable: true,
};
const gap = { id: 'g1', last4: '7890', from: '2026-12-29T09:24:00', to: '2026-12-29T10:16:00', amount: 120_000, hint: false, accepted: false };

afterEach(() => {
  setLang('en', false);
  act(() => hideUndo());
  vi.unstubAllGlobals();
});

describe('result of a bank check', () => {
  it('says "All agree" when every line matches', async () => {
    await renderResult(baseRoutes(resultView({ lines: [matched('a')] })));
    expect(screen.getByTestId('pictures-heading')).toHaveTextContent('All agree');
  });

  it.each<[string, Partial<BankCheckView>]>([
    ['missing', { lines: [checkedLine('a')] }],
    ['different_date', { lines: [checkedLine('a', { state: 'different_date', match: record })] }],
    ['different_wallet', { lines: [checkedLine('a', { state: 'different_wallet', match: record })] }],
    ['unsure', { lines: [checkedLine('a', { state: 'unsure', options: [record] })] }],
    ['waiting', { lines: [checkedLine('a', { state: 'waiting', match: { ...record, kind: 'item' } })] }],
    ['unread card', { lines: [matched('a')], unreadCards: 1 }],
    ['unknown picture', { lines: [matched('a')], unknownPictures: 1 }],
    ['gap', { lines: [matched('a')], gaps: [gap] }],
  ])('no "All agree" with one %s', async (_, over) => {
    await renderResult(baseRoutes(resultView(over)));
    expect(screen.getByTestId('pictures-heading')).not.toHaveTextContent('All agree');
  });

  it('shows 5 missing, 40 read, 33 already there, and 2 that look different apart from them', async () => {
    const lines = [
      ...Array.from({ length: 5 }, (_, i) => checkedLine(`m${i}`)),
      ...Array.from({ length: 33 }, (_, i) => matched(`ok${i}`)),
      checkedLine('d1', { state: 'different_date', match: record }),
      checkedLine('d2', { state: 'unsure', options: [record] }),
    ];
    await renderResult(baseRoutes(resultView({ lines })));
    const result = screen.getByTestId('pictures-result');
    expect(screen.getByTestId('pictures-heading')).toHaveTextContent('5 missing');
    expect(result).toHaveTextContent('40 items read, 33 already in CoinCrew');
    expect(result).toHaveTextContent('2 look different');
    expect(screen.getAllByTestId(/^bank-line-m/)).toHaveLength(5);
    expect(screen.queryByTestId('bank-line-d1')).toBeNull();
  });

  it('counts a doubtful line as missing only without a record, and lists both with what is unclear', async () => {
    const lines = [
      checkedLine('a', { state: 'unsure', doubts: ['amount'] }),
      checkedLine('b', { state: 'unsure', doubts: ['moment'], match: record }),
    ];
    await renderResult(baseRoutes(resultView({ lines })));
    expect(screen.getByTestId('pictures-heading')).toHaveTextContent('1 missing');
    expect(screen.getByTestId('pictures-result')).toHaveTextContent('1 look different');
    expect(screen.getByTestId('bank-line-a')).toHaveTextContent('Check the amount');
    expect(screen.getByTestId('bank-line-b')).toHaveTextContent('Check the time');
  });

  it('a gap shows from, to and amount, offers a picture, and stays after everything is saved', async () => {
    await renderResult(baseRoutes(resultView({ lines: [checkedLine('a', { state: 'matched', added: true })], gaps: [gap] })));
    expect(screen.getByTestId('pictures-heading')).toHaveTextContent('All 1 sorted');
    const box = screen.getByTestId('pictures-gap');
    expect(box).toHaveTextContent('29/12, 09:24–10:16');
    expect(box).toHaveTextContent('120.000');
    expect(await within(box).findByRole('button', { name: 'Add a picture of that time' })).toBeVisible();
  });

  it('saves the ones that look fine: only sure lines, confirmed in parts of 15', async () => {
    const usual = { categoryId: 'food', count: 4 };
    const sure = Array.from({ length: 16 }, (_, i) => checkedLine(`s${i}`, { kind: 'card', usual }));
    const lines = [
      ...sure,
      checkedLine('noWallet', { usual, walletId: null }),
      checkedLine('noUsual'),
      checkedLine('doubt', { usual, state: 'unsure', doubts: ['amount'] }),
    ];
    const api = await renderResult({
      ...baseRoutes(resultView({ lines })),
      [`POST ${CHECK}/save`]: async (init?: RequestInit) => {
        const { rows } = JSON.parse(String(init!.body)) as { rows: { lineId: string }[] };
        return Response.json({ rows: rows.map((r) => ({ lineId: r.lineId, itemId: `item-${r.lineId}`, state: 'added' })) });
      },
      'POST /api/me/personal/inbox/confirm-batch': { results: [] },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Save the 16 that look fine' }));
    await waitFor(() => expect(calls(api, 'POST', '/api/me/personal/inbox/confirm-batch')).toHaveLength(2));
    const saved = calls(api, 'POST', `${BASE}/check-1/save`)[0]!.body as { rows: { lineId: string; categoryId: string }[] };
    expect(saved.rows.map((r) => r.lineId)).toEqual(sure.map((l) => l.id));
    expect(saved.rows.every((r) => r.categoryId === 'food')).toBe(true);
    expect(calls(api, 'POST', '/api/me/personal/inbox/confirm-batch').map((c) => (c.body as { ids: string[] }).ids.length))
      .toEqual([15, 1]);
  });

  it('leaving moves the rest to the inbox with one request, and opening a line is not leaving', async () => {
    const api = await renderResult({
      ...baseRoutes(resultView({ lines: [checkedLine('a')] })),
      [`POST ${CHECK}/leave`]: { moved: 1 },
    });
    expect(screen.getByTestId('pictures-result')).toHaveTextContent('When you leave, the rest go to your inbox.');
    await userEvent.click(screen.getByTestId('bank-line-a'));
    await screen.findByTestId('line-sheet');
    await userEvent.keyboard('{Escape}');
    expect(calls(api, 'POST', `${BASE}/check-1/leave`)).toHaveLength(0);
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(await screen.findByText('1 moved to your inbox')).toBeVisible();
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(calls(api, 'POST', `${BASE}/check-1/leave`)).toHaveLength(1);
  });

  it('going back inside the app leaves once; with nothing missing it does not', async () => {
    const api = await renderResult({
      ...baseRoutes(resultView({ lines: [checkedLine('a')] })),
      [`POST ${CHECK}/leave`]: { moved: 1 },
    });
    await userEvent.click(within(screen.getByRole('banner')).getByRole('link'));
    await waitFor(() => expect(calls(api, 'POST', `${BASE}/check-1/leave`)).toHaveLength(1));
  });

  it('does not leave when nothing is missing', async () => {
    const api = await renderResult(baseRoutes(resultView({ lines: [matched('a')] })));
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(calls(api, 'POST', `${BASE}/check-1/leave`)).toHaveLength(0);
  });

  it('shows a moved line as waiting and opens it in the line sheet', async () => {
    const line = checkedLine('a', { state: 'waiting', match: { ...record, kind: 'item', id: 'item-1' } });
    await renderResult(baseRoutes(resultView({ lines: [line] })));
    expect(screen.getByTestId('pictures-heading')).toHaveTextContent('1 waiting in your inbox');
    await userEvent.click(screen.getByTestId('bank-line-a'));
    expect(await screen.findByTestId('line-sheet')).toBeVisible();
    expect(screen.getByTestId('line-other')).toBeEnabled();
  });

  it('an inbox row of a transfer shows the bank\'s words as its title', () => {
    render(
      <InboxRow
        item={{
          id: 'i1', kind: 'capture', status: 'waiting', dueOn: '2026-08-31', ruleId: null, draft: null,
          capture: {
            draft: { type: 'expense', amount: 38_000, currency: 'VND', walletId: null, categoryId: null, merchant: null, occurredAt: '2026-08-31T10:55:00+07:00', time: '10:55', note: null, tags: [] },
            meta: { source: 'picture:VCB', templateId: null, trusted: false, explicitFields: true, notPayment: false, balance: null, accountLast4: null, importId: 'check-1', bankWords: 'CT tu NGUYEN VAN A', needsAmount: false, clue: null, merchantKey: null },
            flags: [], hasRaw: false,
          },
        } as never}
        walletsById={new Map()} categoriesById={new Map()} assetsById={new Map()}
        onOpen={() => {}} onConfirm={() => {}} onDismiss={() => {}} onOpenFlag={() => {}}
      />,
    );
    expect(screen.getByText('CT tu NGUYEN VAN A')).toBeVisible();
  });

  it('before any wallet is chosen, does not show "already in CoinCrew" or "look different" counts (en and vi)', async () => {
    const lines = [
      checkedLine('m1', { walletId: null, state: 'missing' }),
      checkedLine('m2', { walletId: null, state: 'missing' }),
      checkedLine('u1', { walletId: null, state: 'unsure', match: record }),
      checkedLine('u2', { walletId: null, state: 'unsure', match: record }),
    ];
    await renderResult(baseRoutes(resultView({ lines })));
    const result = screen.getByTestId('pictures-result');
    expect(screen.getByTestId('pictures-heading')).toHaveTextContent('2 missing');
    expect(result).toHaveTextContent('4 items read');
    expect(result).toHaveTextContent('Choose a wallet to compare with CoinCrew.');
    expect(result).not.toHaveTextContent('already in CoinCrew');
    expect(result).not.toHaveTextContent('look different');

    act(() => setLang('vi', false));
    expect(result).toHaveTextContent('Đã đọc 4 thông báo');
    expect(result).toHaveTextContent('Chọn ví để đối chiếu với CoinCrew.');
    expect(result).not.toHaveTextContent('đã có trong CoinCrew');
    expect(result).not.toHaveTextContent('chưa khớp');
  });

  it('when one account has a wallet and another does not, does not count the unassigned lines as "look different" or "All agree"', async () => {
    const lines = [
      matched('ok1'),
      matched('ok2'),
      checkedLine('card1', { kind: 'card', last4: '5678', walletId: null, state: 'unsure', match: record }),
    ];
    await renderResult(baseRoutes(resultView({ lines })));
    const result = screen.getByTestId('pictures-result');
    expect(screen.getByTestId('pictures-heading')).not.toHaveTextContent('All agree');
    expect(result).toHaveTextContent('3 items read, 2 already in CoinCrew');
    expect(result).toHaveTextContent('1 need a wallet');
    expect(result).not.toHaveTextContent('look different');
  });

  it('keeps lines that may have a record out of "Missing in CoinCrew"', async () => {
    const lines = [checkedLine('a'), checkedLine('b', { state: 'unsure', doubts: ['moment'], match: record })];
    await renderResult(baseRoutes(resultView({ lines })));
    const missing = screen.getByRole('heading', { name: 'Missing in CoinCrew' }).closest('section')!;
    const unclear = screen.getByRole('heading', { name: 'Not sure we read these right' }).closest('section')!;
    expect(within(missing).getAllByTestId(/^bank-line-/)).toHaveLength(1);
    expect(within(unclear).getByTestId('bank-line-b')).toBeVisible();
  });

  it('asks for the wallet of an account right where it says one is needed', async () => {
    const lines = [checkedLine('a', { walletId: null, state: 'unsure', match: record })];
    const api = await renderResult({ ...baseRoutes(resultView({ lines })), [`POST ${CHECK}/decide`]: resultView({ lines: [matched('a')] }) });
    await userEvent.click(screen.getByTestId('result-wallet-7890'));
    await userEvent.click(within(await screen.findByTestId('wallet-picker-list')).getByText('Vietcombank'));
    await waitFor(() => expect(calls(api, 'POST', `${CHECK}/decide`).map((c) => c.body)).toEqual([{ action: 'wallet', last4: '7890', walletId: 'w1' }]));
    expect(await screen.findByText('All agree')).toBeVisible();
    expect(screen.queryByTestId('result-wallet-7890')).toBeNull();
  });

  it('shows no minus while it is open whether money came in or went out', async () => {
    await renderResult(baseRoutes(resultView({ lines: [checkedLine('a', { state: 'unsure', doubts: ['direction'], direction: null })] })));
    expect(screen.getByTestId('bank-line-a')).toHaveTextContent('38.000');
    expect(screen.getByTestId('bank-line-a')).not.toHaveTextContent(/[-−–]\s?38\.000/);
  });

  it('a deleted check shows no zeros and nothing more to delete', async () => {
    await renderResult(baseRoutes(resultView({ lines: [], removed: true })));
    expect(screen.getByTestId('pictures-heading')).toHaveTextContent('The bank lines were removed.');
    expect(screen.getByTestId('pictures-result')).not.toHaveTextContent('0');
    expect(screen.queryByRole('button', { name: 'Delete this check' })).toBeNull();
  });
});
