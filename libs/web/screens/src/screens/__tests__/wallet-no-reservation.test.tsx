import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { formatVnd, type WalletDetailView } from '@cc/core';
import { addDaysToDate, todayLocal } from '@cc/web-util/localDate';
import { mockApi, renderAt } from '../../test/render';
import { WalletScreen } from '../WalletScreen';

const today = todayLocal();
const wallet: WalletDetailView = {
  id: 'saving', name: 'Saving', kind: 'saving', currency: 'VND', balance: 100,
  isDefault: true, startAmount: 0, startDate: today, startCostVnd: null,
  vndValue: 100, icon: null, sortOrder: 0, archived: false, entryCount: 0,
};
const purpose = { id: 'old', name: 'Legacy purpose' };
const deposit = {
  id: 'active', walletId: wallet.id, amount: 200, rateBps: 400, startDate: today,
  endDate: addDaysToDate(today, 90), note: null, status: 'active', interest: 2,
  returnAmount: 202, reservationId: purpose.id,
};

function openWallet(kind: 'saving' | 'everyday' = 'saving') {
  const { calls } = mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: today }, personalArea: true },
    'GET /api/me/personal/wallets': { wallets: [{ ...wallet, kind }] },
    'GET /api/me/personal/categories': { categories: [], recentIds: [] },
    'GET /api/me/personal/deposits': { deposits: [deposit] },
    'GET /api/me/personal/loans': { loans: [] },
    // Even a stale response must not label the deposit or reduce the edit limit.
    'GET /api/me/personal/reservations': {
      reservations: [purpose], lots: [],
      wallets: [{ walletId: wallet.id, liquidMinor: wallet.balance, availableMinor: 0,
        reservedMinor: wallet.balance, lockedMinor: deposit.amount }],
    },
  });
  renderAt(<WalletScreen />, { route: '/wallets/saving', path: '/wallets/:id' });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('a VND saving wallet with a deposit shows the locked line and no reserve button', async () => {
  openWallet();
  await screen.findByTestId('deposit-row-active');
  expect(screen.getByTestId('wallet-locked-line')).toHaveTextContent(formatVnd(deposit.amount));
  expect(screen.queryByRole('button', { name: 'Reserve cash' })).toBeNull();
});

it('an everyday wallet shows neither', async () => {
  const calls = openWallet('everyday');
  await screen.findByTestId('wallet-see-all');
  expect(screen.queryByTestId('wallet-locked-line')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reserve cash' })).toBeNull();
  expect(calls.some(({ path }) => path.endsWith('/reservations'))).toBe(false);
});

it('the deposit sheet has no purpose row or assign button', async () => {
  const user = userEvent.setup();
  openWallet();
  await user.click(await screen.findByTestId('deposit-row-active'));
  expect(await screen.findByTestId('deposit-sheet')).not.toHaveTextContent('Reserve for');
  expect(screen.queryByRole('button', { name: 'Change deposit reservation' })).toBeNull();
});

it('the deposit list has no purpose pill', async () => {
  openWallet();
  expect(await screen.findByTestId('deposit-row-active')).not.toHaveTextContent(purpose.name);
});

it('editing a deposit limits the amount by the wallet balance', async () => {
  const user = userEvent.setup();
  openWallet();
  await user.click(await screen.findByTestId('deposit-row-active'));
  await user.click(await screen.findByTestId('deposit-edit'));
  const input = screen.getByTestId('deposit-edit-amount-input');
  const limit = deposit.amount + wallet.balance;
  fireEvent.change(input, { target: { value: String(limit) } });
  expect(screen.getByTestId('deposit-edit-save')).toBeEnabled();
  fireEvent.change(input, { target: { value: String(limit + 1) } });
  expect(screen.getByTestId('deposit-edit-save')).toBeDisabled();
});
