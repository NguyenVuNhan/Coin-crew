import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { change, loan, loanApi, loansPath, renderLoanForm } from './loanRegressionFixtures';

afterEach(() => vi.unstubAllGlobals());

it.each(['/loans/new', '/loans/new?walletId=cash&amount=20000000&date=2026-12-19'])(
  'records the opening balance without booking a wallet transaction from %s',
  async (route) => {
    const api = loanApi({ [`POST ${loansPath}/manual`]: { loan, reservationId: 'house-reserves' } });
    renderLoanForm(route);
    expect(await screen.findByLabelText('Opening principal')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Create loan' })).toBeDisabled();
    change('Loan name', 'House loan');
    change('Opening date', '2026-01-01');
    change('Opening principal', '580000000');
    change('Monthly savings target', '40000000');
    fireEvent.click(screen.getByRole('button', { name: 'Create loan' }));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/loans/house'));
    expect(api.calls.filter(({ method }) => method === 'POST')).toEqual([{
      method: 'POST', path: `${loansPath}/manual`, body: {
        requestId: expect.any(String), name: 'House loan', openingDate: '2026-01-01',
        openingPrincipal: 580_000_000, monthlyTarget: 40_000_000, scheduledEndDate: null, rows: [],
      },
    }]);
  },
);

it('preserves the opening-balance draft after a failed create and retries with the same request ID', async () => {
  let attempts = 0;
  const api = loanApi({ [`POST ${loansPath}/manual`]: () => ++attempts <= 2
    ? Response.json({ error: { code: 'UNAVAILABLE', message: 'Unavailable' } }, { status: 503 })
    : Response.json({ loan, reservationId: 'house-reserves' }, { status: 201 }),
  });
  renderLoanForm('/loans/new');
  await screen.findByLabelText('Loan name');
  change('Loan name', 'House loan');
  change('Opening principal', '580000000');
  change('Monthly savings target', '40000000');
  const save = screen.getByRole('button', { name: 'Create loan' });
  fireEvent.click(save);
  expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toBeInTheDocument();
  expect(screen.getByTestId('location')).toHaveTextContent('/loans/new');
  expect(screen.getByLabelText('Opening principal')).toHaveValue('580000000');
  fireEvent.click(save);
  await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/loans/house'));
  const posts = api.calls.filter(({ method }) => method === 'POST');
  expect(posts).toHaveLength(3);
  expect(posts[0]?.body).toEqual(posts[1]?.body);
  expect(posts[0]?.body).toEqual(posts[2]?.body);
});
