import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EntryView, TermDepositView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { SpendingBook } from '../SpendingBook';
import { TransactionsScreen } from '../TransactionsScreen';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-20T05:00:00Z') });
  localStorage.clear();
  act(() => setLang('vi'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wallet = {
  id: 'w', name: 'Saving', currency: 'VND', balance: 30_000_000, isDefault: true, kind: 'saving', startAmount: 0,
  startDate: '2026-01-01', startCostVnd: null, vndValue: 30_000_000, icon: 'piggy-bank', sortOrder: 0,
  archived: false, entryCount: 2, excludeFromReports: false,
};
const principal: EntryView = {
  id: 'pr', walletId: 'w', type: 'income', amount: 20_000_000, currency: 'VND', categoryId: null, transferId: null,
  counterpartWalletId: null, date: '2026-12-09', time: null, note: null, tags: [], excludeFromReports: true,
  source: 'manual', beforeStart: false, createdAt: '2026-12-09T00:00:00.000Z', deposit: { part: 'principal', id: 'd' },
};
const saving: TermDepositView = {
  id: 'd', walletId: 'w', amount: 20_000_000, rateBps: 560, startDate: '2026-06-09', endDate: '2026-12-09',
  status: 'matured', interest: 600_000, returnAmount: 20_600_000, closedAt: null, depositTxId: 'open',
  principalTxId: 'pr', interestTxId: 'int', note: null, updatedAt: '2026-12-09T00:00:00.000Z',
};

it.each([
  ['the transaction list', <TransactionsScreen key="list" />],
  ['the overview', <SpendingBook key="book" />],
])('edits the refreshed saving after a conflict opened from %s', async (_name, ui) => {
  const user = userEvent.setup();
  const bodies: Record<string, unknown>[] = [];
  let current = saving;
  mockApi({
    'GET /api/me': {
      user: { id: 'u', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
      signIn: { zalo: true }, mergeRequests: { incoming: [], outgoing: [] }, personalArea: true,
    },
    'GET /api/me/personal/wallets': { wallets: [wallet] },
    'GET /api/me/personal/categories': { categories: [] },
    'GET /api/me/personal/transactions': { rows: [{ kind: 'entry', entry: principal }], totals: { income: 0, expense: 0 } },
    'GET /api/me/personal/transactions/int': () => Response.json({
      entry: { ...principal, id: 'int', amount: current.interest, excludeFromReports: false, deposit: { part: 'interest', id: 'd' } },
    }),
    'GET /api/me/personal/deposits': () => Response.json({ deposits: [current] }),
    'PATCH /api/me/personal/deposits/d': (init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      current = { ...saving, interest: 700_000, returnAmount: 20_700_000, updatedAt: '2026-12-10T00:00:00.000Z' };
      return Response.json({ error: { code: 'CONFLICT', message: 'Changed' } }, { status: 409 });
    },
  });
  renderAt(ui, { route: '/transactions' });
  act(() => setLang('vi'));
  await user.click(await screen.findByText(/Tiết kiệm về ví/, {}, { timeout: 4000 }));
  await user.click((await screen.findByTestId('tx-detail-deposit')).querySelector('button, a')!);
  const save = async () => {
    await user.click(await screen.findByTestId('deposit-edit'));
    fireEvent.change(screen.getByTestId('deposit-rate'), { target: { value: '6' } });
    await user.click(screen.getByTestId('deposit-edit-save'));
  };
  await save();
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toMatchObject({ expectedInterest: 600_000 });
  await waitFor(() => expect(screen.getByTestId('deposit-edit-save')).toBeEnabled());
  await user.click(screen.getByTestId('deposit-edit-save').previousElementSibling!);
  await save();
  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(bodies[1]).toMatchObject({ expectedInterest: 700_000, expectedUpdatedAt: '2026-12-10T00:00:00.000Z' });
}, 20_000);
