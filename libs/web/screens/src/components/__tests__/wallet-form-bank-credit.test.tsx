import { describe, it, expect, afterEach, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WalletDetailView } from '@cc/core';
import { mockApi, renderAt } from '../../test/render';
import { WalletForm } from '../WalletForm';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WalletForm bank link and credit limit', () => {
  it('create wallet with VCB icon posts linkedBankCode VCB and hides bank-link text', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'POST /api/me/personal/wallets/add': () =>
        Response.json({ wallet: { id: 'w-vcb' } }, { status: 201 }),
    });

    renderAt(<WalletForm open onClose={() => {}} />);

    expect(screen.queryByText(/Bank for imports|Ngân hàng khi nhập giao dịch/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('wallet-form-bank-link')).not.toBeInTheDocument();

    await user.type(screen.getByTestId('wallet-form-name'), 'VCB');
    await user.click(screen.getByTestId('wallet-form-icon-trigger'));
    await user.click(await screen.findByTestId('wallet-icon-tab-bank'));
    await user.click(await screen.findByTestId('wallet-icon-option-bank:vcb'));

    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => {
      const post = calls.find(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/wallets/add',
      );
      expect(post).toBeDefined();
      expect(post?.body).toMatchObject({
        name: 'VCB',
        icon: 'bank:vcb',
        linkedBankCode: 'VCB',
      });
    });
  });

  it('edit wallet shows wallet-form-bank-link and allows changing or clearing linkedBankCode', async () => {
    const user = userEvent.setup();
    const wallet: WalletDetailView = {
      id: 'w-edit',
      name: 'Main Card',
      currency: 'VND',
      balance: 500_000,
      isDefault: false,
      kind: 'everyday',
      startAmount: 500_000,
      startDate: '2026-11-01',
      startCostVnd: null,
      vndValue: 500_000,
      icon: 'bg-avatar-2',
      sortOrder: 0,
      archived: false,
      entryCount: 0,
      linkedBankCode: 'VCB',
    };

    const { calls } = mockApi({
      'PATCH /api/me/personal/wallets/w-edit': () =>
        Response.json({ wallet: { ...wallet, linkedBankCode: null } }),
    });

    renderAt(<WalletForm open onClose={() => {}} wallet={wallet} />);

    const bankLinkBtn = screen.getByTestId('wallet-form-bank-link');
    expect(bankLinkBtn).toBeInTheDocument();

    await user.click(screen.getByTestId('wallet-form-bank-clear'));
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => {
      const patch = calls.find(
        (c) => c.method === 'PATCH' && c.path === '/api/me/personal/wallets/w-edit',
      );
      expect(patch).toBeDefined();
      expect(patch?.body).toMatchObject({
        linkedBankCode: null,
      });
    });
  });

  it('saves credit limit via PUT /api/me/personal/wallets/:id/credit', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi({
      'POST /api/me/personal/wallets/add': () =>
        Response.json({ wallet: { id: 'w-credit' } }, { status: 201 }),
      'PUT /api/me/personal/wallets/w-credit/credit': () =>
        Response.json({ creditLimit: 20_000_000 }),
    });

    renderAt(<WalletForm open onClose={() => {}} />);

    await user.type(screen.getByTestId('wallet-form-name'), 'Credit Card');
    expect(screen.queryByTestId('wallet-form-credit-limit')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /add credit limit/i }));
    await user.type(screen.getByTestId('wallet-form-credit-limit'), '20000000');
    await user.click(screen.getByTestId('wallet-form-submit'));

    await waitFor(() => {
      const put = calls.find(
        (c) =>
          c.method === 'PUT' && c.path === '/api/me/personal/wallets/w-credit/credit',
      );
      expect(put).toBeDefined();
      expect(put?.body).toEqual({ creditLimit: 20_000_000 });
    });
  });
});
