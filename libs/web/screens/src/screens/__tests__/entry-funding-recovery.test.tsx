import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReservationsResponse } from '@cc/core-loans';
import type { WalletDetailView } from '@cc/core';
import { finishAmount } from '../../test/entry';
import { mockApi, renderAt } from '../../test/render';
import { EntryPage } from '../EntryPage';

const date = '2026-12-20';
const path = '/api/me/personal';
const wallet: WalletDetailView = {
  id: 'savings', name: 'Savings', currency: 'VND', kind: 'saving', balance: 10_000_000,
  isDefault: true, startAmount: 10_000_000, startDate: date, startCostVnd: null,
  vndValue: 10_000_000, icon: null, sortOrder: 0, archived: false, entryCount: 0,
};

function funding(lotId: string, balance = wallet.balance): ReservationsResponse {
  return {
    reservations: [{ id: 'house', name: 'House', userId: 'owner', revision: 0, archivedAt: null, createdAt: date, updatedAt: date }],
    lots: balance ? [{ id: lotId, amount: balance, kind: 'principal', originDate: date, location: { walletId: wallet.id, purposeId: 'house' } }] : [],
    wallets: [{ walletId: wallet.id, liquidMinor: balance, availableMinor: 0, reservedMinor: balance, lockedMinor: 0 }],
  };
}

function setup(getFunding: () => ReservationsResponse, create: () => Response) {
  return mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: date } },
    [`GET ${path}/wallets`]: { wallets: [wallet] },
    [`GET ${path}/reservations`]: () => Response.json(getFunding()),
    [`GET ${path}/loans`]: { loans: [] },
    [`POST ${path}/deposits`]: create,
  });
}

async function enterRenewal() {
  const user = userEvent.setup();
  const { unmount } = renderAt(<EntryPage />, { route: '/entries/new?wallet=savings&reservation=house', path: '/entries/new' });
  await finishAmount(user, '10000000');
  await user.type(screen.getByTestId('deposit-rate'), '4');
  await user.click(screen.getByTestId('deposit-term-3'));
  return { user, unmount };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 10));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('requires review of the refreshed funding after a renewal conflict', async () => {
  let attempts = 0;
  const { calls } = setup(
    () => funding(attempts ? 'replacement' : 'initial'),
    () => ++attempts === 1
      ? Response.json({ error: { code: 'CONFLICT', message: 'The selected funding changed' } }, { status: 409 })
      : Response.json({ deposit: { id: 'deposit' } }),
  );
  const { user } = await enterRenewal();
  await user.click(screen.getByTestId('entry-save-btn'));
  await user.click(await screen.findByRole('button', { name: 'Review updated funding' }));
  expect(attempts).toBe(1);
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(calls.filter(({ method }) => method === 'POST')).toMatchObject([
    { body: { fundingLots: [{ lotId: 'initial' }] } },
    { body: { fundingLots: [{ lotId: 'replacement' }] } },
  ]));
});

it('replays an automatic renewal receipt after the funded cash disappears', async () => {
  let attempts = 0;
  const { calls } = setup(
    () => funding('initial', attempts ? 0 : wallet.balance),
    () => ++attempts <= 2
      ? Response.json({ error: { code: 'INTERNAL', message: 'Outcome unknown' } }, { status: 500 })
      : Response.json({ deposit: { id: 'deposit' } }),
  );
  const { user, unmount } = await enterRenewal();
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(attempts).toBe(2), { timeout: 3000 });
  await waitFor(() => expect(screen.getByTestId('entry-save-btn')).toBeEnabled());
  // Remount the form with fresh reservations to simulate changes after the lost response.
  unmount();
  const { user: reopened } = await enterRenewal();
  expect(screen.getByTestId('entry-save-btn')).toBeEnabled();
  await reopened.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(attempts).toBe(3));
  const submissions = calls.filter(({ method }) => method === 'POST');
  expect(submissions[2]?.body).toEqual(submissions[0]?.body);
});

it('requires a new confirmation for a transfer whose confirmed release became stale', async () => {
  const user = userEvent.setup();
  let attempts = 0;
  const { calls } = mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: date } },
    [`GET ${path}/wallets`]: { wallets: [wallet, { ...wallet, id: 'checking', kind: 'everyday', name: 'Checking', isDefault: false }] },
    [`GET ${path}/reservations`]: () => Response.json(attempts ? {
      ...funding('initial', 0), wallets: [{ walletId: wallet.id, liquidMinor: wallet.balance, availableMinor: wallet.balance, reservedMinor: 0, lockedMinor: 0 }],
    } : funding('initial')),
    [`POST ${path}/transactions`]: () => ++attempts === 1
      ? Response.json({ error: { code: 'CONFLICT', message: 'Selected reservation lots are no longer available' } }, { status: 409 })
      : Response.json({ entries: [] }),
  });
  renderAt(<EntryPage />, { route: '/entries/new?type=transfer&wallet=savings', path: '/entries/new' });
  await finishAmount(user, '10000000');
  await user.click(screen.getByTestId('entry-save-btn'));
  const confirm = async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Transfer funding' });
    await user.click(within(dialog).getByRole('button', { name: 'Confirm transfer' }));
  };
  await confirm();
  await waitFor(() => expect(attempts).toBe(1));
  await waitFor(() => expect(screen.getByTestId('entry-save-btn')).toBeEnabled());
  await user.click(screen.getByTestId('entry-save-btn'));
  await confirm();
  await waitFor(() => expect(calls.filter(({ method }) => method === 'POST')).toMatchObject([
    { body: { reservationTransfers: [{ reservationId: 'house', amount: 10_000_000 }] } },
    { body: { reservationTransfers: [] } },
  ]));
});
