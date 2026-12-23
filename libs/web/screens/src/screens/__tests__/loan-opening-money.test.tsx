import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { cash, change, loan, loanApi, loansPath, renderLoanForm } from './loanRegressionFixtures';

afterEach(() => vi.unstubAllGlobals());

const wallet = { ...cash, balance: 0 };

it('prefills a new loan from the transfer route and sends the selected VND wallet on create', async () => {
  const api = loanApi({
    [`POST ${loansPath}/manual`]: { loan, reservationId: 'house-reserves' },
    'GET /api/me/personal/wallets': {
      wallets: [wallet, { ...wallet, id: 'usd', currency: 'USD', name: 'US dollars' },
        { ...wallet, id: 'archived', archived: true, name: 'Archived VND' }],
    },
  });
  renderLoanForm('/loans/new?disburse=1&amount=580000000&date=2026-01-02&wallet=cash');

  expect(await screen.findByLabelText('Opening principal')).toHaveValue('580.000.000');
  expect(screen.getByLabelText('Start date')).toHaveValue('2026-01-02');
  const row = screen.getByTestId('loan-opening-wallet-row');
  await waitFor(() => expect(row).toHaveTextContent(wallet.name));
  fireEvent.click(row);
  const picker = within(await screen.findByRole('dialog'));
  const option = picker.getByTestId('wallet-option-cash');
  expect(option).toHaveAttribute('aria-current', 'true');
  expect(picker.queryByTestId('wallet-option-usd')).not.toBeInTheDocument();
  expect(picker.queryByTestId('wallet-option-archived')).not.toBeInTheDocument();
  expect(picker.queryByTestId('wallet-option-none')).not.toBeInTheDocument();
  fireEvent.click(option);
  change('Loan name', 'House loan');
  change('Monthly savings target', '0');
  fireEvent.click(screen.getByRole('button', { name: 'Create loan' }));

  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/loans/house'));
  expect(api.calls.filter(({ method }) => method === 'POST')).toEqual([{
    method: 'POST', path: `${loansPath}/manual`, body: {
      requestId: expect.any(String), name: 'House loan', openingDate: '2026-01-02',
      openingPrincipal: 580_000_000, monthlyTarget: 0, scheduledEndDate: null, openingWalletId: cash.id, rows: [],
    },
  }]);
});

it('lets a plain new loan be saved with an optional opening wallet', async () => {
  const api = loanApi({
    [`POST ${loansPath}/manual`]: { loan },
    'GET /api/me/personal/wallets': { wallets: [wallet] },
  });
  renderLoanForm('/loans/new');

  const row = await screen.findByTestId('loan-opening-wallet-row');
  await waitFor(() => expect(row).toBeEnabled());
  expect(row).toHaveTextContent('No wallet');
  fireEvent.click(row);
  const picker = within(await screen.findByRole('dialog'));
  expect(picker.getByTestId('wallet-option-none')).toHaveAttribute('aria-current', 'true');
  fireEvent.click(picker.getByTestId('wallet-option-cash'));
  expect(row).toHaveTextContent(wallet.name);
  change('Loan name', 'House loan');
  change('Opening principal', '6000000');
  change('Monthly savings target', '0');
  fireEvent.click(screen.getByRole('button', { name: 'Create loan' }));

  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/loans/house'));
  expect(api.calls.find(({ method }) => method === 'POST')?.body).toMatchObject({
    openingPrincipal: 6_000_000, openingWalletId: cash.id,
  });
});
