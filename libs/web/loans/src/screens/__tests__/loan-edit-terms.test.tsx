import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LoanObligationView } from '@cc/core';
import { LoanFormScreen } from '../LoanFormScreen';
import { LoanScreen } from '../LoanScreen';
import { mockApi, renderAt } from '@cc/web-shared/test/render';

const M = 1_000_000;
const detail = '/api/me/personal/loans/house';
const loan = {
  id: 'house', name: 'House loan', archivedAt: null, startDate: '2024-03-15', minPrincipalPerYear: 0,
  interest: { kind: 'monthly', day: 25 }, rates: [{ id: 'r', fromDate: '2024-03-15', partAMicro: 40_000, partBMicro: 25_000 }],
};
const due: LoanObligationView = {
  id: 'end', type: 'annual', date: '2036-12-31', principal: 1_200 * M, interest: 0, paidPrincipal: 0, paidInterest: 0,
};
const overview = {
  surplusSnapshotVersion: 1, outstandingPrincipal: 1_200 * M, scheduledEndDate: '2036-12-31', monthlyTarget: 5 * M,
  freshContributions: 0, totalReserved: 0, earnedInterest: 0, reservationId: null, holdingsByWallet: [],
  obligations: [due], needsReview: false, futurePrincipalExceedsOutstanding: false, monthlyRemaining: 0, annualGaps: [],
  latestMaturity: null, maxMonths: null, maxDays: null, scheduleIncomplete: false, readyOn: null, reason: null,
  projectionGap: null, payoffShortfall: null,
};
const history = { principal: 1_200 * M, revision: 7, needsReview: false, anchors: [], draws: [], payments: [] };

function openForm(ready: Partial<typeof overview> = {}, terms: Record<string, unknown> = {}) {
  const api = mockApi({
    'GET /api/me': { user: { id: 'owner', consentAt: '2026-01-01T00:00:00.000Z' } },
    [`GET ${detail}`]: { loan: { ...loan, ...terms } },
    [`GET ${detail}/readiness`]: { ...overview, ...ready },
    [`GET ${detail}/history`]: history,
    [`PATCH ${detail}/manual`]: { loanId: 'house', revision: 8 },
  });
  renderAt(<LoanFormScreen />, { route: '/loans/house/edit', path: '/loans/:id/edit' });
  return api;
}
const patch = (api: ReturnType<typeof openForm>) => api.calls.find((call) => call.method === 'PATCH')?.body;
function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
}
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-25T05:00:00.000Z'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('fills in the saved terms and has no schedule builder', async () => {
  openForm();
  expect(await screen.findByLabelText('Start date')).toHaveValue('2024-03-15');
  expect(screen.getByLabelText('Bank scheduled end date')).toHaveValue('2036-12-31');
  expect(screen.getByLabelText('Rate (%/year)')).toHaveValue('6.5');
  expect(screen.getByLabelText('Interest due day')).toHaveValue('25');
  expect(screen.queryByText('Preview dues')).toBeNull();
  expect(screen.queryByText('Bank schedule')).toBeNull();
});

it('suggests the minimum saving, updates it with the terms, and fills it in on Use', async () => {
  openForm();
  // 1.2B over the 121 month ends from December 2026 to December 2036, rounded up to 1,000₫.
  const suggestion = await screen.findByTestId('loan-suggested-target');
  expect(suggestion).toHaveTextContent('9.918.000₫');
  change('Bank scheduled end date', '2031-12-31');
  expect(suggestion).toHaveTextContent('19.673.000₫');
  fireEvent.click(within(suggestion).getByRole('button', { name: 'Use this amount' }));
  expect(screen.getByLabelText('Monthly savings target')).toHaveValue('19.673.000');
});

it('estimates the completion month for the typed target and clears it when the target changes', async () => {
  openForm();
  await screen.findByLabelText('Monthly savings target');
  const estimate = screen.getByRole('button', { name: 'Estimate completion date' });
  change('Monthly savings target', '20000000');
  expect(screen.getByTestId('loan-estimate')).toBeEmptyDOMElement();
  fireEvent.click(estimate);
  expect(screen.getByTestId('loan-estimate')).toHaveTextContent('Paid off around 11/2031');
  change('Monthly savings target', '5000000');
  expect(screen.getByTestId('loan-estimate')).toBeEmptyDOMElement();
  fireEvent.click(estimate);
  expect(screen.getByTestId('loan-estimate')).toHaveTextContent('Projected shortfall on 31/12/2036 of 595.000.000₫.');
});

it('saves a target below the minimum without touching the schedule', async () => {
  const api = openForm();
  await screen.findByLabelText('Monthly savings target');
  change('Monthly savings target', '1000000');
  save();
  await waitFor(() => expect(patch(api)).toEqual({
    requestId: expect.any(String), revision: 7, name: 'House loan', monthlyTarget: M, scheduledEndDate: '2036-12-31',
  }));
});

it('sends the terms when a loan detail changes', async () => {
  const api = openForm();
  await screen.findByLabelText('Rate (%/year)');
  change('Rate (%/year)', '7,2');
  save();
  await waitFor(() => expect(patch(api)).toMatchObject({
    terms: { rateMicro: 72_000, dueDay: 25, minPrincipalPerYear: 0 }, scheduledEndDate: '2036-12-31',
  }));
});

it('lets interest be paid once every few months and shows the next date', async () => {
  const api = openForm();
  const user = userEvent.setup();
  const interval = await screen.findByRole('combobox', { name: 'Interest paid' });
  expect(interval).toHaveTextContent('Monthly');
  await user.click(interval);
  const choices = within(await screen.findByRole('listbox'));
  expect(choices.getAllByRole('option')).toHaveLength(13);
  expect(choices.getByRole('option', { name: 'Yearly' })).toBeInTheDocument();
  expect(choices.getByRole('option', { name: 'At maturity' })).toBeInTheDocument();
  await user.click(choices.getByRole('option', { name: 'Every 3 months' }));
  expect(interval).toHaveTextContent('Every 3 months');
  expect(screen.getByText('Next two payments: 25/01/2027 and 25/04/2027.')).toBeInTheDocument();
  save();
  await waitFor(() => expect(patch(api)).toHaveProperty('terms', {
    rateMicro: 65_000, minPrincipalPerYear: 0, interest: { kind: 'monthly', day: 25, every: 3, anchorDate: '2027-01-25' },
  }));
});

it('fills in a saved interest interval', async () => {
  openForm({}, { interest: { kind: 'monthly', day: 25, every: 6 } });
  expect(await screen.findByRole('combobox', { name: 'Interest paid' })).toHaveTextContent('Every 6 months');
  expect(screen.getByLabelText('Next interest due date')).toHaveValue('2027-03-25');
});

it.each([
  ['there is no upcoming schedule', { obligations: [] }],
  ['the schedule asks for more than is owed', { futurePrincipalExceedsOutstanding: true }],
])('also sends the terms when %s', async (_, ready) => {
  const api = openForm(ready);
  await screen.findByLabelText('Loan name');
  save();
  await waitFor(() => expect(patch(api)).toHaveProperty('terms.rateMicro', 65_000));
});

it('needs complete terms once one is edited, but not to rename a loan without them', async () => {
  const api = openForm({ scheduledEndDate: null, obligations: [] } as never, { rates: [], interest: { kind: 'dates', dates: [] } });
  await screen.findByLabelText('Loan name');
  expect(screen.getByText('Fill in the loan details above to see a suggested minimum.')).toBeInTheDocument();
  change('Rate (%/year)', '7');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  change('Rate (%/year)', '');
  change('Loan name', 'Renamed');
  save();
  await waitFor(() => expect(patch(api)).toMatchObject({ name: 'Renamed' }));
  expect(patch(api)).not.toHaveProperty('terms');
});

async function openSchedule(dues: Partial<LoanObligationView>[]) {
  mockApi({
    'GET /api/me': { user: { id: 'owner', consentAt: '2026-01-01T00:00:00.000Z' } },
    [`GET ${detail}`]: { loan }, [`GET ${detail}/history`]: history,
    [`GET ${detail}/readiness`]: { ...overview, obligations: dues },
  });
  renderAt(<LoanScreen />, { route: '/loans/house', path: '/loans/:id' });
  return within((await screen.findByRole('heading', { name: 'Bank schedule' })).closest('section')!);
}

it('shows just the first upcoming payment before the schedule starts', async () => {
  const dues = Array.from({ length: 20 }, (_, index) => ({
    ...due, id: `d${index}`, date: `${2027 + index}-01-25`,
  }));
  const list = await openSchedule(dues);
  expect(list.getAllByRole('listitem')).toHaveLength(1);
  expect(list.getByRole('link')).toHaveAttribute('href', '/entries/new?loanId=house&dueId=d0&part=principal');
  expect(list.queryByRole('button', { name: /View full schedule/ })).toBeNull();
});

const previous = { ...due, id: 'previous', date: '2026-11-25', interest: M };
const today = { ...due, id: 'today', date: '2026-12-25' };

it('keeps an unconfirmed previous payment beside the one due today in date order', async () => {
  const list = await openSchedule([due, today, { ...previous, paidInterest: undefined, paidPrincipal: undefined }]);
  const rows = list.getAllByRole('listitem');
  expect(rows).toHaveLength(2);
  expect(within(rows[0]!).getByText('Overdue')).toBeVisible();
  expect(list.getByRole('link', { name: 'Record interest' })).toHaveAttribute('href', '/entries/new?loanId=house&dueId=previous&part=interest');
  expect(within(rows[1]!).getByRole('link')).toHaveAttribute('href', '/entries/new?loanId=house&dueId=today&part=principal');
});

it('never substitutes an older missed payment for a fully paid previous installment', async () => {
  const list = await openSchedule([{ ...due, id: 'older', date: '2026-10-25' },
    { ...previous, paidPrincipal: previous.principal, paidInterest: M }, due]);
  expect(list.getAllByRole('listitem')).toHaveLength(1);
  expect(list.getByRole('link')).toHaveAttribute('href', '/entries/new?loanId=house&dueId=end&part=principal');
});

it('keeps only the last installment after the end date while interest remains', async () => {
  const list = await openSchedule([{ ...previous, paidPrincipal: previous.principal }, { ...due, date: '2026-10-25' }]);
  expect(list.getByText('Partly paid')).toBeVisible();
  expect(list.getByRole('link')).toHaveTextContent('Record interest');
});

it('hides the final installment when paid', async () => {
  const list = await openSchedule([{ ...previous, paidPrincipal: previous.principal, paidInterest: M }]);
  expect(list.queryByRole('listitem')).toBeNull();
  expect(list.queryByText('No bank dues entered yet.')).toBeNull();
  expect(list.queryByRole('button', { name: /View full schedule/ })).toBeNull();
});

it.each([['Start date', ''], ['Bank scheduled end date', '2090-01-01'], ['Interest due day', '45']])(
  'asks for a valid detail instead of failing when %s is "%s"', async (label, value) => {
    openForm();
    await screen.findByLabelText(label);
    change('Rate (%/year)', '7');
    change(label, value);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByText(/^To save these details, fill in/)).toBeInTheDocument();
  });

it('recalculates on the next save after an extra payment changed what is owed', async () => {
  const api = openForm({ outstandingPrincipal: 1_300 * M });
  await screen.findByLabelText('Loan name');
  save();
  await waitFor(() => expect(patch(api)).toHaveProperty('terms.dueDay', 25));
});

it('switches periods preserving draft unless monthly day changes, and hides draft at maturity', async () => {
  vi.setSystemTime(new Date('2027-02-20T05:00:00.000Z'));
  const api = openForm(
    { scheduledEndDate: '2031-07-15', obligations: [{ ...due, date: '2031-07-15' }] },
    { startDate: '2026-07-15', interest: { kind: 'monthly', day: 5, every: 12, anchorDate: '2027-03-05' } },
  );
  const user = userEvent.setup();
  const period = await screen.findByRole('combobox', { name: 'Interest paid' });
  expect(period).toHaveTextContent('Yearly');
  expect(screen.getByLabelText('Next interest due date', { exact: true })).toHaveValue('2027-03-05');
  expect(screen.getByText('Next two payments: 05/03/2027 and 05/03/2028.')).toBeInTheDocument();

  // Switch Yearly -> Monthly: uses day 5 and previews next two monthly dates.
  await user.click(period);
  await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Monthly' }));
  expect(screen.getByLabelText('Interest due day', { exact: true })).toHaveValue('5');
  expect(screen.getByText('Next two payments: 05/03/2027 and 05/04/2027.')).toBeInTheDocument();

  // Switch back to Yearly without changing the day: restores 2027-03-05.
  await user.click(period);
  await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Yearly' }));
  expect(screen.getByLabelText('Next interest due date', { exact: true })).toHaveValue('2027-03-05');

  // Switch to Monthly, change day to 12, then switch back to Yearly: updates to next match (2027-03-12).
  await user.click(period);
  await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Monthly' }));
  change('Interest due day', '12');
  await user.click(period);
  await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'Yearly' }));
  expect(screen.getByLabelText('Next interest due date', { exact: true })).toHaveValue('2027-03-12');

  // Switch to At maturity: hides the date field and omits anchorDate from payload.
  await user.click(period);
  await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: 'At maturity' }));
  expect(screen.queryByLabelText('Next interest due date')).toBeNull();
  expect(screen.getByText('Maturity date: 15/07/2031')).toBeInTheDocument();
  save();
  await waitFor(() => expect(patch(api)).toMatchObject({
    terms: { rateMicro: 65_000, minPrincipalPerYear: 0, interest: { kind: 'atEnd' } },
  }));
});

it('advances past anchored dates for display only and preserves the original day after reopening', async () => {
  vi.setSystemTime(new Date('2027-02-01T05:00:00.000Z'));
  const api = openForm(
    { scheduledEndDate: '2028-06-15', obligations: [{ ...due, date: '2028-06-15' }] },
    { startDate: '2026-11-01', interest: { kind: 'monthly', day: 31, every: 3, anchorDate: '2026-11-30' } },
  );
  // Advanced from 2026-11-30 by 3 months to 2027-02-28 while keeping original day 31 for May.
  expect(await screen.findByLabelText('Next interest due date', { exact: true })).toHaveValue('2027-02-28');
  expect(screen.getByText('Next two payments: 28/02/2027 and 31/05/2027.')).toBeInTheDocument();

  // Renaming without editing terms must not send terms.
  change('Loan name', 'Renamed');
  save();
  await waitFor(() => expect(patch(api)).toMatchObject({ name: 'Renamed' }));
  expect(patch(api)).not.toHaveProperty('terms');
});

it('displays legacy yearly mmdd as the next date without rewriting untouched legacy rules', async () => {
  vi.setSystemTime(new Date('2027-02-20T05:00:00.000Z'));
  const api = openForm(
    { scheduledEndDate: '2031-07-15', obligations: [{ ...due, date: '2031-07-15' }] },
    { startDate: '2026-07-15', interest: { kind: 'yearly', mmdd: '03-05' } },
  );
  expect(await screen.findByRole('combobox', { name: 'Interest paid' })).toHaveTextContent('Yearly');
  expect(screen.getByLabelText('Next interest due date', { exact: true })).toHaveValue('2027-03-05');
  change('Loan name', 'Legacy yearly');
  save();
  await waitFor(() => expect(patch(api)).toMatchObject({ name: 'Legacy yearly' }));
  expect(patch(api)).not.toHaveProperty('terms');
});

it.each([
  ['weekly', { kind: 'weekly', weekday: 1 }],
  ['custom dates', { kind: 'dates', dates: ['2027-03-05', '2027-09-10'] }],
])('never converts untouched %s rules implicitly even when obligations are empty', async (_, interest) => {
  const api = openForm({ obligations: [] }, { interest });
  await screen.findByLabelText('Loan name');
  change('Loan name', 'Kept legacy');
  save();
  await waitFor(() => expect(patch(api)).toMatchObject({ name: 'Kept legacy' }));
  expect(patch(api)).not.toHaveProperty('terms');
});

it('checks future history payments to block earlier anchors and warns on unlinked interest', async () => {
  vi.setSystemTime(new Date('2027-02-20T05:00:00.000Z'));
  const futureDue: LoanObligationView = {
    id: 'apr', type: 'monthly', date: '2027-04-05', principal: 0, interest: 5 * M, paidPrincipal: 0, paidInterest: 0,
  };
  mockApi({
    'GET /api/me': { user: { id: 'owner', consentAt: '2026-01-01T00:00:00.000Z' } },
    [`GET ${detail}`]: {
      loan: { ...loan, startDate: '2026-07-15', interest: { kind: 'monthly', day: 5, every: 3, anchorDate: '2027-03-05' } },
    },
    [`GET ${detail}/readiness`]: {
      ...overview, scheduledEndDate: '2031-07-15', obligations: [futureDue, { ...due, date: '2031-07-15' }],
    },
    // Readiness omitted the future-dated payment on apr, but history includes it plus unlinked interest.
    [`GET ${detail}/history`]: {
      ...history,
      payments: [
        { id: 'p1', date: '2027-03-15', obligationId: 'apr', principal: 0, extraPrincipal: 0, interest: M, fee: 0, source: 'other', transactionId: null, createdAt: '2027-02-20' },
        { id: 'p2', date: '2027-05-01', obligationId: null, principal: 0, extraPrincipal: 0, interest: 500_000, fee: 0, source: 'other', transactionId: null, createdAt: '2027-02-20' },
      ],
    },
    [`PATCH ${detail}/manual`]: { loanId: 'house', revision: 8 },
  });
  renderAt(<LoanFormScreen />, { route: '/loans/house/edit', path: '/loans/:id/edit' });

  const nextDate = await screen.findByLabelText('Next interest due date', { exact: true });
  // Advanced past the future-paid 2027-04-05 due to 2027-06-05.
  expect(nextDate).toHaveValue('2027-06-05');

  // Entering a date on or before the paid 2027-04-05 due shows InlineError and disables Save.
  change('Next interest due date', '2027-04-05');
  expect(screen.getByRole('alert')).toHaveTextContent('05/04/2027');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

  // Picking a date after 2027-04-05 re-enables Save and flags unlinked interest for review.
  change('Next interest due date', '2027-05-10');
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(screen.getByText(/unlinked interest payments/i)).toBeInTheDocument();
});

it('hides the payment preview when an invalid interest due date is entered on edit', async () => {
  vi.setSystemTime(new Date('2026-12-29T05:00:00.000Z'));
  const savedInterest: LoanObligationView = {
    id: 'i1', type: 'monthly', date: '2027-03-05', principal: 0, interest: 41 * M, paidPrincipal: 0, paidInterest: 0,
  };
  openForm(
    { scheduledEndDate: '2031-07-15', obligations: [savedInterest, { ...due, date: '2031-07-15' }] },
    { startDate: '2026-07-15', interest: { kind: 'monthly', day: 5, every: 12, anchorDate: '2027-03-05' } },
  );
  expect(await screen.findByText('Next two payments: 05/03/2027 and 05/03/2028.')).toBeInTheDocument();

  change('Next interest due date', '2026-12-01');
  expect(screen.getByRole('alert')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(screen.queryByText(/Next (two payments|payment):/)).toBeNull();
});
