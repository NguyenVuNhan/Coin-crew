import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { change, history, housePath, loan, loanApi, loansPath, readiness, renderLoanForm } from './loanRegressionFixtures';

afterEach(() => vi.unstubAllGlobals());

it('creates a loan from its terms and a savings target without creating or linking a wallet', async () => {
  const api = loanApi({ [`POST ${loansPath}/manual`]: { loan }, 'GET /api/me/personal/wallets': { wallets: [] } });
  renderLoanForm('/loans/new');
  const save = await screen.findByRole('button', { name: 'Create loan' });
  expect(save).toBeDisabled();
  change('Loan name', 'House loan');
  change('Start date', '2026-01-01');
  change('Opening principal', '580000000');
  change('Monthly savings target', '40000000');
  expect(save).toBeEnabled();
  change('Bank scheduled end date', '2046-01-01');
  expect(save).toBeDisabled();
  change('Rate (%/year)', '6,5');
  const nextInterestDate = `${new Date().getUTCFullYear() + 1}-01-25`;
  change('Next interest due date', nextInterestDate);
  change('Minimum principal / year', '20000000');
  fireEvent.click(save);
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/loans/house'));
  expect(api.calls.filter(({ method }) => method === 'POST')).toEqual([{
    method: 'POST', path: `${loansPath}/manual`, body: {
      requestId: expect.any(String), name: 'House loan', openingDate: '2026-01-01',
      openingPrincipal: 580_000_000, monthlyTarget: 40_000_000, scheduledEndDate: '2046-01-01', rows: [],
      terms: {
        rateMicro: 65_000, minPrincipalPerYear: 20_000_000,
        interest: { kind: 'monthly', day: 25, every: 1, anchorDate: nextInterestDate },
      },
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
  expect(screen.getByLabelText('Monthly savings target')).toHaveValue('40.000.000');
  expect(screen.getByLabelText('Start date')).toHaveValue('2026-01-01');
  expect(screen.getByText('01/01/2026')).toHaveAttribute('dateTime', '2026-01-01');
  change('Monthly savings target', '0');
  fireEvent.click(screen.getByRole('checkbox', { name: 'I have reviewed the migrated loan figures' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.calls.find(({ method }) => method === 'PATCH')?.body).toEqual({
    requestId: expect.any(String), name: 'House loan', monthlyTarget: 0, scheduledEndDate: '2045-04-30',
    revision: 7, confirmReview: true,
  }));
});
