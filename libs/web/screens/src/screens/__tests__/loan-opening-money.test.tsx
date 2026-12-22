import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { cash, change, loan, loanApi, loansPath, renderLoanForm } from './loanRegressionFixtures';

afterEach(() => vi.unstubAllGlobals());

it('prefills a new loan from the transfer route and sends the selected VND wallet on create', async () => {
  const api = loanApi({
    [`POST ${loansPath}/manual`]: { loan, reservationId: 'house-reserves' },
    'GET /api/me/personal/wallets': {
      wallets: [cash, { ...cash, id: 'usd', currency: 'USD', name: 'US dollars' },
        { ...cash, id: 'archived', archived: true, name: 'Archived VND' }],
    },
  });
  renderLoanForm('/loans/new?disburse=1&amount=580000000&date=2026-01-02&wallet=cash');

  expect(await screen.findByLabelText('Opening principal')).toHaveValue('580.000.000');
  expect(screen.getByLabelText('Start date')).toHaveValue('2026-01-02');
  await screen.findByRole('option', { name: cash.name });
  expect(screen.getByLabelText('Money received into')).toHaveValue(cash.id);
  expect(screen.queryByRole('option', { name: 'US dollars' })).not.toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'Archived VND' })).not.toBeInTheDocument();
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
  const api = loanApi({ [`POST ${loansPath}/manual`]: { loan } });
  renderLoanForm('/loans/new');

  await screen.findByRole('option', { name: cash.name });
  expect(screen.getByLabelText('Money received into')).toHaveValue('');
  change('Money received into', cash.id);
  change('Loan name', 'House loan');
  change('Opening principal', '6000000');
  change('Monthly savings target', '0');
  fireEvent.click(screen.getByRole('button', { name: 'Create loan' }));

  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/loans/house'));
  expect(api.calls.find(({ method }) => method === 'POST')?.body).toMatchObject({
    openingPrincipal: 6_000_000, openingWalletId: cash.id,
  });
});
