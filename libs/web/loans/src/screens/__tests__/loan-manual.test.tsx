import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { LoanObligationView, LoanOverview } from '@cc/core';
import { useMe } from '@cc/web-data-access/hooks';
import { LoanFormScreen } from '../LoanFormScreen';
import { LoanScreen } from '../LoanScreen';
import { mockApi, renderAt } from '@cc/web-shared/test/render';

const path = '/api/me/personal/loans';
const detail = `${path}/house`;
const owner = { user: { id: 'owner', consentAt: '2026-01-01T00:00:00.000Z' } };
const due: LoanObligationView = { id: 'june', type: 'annual', date: '2030-06-20', principal: 50_000, interest: 10_000, paidPrincipal: 0, paidInterest: 0 };
const overview: LoanOverview & { surplusSnapshotVersion: number } = {
  surplusSnapshotVersion: 3,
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
  change('Start date', '2026-01-01');
  expect(screen.getByLabelText('First due date')).toHaveValue('2026-02-01');
  change('Opening principal', '60000');
  change('Monthly savings target', '10000');
  change('First due date', '2026-01-31');
  change('Interest', '1000');
  change('Number of months', '12');
  fireEvent.click(screen.getByRole('button', { name: 'Preview dues' }));
  const preview = screen.getByRole('list', { name: 'Due preview' });
  expect(within(preview).getAllByRole('listitem')).toHaveLength(12);
  expect(within(preview).getByText('28/02/2026')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Create loan' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Apply preview' }));
  change('Due type', 'annual');
  expect(screen.getByLabelText('First due date')).toHaveValue('2027-01-01');
  change('First due date', '2026-01-31');
  change('Principal', '50000');
  change('Number of years', '1');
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
    revision: 7, confirmSettlement: true, cancelFutureDues: false, surplus: 'keep', expectedSurplus: 20_000, surplusSnapshotVersion: 3,
  }));
});

it('retains the date and paid amount of a partially paid scheduled due', async () => {
  const paidDue = { ...due, paidPrincipal: 40_000 };
  const api = detailApi({
    [`GET ${detail}/history`]: { ...history, revision: 9 },
    [`PUT ${detail}/obligations`]: { revision: 10, rows: [paidDue] },
  }, { ...overview, obligations: [paidDue] });
  renderAt(<LoanFormScreen />, { route: '/loans/house/edit', path: '/loans/:id/edit' });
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

it.each([false, true])('requires reviewing an overlapping preview before saving (replace %s)', async (replace) => {
  const api = detailApi({
    [`PUT ${detail}/obligations`]: { revision: 8, rows: [] },
  });
  renderAt(<LoanFormScreen />, { route: '/loans/house/edit', path: '/loans/:id/edit' });
  await screen.findByRole('list', { name: 'Bank schedule' });
  change('Due type', 'annual');
  change('First due date', due.date);
  change('Number of years', '2');
  fireEvent.change(screen.getAllByLabelText('Principal')[0]!, { target: { value: '20000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview dues' }));
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  if (replace) fireEvent.click(screen.getByLabelText('Replace matching dues'));
  fireEvent.click(screen.getByRole('button', { name: 'Apply preview' }));
  fireEvent.click(save);
  await waitFor(() => expect(api.calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
    rows: [
      { type: 'annual', date: due.date, principal: replace ? 20_000 : 50_000, interest: replace ? 0 : 10_000 },
      { type: 'annual', date: '2031-06-20', principal: 20_000, interest: 0 },
    ],
  }));
});

function conflict() {
  return Response.json({ error: { code: 'CONFLICT', message: 'Loan changed' } }, { status: 409 });
}

it('keeps the metadata draft available for confirmation after a conflict', async () => {
  let revision = 7;
  const api = detailApi({
    [`GET ${detail}/history`]: () => Response.json({ ...history, revision }),
    [`GET ${detail}/readiness`]: () => Response.json({ ...overview, monthlyTarget: revision === 7 ? 10_000 : 12_000 }),
    [`PATCH ${detail}/manual`]: () => ++revision === 8 ? conflict() : Response.json({ loanId: 'house', revision }),
  });
  renderAt(<LoanFormScreen />, { route: '/loans/house/edit', path: '/loans/:id/edit' });
  await screen.findByLabelText('Loan name');
  change('Loan name', 'My amended loan');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const reconfirm = await screen.findByLabelText('I reviewed the refreshed loan details');
  expect(screen.getByLabelText('Loan name')).toHaveValue('My amended loan');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.click(reconfirm);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.calls.filter((call) => call.method === 'PATCH').at(-1)?.body).toMatchObject({
    revision: 8, name: 'My amended loan', monthlyTarget: 12_000,
  }));
});

it('retries the edited schedule without removing a concurrent new due', async () => {
  let revision = 7;
  const concurrent = { ...due, id: 'july', date: '2030-07-20', principal: 0, interest: 1_000 };
  const api = detailApi({
    [`GET ${detail}/history`]: () => Response.json({ ...history, revision }),
    [`GET ${detail}/readiness`]: () => Response.json({
      ...overview,
      obligations: revision === 7 ? [due] : [{ ...due, interest: 11_000 }, concurrent],
    }),
    [`PUT ${detail}/obligations`]: () => ++revision === 8 ? conflict() : Response.json({ revision, rows: [due, concurrent] }),
  });
  renderAt(<LoanFormScreen />, { route: '/loans/house/edit', path: '/loans/:id/edit' });
  const list = await screen.findByRole('list', { name: 'Bank schedule' });
  fireEvent.change(within(list).getByLabelText('Principal'), { target: { value: '48000' } });
  const save = screen.getByRole('button', { name: 'Save' });
  fireEvent.click(save);
  const reconfirm = await screen.findByLabelText('I reviewed the refreshed loan details');
  expect(save).toBeDisabled();
  fireEvent.click(reconfirm);
  fireEvent.click(save);
  await waitFor(() => expect(api.calls.filter((call) => call.method === 'PUT').at(-1)?.body).toMatchObject({
    revision: 8, rows: [
      { type: 'annual', date: due.date, principal: 48_000, interest: 11_000 },
      { type: 'annual', date: concurrent.date, principal: 0, interest: 1_000 },
    ],
  }));
});

it('reconfirms a correction against the refreshed balance and revision', async () => {
  let revision = 7;
  const api = detailApi({
    [`GET ${detail}/history`]: () => Response.json({ ...history, revision, principal: revision === 7 ? 60_000 : 61_000 }),
    [`POST ${detail}/figures`]: () => ++revision === 8 ? conflict() : Response.json({ history }),
  });
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  fireEvent.click(await screen.findByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: 'Balance correction' }));
  change('Bank principal outstanding', '58000');
  fireEvent.click(screen.getByLabelText('Confirm the bank balance for this date'));
  fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
  const reconfirm = await screen.findByLabelText('I reviewed the refreshed loan details');
  expect(screen.getByLabelText('Bank principal outstanding')).toHaveValue('58.000');
  fireEvent.click(reconfirm);
  fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
  await waitFor(() => expect(api.calls.filter((call) => call.method === 'POST').at(-1)?.body).toMatchObject({
    revision: 8, principalLeft: 58_000,
  }));
});

it('requires settlement reconfirmation when reserved funds change', async () => {
  let version = 3;
  const ready = { ...overview, outstandingPrincipal: 0, obligations: [] };
  const api = detailApi({
    [`GET ${detail}/readiness`]: () => Response.json({ ...ready, totalReserved: version === 3 ? 20_000 : 21_000, surplusSnapshotVersion: version }),
    [`POST ${detail}/settle`]: () => ++version === 4 ? conflict() : Response.json({ loanId: 'house', revision: 8 }),
  }, ready);
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  fireEvent.click(await screen.findByRole('button', { name: 'Settle loan' }));
  fireEvent.click(screen.getByLabelText('Keep as a standalone reservation'));
  fireEvent.click(screen.getByLabelText('I confirm this loan is settled'));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm settlement' }));
  const reconfirm = await screen.findByLabelText('I reviewed the refreshed loan details');
  expect(screen.getByLabelText('Keep as a standalone reservation')).toBeChecked();
  expect(screen.getByRole('button', { name: 'Confirm settlement' })).toBeDisabled();
  fireEvent.click(reconfirm);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm settlement' }));
  await waitFor(() => expect(api.calls.filter((call) => call.method === 'POST').at(-1)?.body).toMatchObject({
    expectedSurplus: 21_000, surplusSnapshotVersion: 4,
  }));
});

it('shows migration review reasons and links affected allocation plans', async () => {
  detailApi({ [`GET ${detail}/history`]: { ...history, needsReview: true,
    reviewReasons: ['bank-figure-conflict', 'allocation-plan-links'], affectedPlanIds: ['plan-a'] } });
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  expect(await screen.findByText('A historical bank balance differs from the calculated balance.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Review affected allocation plans (1)' })).toHaveAttribute('href', '/allocation/plans');
});

it('calculates fixed and floating rate dues with minimum annual principal in Edit loan', async () => {
  const api = detailApi({
    [`PUT ${detail}/obligations`]: { revision: 8, rows: [] },
  }, { ...overview, outstandingPrincipal: 1_200_000_000, obligations: [] });
  renderAt(<LoanFormScreen />, { route: '/loans/house/edit', path: '/loans/:id/edit' });
  await screen.findByLabelText('Loan name');
  fireEvent.click(screen.getByRole('button', { name: 'Calculate from rate' }));
  change('Interest rate (%/year)', '6');
  change('Fixed period (months)', '12');
  change('Floating rate after (%/year)', '12');
  change('Minimum principal / year', '200000000');
  change('Number of months', '13');
  fireEvent.click(screen.getByRole('button', { name: 'Preview dues' }));
  const preview = screen.getByRole('list', { name: 'Due preview' });
  expect(within(preview).getAllByRole('listitem')).toHaveLength(13);
  fireEvent.click(screen.getByRole('button', { name: 'Apply preview' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => {
    const put = api.calls.find((call) => call.method === 'PUT')?.body as { rows: { type: string; principal: number; interest: number }[] };
    expect(put.rows).toHaveLength(13);
    // Months 1..11: 6%/12 on 1.2B = 6M interest
    expect(put.rows[0]).toMatchObject({ type: 'monthly', principal: 0, interest: 6_000_000 });
    // Month 12: annual with 200M principal + 6M interest
    expect(put.rows[11]).toMatchObject({ type: 'annual', principal: 200_000_000, interest: 6_000_000 });
    // Month 13: floating 12%/12 on remaining 1.0B = 10M interest
    expect(put.rows[12]).toMatchObject({ type: 'monthly', principal: 0, interest: 10_000_000 });
  });
});
