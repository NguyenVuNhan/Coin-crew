import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { LoanObligationView, LoanOverview } from '@cc/core';
import { useMe } from '@cc/web-data-access/hooks';
import { LoanFormScreen } from '../LoanFormScreen';
import { LoanScreen } from '../LoanScreen';
import { mockApi, renderAt } from '../../test/render';

const path = '/api/me/personal/loans';
const detail = `${path}/house`;
const owner = { user: { id: 'owner', consentAt: '2026-01-01T00:00:00.000Z' } };
const due: LoanObligationView = { id: 'june', type: 'annual', date: '2030-06-20', principal: 50_000, interest: 10_000, paidPrincipal: 0, paidInterest: 0 };
const overview: LoanOverview = {
  outstandingPrincipal: 60_000, scheduledEndDate: null, monthlyTarget: 10_000,
  freshContributions: 4_000, totalReserved: 20_000, earnedInterest: 0, reservationId: 'purpose',
  holdingsByWallet: [], obligations: [due], needsReview: false, futurePrincipalExceedsOutstanding: false,
  monthlyRemaining: 6_000, annualGaps: [{ id: 'june', date: due.date, outstanding: 60_000, covered: 20_000, shortfall: 40_000, cashNeededNow: 0 }],
  latestMaturity: due.date, maxMonths: 6, maxDays: null, scheduleIncomplete: true,
  readyOn: null, reason: 'unfunded-annual-bill', projectionGap: { id: 'june', date: due.date, shortfall: 40_000 }, payoffShortfall: null,
};
const history = { principal: 60_000, revision: 7, needsReview: false, anchors: [], draws: [], payments: [] };

function detailApi(routes: Record<string, unknown> = {}, ready = overview, archivedAt: string | null = null) {
  return mockApi({
    'GET /api/me': owner,
    [`GET ${detail}`]: { loan: { id: 'house', name: 'House loan', archivedAt, startDate: '2025-01-01', state: { principalLeft: ready.outstandingPrincipal } } },
    [`GET ${detail}/readiness`]: ready,
    [`GET ${detail}/history`]: history,
    ...routes,
  });
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
}

afterEach(() => vi.unstubAllGlobals());

it('previews twelve monthly dues and one annual due without requiring a fund wallet', async () => {
  const api = mockApi({ 'GET /api/me': owner, [`POST ${path}/manual`]: { loan: { id: 'house' } } });
  function SignedInForm() {
    return useMe().data?.user ? <LoanFormScreen /> : null;
  }
  renderAt(<SignedInForm />, { route: '/loans/new' });
  await screen.findByLabelText('Loan name');
  change('Loan name', 'House loan');
  change('Opening date', '2026-01-01');
  change('Opening principal', '60000');
  change('Monthly savings target', '10000');
  change('First due date', '2026-01-31');
  change('Interest', '1000');
  change('Occurrences', '12');
  fireEvent.click(screen.getByRole('button', { name: 'Preview dues' }));
  const preview = screen.getByRole('list', { name: 'Due preview' });
  expect(within(preview).getAllByRole('listitem')).toHaveLength(12);
  expect(within(preview).getByText('28/02/2026')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Apply preview' }));
  change('Due type', 'annual');
  change('Principal', '50000');
  change('Occurrences', '1');
  fireEvent.click(screen.getByRole('button', { name: 'Preview dues' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply preview' }));
  expect(screen.queryByText(/fund wallet/i)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Create loan' }));
  await waitFor(() => expect(api.calls.find((call) => call.path === `${path}/manual`)?.body).toMatchObject({
    openingPrincipal: 60_000, monthlyTarget: 10_000,
    rows: expect.arrayContaining([
      { type: 'monthly', date: '2026-01-31', principal: 0, interest: 1000 },
      { type: 'annual', date: '2026-01-31', principal: 50_000, interest: 1000 },
    ]),
  }));
  expect(api.calls.find((call) => call.path === `${path}/manual`)?.body).toHaveProperty('rows.length', 13);
});

it('links a dated due and confirms a principal correction against the loan revision', async () => {
  const api = detailApi({ [`POST ${detail}/figures`]: { history: { ...history, principal: 58_000 } } });
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  expect(await screen.findByRole('link', { name: 'Record principal' })).toHaveAttribute('href', '/entries/new?loanId=house&dueId=june&part=principal');
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: 'Balance correction' }));
  change('Bank principal outstanding', '58000');
  fireEvent.click(screen.getByLabelText('Confirm the bank balance for this date'));
  fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
  await waitFor(() => expect(api.calls.find((call) => call.method === 'POST' && call.path === `${detail}/figures`)?.body).toMatchObject({
    revision: 7, principalLeft: 58_000,
  }));
});

it('requires a surplus decision and confirmation before settling', async () => {
  const ready = { ...overview, outstandingPrincipal: 0, obligations: [] };
  const api = detailApi({ [`POST ${detail}/settle`]: { loanId: 'house', revision: 8 } }, ready);
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  fireEvent.click(await screen.findByRole('button', { name: 'Settle loan' }));
  const confirm = screen.getByRole('button', { name: 'Confirm settlement' });
  expect(confirm).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Keep as a standalone reservation'));
  fireEvent.click(screen.getByLabelText('I confirm this loan is settled'));
  fireEvent.click(confirm);
  await waitFor(() => expect(api.calls.find((call) => call.path === `${detail}/settle`)?.body).toMatchObject({
    revision: 7, confirmSettlement: true, cancelFutureDues: false, surplus: 'keep',
  }));
});

it('retains the date and paid amount of a partially paid scheduled due', async () => {
  const paidDue = { ...due, paidPrincipal: 40_000 };
  const api = detailApi({
    [`GET ${detail}/obligations`]: { revision: 9, rows: [paidDue] },
    [`PUT ${detail}/obligations`]: { revision: 10, rows: [paidDue] },
  }, { ...overview, obligations: [paidDue] });
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  expect(await screen.findByText('Partly paid')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit bank schedule' }));
  const list = await screen.findByRole('list', { name: 'Bank schedule' });
  expect(within(list).getByLabelText('Date')).toHaveAttribute('readonly');
  expect(within(list).queryByRole('button', { name: /remove/i })).toBeNull();
  const amount = within(list).getByLabelText('Principal');
  fireEvent.change(amount, { target: { value: '30000' } });
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  fireEvent.change(amount, { target: { value: '45000' } });
  fireEvent.click(save);
  await waitFor(() => expect(api.calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
    revision: 9, rows: [{ type: 'annual', date: due.date, principal: 45_000, interest: 10_000 }],
  }));
});

it('records a third-party payment without a wallet and links fees to entry', async () => {
  const api = detailApi({ [`POST ${detail}/payments`]: { history } });
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  fireEvent.click(await screen.findByRole('button', { name: 'More' }));
  expect(screen.getByRole('link', { name: 'Bank fee' })).toHaveAttribute('href', '/entries/new?loanId=house&part=fee');
  fireEvent.click(screen.getByRole('button', { name: 'Paid by someone else' }));
  const form = screen.getByRole('dialog', { name: 'Paid by someone else' });
  expect(within(form).queryByLabelText(/wallet/i)).toBeNull();
  change('Schedule due', 'june');
  change('Principal', '80000');
  const save = within(form).getByRole('button', { name: 'Record payment' });
  expect(save).toBeDisabled();
  change('Principal', '20000');
  fireEvent.click(save);
  await waitFor(() => {
    const command = api.calls.find((call) => call.method === 'POST' && call.path === `${detail}/payments`)?.body;
    expect(command).toMatchObject({ source: 'other', revision: 7, obligationId: 'june', principal: 20_000, interest: 10_000 });
    expect(command).not.toHaveProperty('walletId');
  });
});

it('keeps archived linked payments readable', async () => {
  detailApi({ [`GET ${detail}/history`]: { ...history, payments: [
    { id: 'paid', date: '2026-01-01', transactionId: 'expense', source: 'wallet', principal: 50_000, interest: 10_000,
      extraPrincipal: 0, fee: 0, obligationId: 'june', createdAt: '2026-01-01' },
  ] } }, overview, '2026-12-01');
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  expect(await screen.findByRole('link', { name: 'View linked transaction' })).toHaveAttribute('href', '/entries/expense');
  expect(screen.getByText('Archived')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reverse' })).toBeNull();
});

it('shows the migrated opening balance when confirming the review', async () => {
  const api = detailApi({
    [`GET ${detail}/history`]: { ...history, anchors: [
      { id: 'opening', kind: 'cutover', date: '2026-01-31', principal: 60_000, createdAt: '2026-02-01' },
    ] },
    [`PATCH ${detail}/manual`]: { loanId: 'house', revision: 8 },
  }, { ...overview, monthlyTarget: null, needsReview: true });
  renderAt(<LoanFormScreen />, { route: '/loans/house/edit', path: '/loans/:id/edit' });
  expect(await screen.findByText('31/01/2026')).toBeInTheDocument();
  change('Monthly savings target', '0');
  fireEvent.click(screen.getByLabelText('I have reviewed the migrated loan figures'));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.calls.find((call) => call.method === 'PATCH')?.body).toMatchObject({
    revision: 7, name: 'House loan', monthlyTarget: 0, scheduledEndDate: null, confirmReview: true,
  }));
});

it('requires a receiving VND wallet for an additional disbursement', async () => {
  const api = detailApi({
    'GET /api/me/personal/wallets': { wallets: [
      { id: 'cash', name: 'Cash', currency: 'VND', archived: false },
      { id: 'usd', name: 'US dollars', currency: 'USD', archived: false },
    ] },
    [`POST ${detail}/disbursements`]: { history },
  });
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  fireEvent.click(await screen.findByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: 'Additional disbursement' }));
  expect(await screen.findByRole('option', { name: 'Cash' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'US dollars' })).toBeNull();
  change('Draw amount', '20000');
  const save = screen.getByRole('button', { name: 'Record disbursement' });
  expect(save).toBeDisabled();
  change('Receiving wallet', 'cash');
  fireEvent.click(save);
  await waitFor(() => expect(api.calls.find((call) => call.path === `${detail}/disbursements`)?.body).toMatchObject({
    revision: 7, walletId: 'cash', amount: 20_000,
  }));
});
