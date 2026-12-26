import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { cash, change, draw, history, housePath, loanApi, openDraw, readiness, renderLoan, section } from './loanRegressionFixtures';

afterEach(() => vi.unstubAllGlobals());

it('records one revisioned draw with the wallet credit, refreshes its history, and reverses it only after confirmation', async () => {
  let current = history;
  const api = loanApi({
    [`GET ${housePath}/history`]: () => Response.json(current),
    [`GET ${housePath}/readiness`]: () => Response.json({ ...readiness, outstandingPrincipal: current.principal }),
    [`POST ${housePath}/disbursements`]: () => {
      current = { ...history, draws: [draw], principal: 780_000_000, revision: 8 };
      return Response.json({ history: current, disbursement: draw, entry: { id: draw.transactionId, excludeFromReports: true } });
    },
    [`DELETE ${housePath}/disbursements/${draw.id}`]: () => {
      current = { ...history, revision: 9 };
      return Response.json({ ok: true, history: current });
    },
  });
  renderLoan();
  const dialog = await openDraw();
  const save = dialog.getByRole('button', { name: 'Record disbursement' });
  change('Draw amount', String(draw.amount));
  expect(save).toBeDisabled();
  await userEvent.click(screen.getByLabelText('Receiving wallet'));
  await userEvent.click(await screen.findByRole('option', { name: cash.name }));
  change('Date', draw.date);
  change('Note', '  Additional tranche  ');
  fireEvent.click(save);

  const entry = await screen.findByRole('link', { name: 'View linked transaction' });
  expect(entry).toHaveAttribute('href', '/entries/draw-income');
  expect(screen.getByText('Outstanding principal').closest('section')).toHaveTextContent('780.000.000');
  expect(section('Monthly savings target').getByRole('progressbar')).toHaveAttribute('value', '30000000');
  expect(api.calls.filter(({ method }) => method === 'POST')).toEqual([{
    method: 'POST', path: `${housePath}/disbursements`,
    body: { amount: draw.amount, walletId: cash.id, date: draw.date, note: 'Additional tranche', revision: 7, requestId: expect.any(String) },
  }]);

  fireEvent.click(section('Loan history').getByRole('button', { name: /Reverse/ }));
  const confirm = await screen.findByRole('dialog', { name: 'Confirm reversal' });
  expect(within(confirm).getByText('19/12/2026')).toBeVisible();
  expect(api.calls.some(({ method }) => method === 'DELETE')).toBe(false);
  fireEvent.click(within(confirm).getByRole('button', { name: 'Reverse' }));
  await waitFor(() => expect(entry).not.toBeInTheDocument());
  expect(screen.getByText('Outstanding principal').closest('section')).toHaveTextContent('580.000.000');
  expect(api.calls.filter(({ method }) => method === 'DELETE')).toEqual([{
    method: 'DELETE', path: `${housePath}/disbursements/${draw.id}`, body: { revision: 8, requestId: expect.any(String) },
  }]);
});
