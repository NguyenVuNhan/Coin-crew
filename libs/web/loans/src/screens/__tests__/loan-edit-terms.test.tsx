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
  freshContributions: 0, totalReserved: 0, earnedInterest: 0, reservationId: 'purpose', holdingsByWallet: [],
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
  expect(interval).toHaveTextContent('Every month');
  await user.click(interval);
  const choices = within(await screen.findByRole('listbox'));
  expect(choices.getAllByRole('option')).toHaveLength(12);
  expect(choices.getByRole('option', { name: 'Every 12 months' })).toBeInTheDocument();
  await user.click(choices.getByRole('option', { name: 'Every 3 months' }));
  expect(interval).toHaveTextContent('Every 3 months');
  expect(screen.getByText('Next interest payment: 25/03/2027')).toBeInTheDocument();
  save();
  await waitFor(() => expect(patch(api)).toHaveProperty('terms', {
    rateMicro: 65_000, dueDay: 25, minPrincipalPerYear: 0, interestEveryMonths: 3,
  }));
});

it('fills in a saved interest interval', async () => {
  openForm({}, { interest: { kind: 'monthly', day: 25, every: 6 } });
  expect(await screen.findByRole('combobox', { name: 'Interest paid' })).toHaveTextContent('Every 6 months');
  expect(screen.getByLabelText('Interest due day')).toHaveValue('25');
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
