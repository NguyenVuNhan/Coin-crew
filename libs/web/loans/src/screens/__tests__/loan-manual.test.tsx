import userEvent from '@testing-library/user-event';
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
const overview: LoanOverview = {
  outstandingPrincipal: 60_000, scheduledEndDate: null, monthlyTarget: 10_000,
  freshContributions: 4_000, totalReserved: 20_000, earnedInterest: 0, reservationId: null,
  holdingsByWallet: [], obligations: [due], needsReview: false, futurePrincipalExceedsOutstanding: false,
  monthlyRemaining: 6_000, annualGaps: [{ id: 'june', date: due.date, outstanding: 60_000, covered: 20_000, shortfall: 40_000, cashNeededNow: 0 }],
  latestMaturity: due.date, maxMonths: 6, maxDays: null, scheduleIncomplete: true,
  readyOn: null, reason: 'unfunded-annual-bill', projectionGap: { id: 'june', date: due.date, shortfall: 40_000 }, payoffShortfall: null,
};
const history = { principal: 60_000, revision: 7, needsReview: false, anchors: [], draws: [], payments: [] };

function detailApi(routes: Record<string, unknown> = {}, ready = overview, archivedAt: string | null = null) {
  return mockApi({
    'GET /api/me': owner,
    [`GET ${detail}`]: { loan: { id: 'house', name: 'House loan', archivedAt, startDate: '2025-01-01', rates: [], interest: { kind: 'dates', dates: [] }, minPrincipalPerYear: 0, state: { principalLeft: ready.outstandingPrincipal } } },
    [`GET ${detail}/readiness`]: ready,
    [`GET ${detail}/history`]: history,
    ...routes,
  });
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
}

afterEach(() => vi.unstubAllGlobals());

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

it('requires confirmation before settling', async () => {
  const ready = { ...overview, outstandingPrincipal: 0, obligations: [] };
  const api = detailApi({ [`POST ${detail}/settle`]: { loanId: 'house', revision: 8 } }, ready);
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  fireEvent.click(await screen.findByRole('button', { name: 'Settle loan' }));
  const confirm = screen.getByRole('button', { name: 'Confirm settlement' });
  expect(confirm).toBeDisabled();
  fireEvent.click(screen.getByLabelText('I confirm this loan is settled'));
  fireEvent.click(confirm);
  await waitFor(() => expect(api.calls.find((call) => call.path === `${detail}/settle`)?.body).toMatchObject({
    revision: 7, confirmSettlement: true, cancelFutureDues: false,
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
  await userEvent.click(screen.getByLabelText('Schedule due'));
  await userEvent.click(await screen.findByRole('option', { name: /20\/06/ }));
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
  const wallet = screen.getByRole('combobox', { name: 'Receiving wallet' });
  expect(wallet).toBeRequired();
  expect(wallet).toHaveTextContent('Choose');
  await userEvent.click(wallet);
  expect(await screen.findByRole('option', { name: 'Cash' })).toBeVisible();
  expect(screen.queryByRole('option', { name: 'US dollars' })).toBeNull();
  await userEvent.keyboard('{Escape}');
  change('Draw amount', '20000');
  const save = screen.getByRole('button', { name: 'Record disbursement' });
  expect(save).toBeDisabled();
  await userEvent.click(screen.getByLabelText('Receiving wallet'));
  await userEvent.click(await screen.findByRole('option', { name: 'Cash' }));
  fireEvent.click(save);
  await waitFor(() => expect(api.calls.find((call) => call.path === `${detail}/disbursements`)?.body).toMatchObject({
    revision: 7, walletId: 'cash', amount: 20_000,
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

it('shows migration review reasons and links affected allocation plans', async () => {
  detailApi({ [`GET ${detail}/history`]: { ...history, needsReview: true,
    reviewReasons: ['bank-figure-conflict', 'allocation-plan-links'], affectedPlanIds: ['plan-a'] } });
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  expect(await screen.findByText('A historical bank balance differs from the calculated balance.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Review affected allocation plans (1)' })).toHaveAttribute('href', '/allocation/plans');
});

it('defaults add form to monthly with a suggested next interest due date and supports yearly and at-maturity', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-02-20T05:00:00.000Z'));
  try {
    const api = mockApi({
      'GET /api/me': owner,
      'GET /api/me/personal/wallets': { wallets: [] },
      [`POST ${path}/manual`]: { loan: { id: 'created' }, schedule: { revision: 0, rows: [], futurePrincipalExceedsOutstanding: false } },
    });
    const user = userEvent.setup();
    function SignedInForm() {
      const me = useMe();
      return me.data ? <LoanFormScreen /> : null;
    }
    renderAt(<SignedInForm />, { route: '/loans/new', path: '/loans/new' });

    const period = await screen.findByRole('combobox', { name: 'Interest paid' });
    expect(period).toHaveTextContent('Monthly');
    // Add form uses full date input even for Monthly, suggested from start date's day.
    const nextDate = screen.getByLabelText('Next interest due date', { exact: true });
    expect(nextDate).toHaveAttribute('type', 'date');
    expect(nextDate).toHaveValue('2027-03-20');

    change('Loan name', 'Home repair');
    change('Start date', '2026-07-15');
    expect(nextDate).toHaveValue('2027-03-15');
    change('Opening principal', '1000000000');
    change('Monthly savings target', '0');
    change('Bank scheduled end date', '2031-07-15');
    change('Rate (%/year)', '6,5');

    // Switch to Yearly and pick 5 March 2027; verify next two payments preview.
    await user.click(period);
    await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Yearly' }));
    change('Next interest due date', '2027-03-05');
    expect(screen.getByText('Next two payments: 05/03/2027 and 05/03/2028.')).toBeInTheDocument();

    // Switch to At maturity: hides the date input and shows maturity date from bank end date.
    await user.click(period);
    await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'At maturity' }));
    expect(screen.queryByLabelText('Next interest due date')).toBeNull();
    expect(screen.getByText('Maturity date: 15/07/2031')).toBeInTheDocument();

    // Switch back to Yearly: keeps the chosen date 2027-03-05.
    await user.click(period);
    await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Yearly' }));
    expect(screen.getByLabelText('Next interest due date', { exact: true })).toHaveValue('2027-03-05');

    fireEvent.click(screen.getByRole('button', { name: 'Create loan' }));
    await waitFor(() => expect(api.calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      name: 'Home repair',
      openingDate: '2026-07-15',
      openingPrincipal: 1_000_000_000,
      scheduledEndDate: '2031-07-15',
      terms: {
        rateMicro: 65_000,
        minPrincipalPerYear: 0,
        interest: { kind: 'monthly', day: 5, every: 12, anchorDate: '2027-03-05' },
      },
    }));
  } finally {
    vi.useRealTimers();
  }
});

it('shows the next unpaid anchored interest date and displays both principal and interest rows on maturity', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-02-20T05:00:00.000Z'));
  try {
    const maturityAnnual: LoanObligationView = {
      id: 'mat-p', type: 'annual', date: '2027-03-05', principal: 50_000, interest: 0, paidPrincipal: 0, paidInterest: 0,
    };
    const maturityInterest: LoanObligationView = {
      id: 'mat-i', type: 'monthly', date: '2027-03-05', principal: 0, interest: 12_000, paidPrincipal: 0, paidInterest: 0,
    };
    detailApi({}, {
      ...overview,
      scheduledEndDate: '2027-03-05',
      obligations: [maturityAnnual, maturityInterest],
    });
    renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
    expect(await screen.findByText('Next interest payment · 05/03/2027')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Record principal' })).toHaveAttribute('href', '/entries/new?loanId=house&dueId=mat-p&part=principal');
    expect(screen.getByRole('link', { name: 'Record interest' })).toHaveAttribute('href', '/entries/new?loanId=house&dueId=mat-i&part=interest');
  } finally {
    vi.useRealTimers();
  }
});
