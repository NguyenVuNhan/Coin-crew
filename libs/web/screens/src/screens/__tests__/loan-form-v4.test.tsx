import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { change, history, housePath, loan, loanApi, loansPath, readiness, renderLoanForm } from './loanRegressionFixtures';

afterEach(() => vi.unstubAllGlobals());

it('creates a loan with monthly and annual bank amounts and a savings target without creating or linking a wallet', async () => {
  const api = loanApi({ [`POST ${loansPath}/manual`]: { loan, reservationId: 'house-reserves' }, 'GET /api/me/personal/wallets': { wallets: [] } });
  renderLoanForm('/loans/new');
  const save = await screen.findByRole('button', { name: 'Create loan' });
  expect(save).toBeDisabled();
  change('Loan name', 'House loan');
  change('Opening date', '2026-01-01');
  change('Opening principal', '580000000');
  change('Monthly savings target', '40000000');
  change('Bank scheduled end date', '2025-12-31');
  expect(save).toBeDisabled();
  change('Bank scheduled end date', '2045-04-30');
  change('First due date', '2028-01-31');
  change('Interest', '3000000');
  change('Number of months', '2');
  fireEvent.click(screen.getByRole('button', { name: 'Preview dues' }));
  expect(within(screen.getByRole('list', { name: 'Due preview' })).getByText('29/02/2028')).toBeVisible();
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Apply preview' }));
  change('Due type', 'annual');
  change('Number of years', '1');
  change('Principal', '110000000');
  fireEvent.change(screen.getAllByLabelText('Interest', { exact: true })[0]!, { target: { value: '10000000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview dues' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply preview' }));
  fireEvent.click(save);
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/loans/house'));
  expect(api.calls.filter(({ method }) => method === 'POST')).toEqual([{
    method: 'POST', path: `${loansPath}/manual`, body: {
      requestId: expect.any(String), name: 'House loan', openingDate: '2026-01-01',
      openingPrincipal: 580_000_000, monthlyTarget: 40_000_000, scheduledEndDate: '2045-04-30',
      rows: expect.arrayContaining([
        { type: 'annual', date: '2028-01-31', principal: 110_000_000, interest: 10_000_000 },
        { type: 'monthly', date: '2028-01-31', principal: 0, interest: 3_000_000 },
        { type: 'monthly', date: '2028-02-29', principal: 0, interest: 3_000_000 },
      ]),
    },
  }]);
});

it('hydrates manual metadata and updates it without resubmitting the migrated balance or bank schedule', async () => {
  const api = loanApi({
    [`GET ${housePath}/readiness`]: { ...readiness, needsReview: true },
    [`GET ${housePath}/history`]: { ...history, anchors: [{ ...history.anchors[0], kind: 'cutover' }] },
    [`PATCH ${housePath}/manual`]: { loanId: loan.id, revision: 8 },
  });
  renderLoanForm('/loans/house/edit', '/loans/:id/edit');
  expect(await screen.findByLabelText('Loan name')).toHaveValue('House loan');
  expect(screen.getByLabelText('Monthly savings target')).toHaveValue('40000000');
  expect(screen.getByLabelText('Bank scheduled end date')).toHaveValue('2045-04-30');
  expect(screen.getByText('01/01/2026')).toHaveAttribute('dateTime', '2026-01-01');
  change('Monthly savings target', '0');
  fireEvent.click(screen.getByRole('checkbox', { name: 'I have reviewed the migrated loan figures' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.calls.find(({ method }) => method === 'PATCH')?.body).toEqual({
    requestId: expect.any(String), name: 'House loan', monthlyTarget: 0, scheduledEndDate: '2045-04-30',
    revision: 7, confirmReview: true,
  }));
});
