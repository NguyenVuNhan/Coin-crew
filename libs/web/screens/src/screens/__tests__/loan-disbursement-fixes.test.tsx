import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { cash, change, draw, history, housePath, loanApi, openDraw, renderLoan, section } from './loanRegressionFixtures';

afterEach(() => vi.unstubAllGlobals());

it('opens the draw under More with keyboard access and returns focus after dismissal', async () => {
  const user = userEvent.setup();
  loanApi();
  renderLoan();
  const more = await screen.findByRole('button', { name: 'More' });
  expect(section('Loan history').queryByRole('button', { name: 'Additional disbursement' })).toBeNull();
  more.focus();
  await user.keyboard('{Enter}');
  const drawAction = screen.getByRole('button', { name: 'Additional disbursement' });
  drawAction.focus();
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('dialog', { name: 'Additional disbursement' })).toBeVisible();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(more).toHaveFocus());
});

it('previews 200tr as 200 million in the chosen wallet and sends no transaction request from the browser', async () => {
  const api = loanApi({ [`POST ${housePath}/disbursements`]: { history } });
  renderLoan();
  const dialog = await openDraw();
  await userEvent.click(screen.getByLabelText('Receiving wallet'));
  await userEvent.click(await screen.findByRole('option', { name: cash.name }));
  change('Draw amount', '200tr');
  expect(dialog.getByText(/Principal left: 580\.000\.000.*780\.000\.000.*House savings.*200\.000\.000/)).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Record disbursement' }));
  await waitFor(() => expect(api.calls.filter(({ method }) => method === 'POST')).toEqual([
    { method: 'POST', path: `${housePath}/disbursements`, body: expect.objectContaining({ amount: 200_000_000, walletId: cash.id, revision: 7 }) },
  ]));
});

it('names the draw amount and date in its reversal control and links to the receiving transaction', async () => {
  loanApi({ [`GET ${housePath}/history`]: { ...history, draws: [draw] } });
  renderLoan();
  expect(await screen.findByRole('link', { name: 'View linked transaction' })).toHaveAttribute('href', '/entries/draw-income');
  expect(section('Loan history').getByRole('button', { name: /200\.000\.000.*19\/12\/2026/ })).toBeVisible();
});

it('requires an explicit baseline figure before changing principal on the opening date', async () => {
  const api = loanApi({ [`POST ${housePath}/disbursements`]: { history } });
  renderLoan();
  const dialog = await openDraw();
  change('Date', '2026-01-01');
  await userEvent.click(screen.getByLabelText('Receiving wallet'));
  await userEvent.click(await screen.findByRole('option', { name: cash.name }));
  change('Draw amount', '200000000');
  const save = dialog.getByRole('button', { name: 'Record disbursement' });
  expect(save).toBeDisabled();
  change('Confirm outstanding principal on 01/01/2026', '780000000');
  fireEvent.click(save);
  await waitFor(() => expect(api.calls.find(({ method }) => method === 'POST')?.body)
    .toMatchObject({ amount: 200_000_000, date: '2026-01-01', baselinePrincipal: 780_000_000, revision: 7 }));
});
