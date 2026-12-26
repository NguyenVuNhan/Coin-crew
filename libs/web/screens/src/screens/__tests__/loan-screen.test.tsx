import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderAt } from '../../test/render';
import { LoansSection } from '@cc/web-loans/components/LoansSection';
import { annual, history, housePath, loan, loanApi, loansPath, readiness, renderLoan, section } from './loanRegressionFixtures';

afterEach(() => vi.unstubAllGlobals());

it('lists each loan with its own balance and links to its detail, including archived loans', async () => {
  loanApi({ [`GET ${loansPath}`]: { loans: [
    loan,
    { ...loan, id: 'studio', name: 'Studio loan', archivedAt: '2026-01-05', state: { principalLeft: 0 } },
  ] } });
  renderAt(<LoansSection />);
  const house = await screen.findByRole('link', { name: /House loan/ });
  expect(house).toHaveAttribute('href', '/loans/house');
  expect(house).toHaveTextContent('580.000.000');
  const archived = screen.getByRole('link', { name: /Studio loan.*Archived/ });
  expect(archived).toHaveAttribute('href', '/loans/studio');
  expect(archived).toHaveTextContent('0');
});

it('offers loan creation from the empty list', async () => {
  loanApi({ [`GET ${loansPath}`]: { loans: [] } });
  renderAt(<LoansSection />);
  expect(await screen.findByTestId('loans-empty-add')).toHaveAttribute('href', '/loans/new');
});

it('recovers a failed readiness request and shows the scheduled bank end date separately from projection', async () => {
  let attempts = 0;
  loanApi({ [`GET ${housePath}/readiness`]: () => ++attempts === 1
    ? Response.json({ error: { code: 'UNAVAILABLE', message: 'Unavailable' } }, { status: 503 })
    : Response.json({ ...readiness, readyOn: '2031-01-31' }),
  });
  renderLoan();
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'House loan' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('30/04/2045')).toHaveAttribute('dateTime', '2045-04-30');
  expect(section('Projected readiness').getByText('Estimated readiness on 31/01/2031')).toBeVisible();
  expect(attempts).toBe(2);
});

it('keeps fresh contributions, maturity coverage, and each named wallet holding distinct', async () => {
  const second = { ...annual, id: 'second', date: '2031-06-20', principal: 60_000_000, interest: 0 };
  loanApi({ [`GET ${housePath}/readiness`]: {
    ...readiness, freshContributions: 40_000_000, monthlyRemaining: 0, earnedInterest: 600_000,
    obligations: [annual, second],
    annualGaps: [...readiness.annualGaps, { id: second.id, date: second.date, outstanding: 60_000_000, covered: 0, shortfall: 60_000_000, cashNeededNow: 0 }],
    holdingsByWallet: [
      { walletId: 'cash', walletName: 'House savings', holdings: [{ kind: 'cash', depositId: null, amount: 20_000_000, maturityDate: null, availableOn: null, availableNow: true }] },
      { walletId: 'deposit', walletName: 'Other bank', holdings: [{ kind: 'deposit', depositId: 'td', amount: 80_000_000, maturityDate: annual.date, availableOn: annual.date, availableNow: false }] },
    ],
  } });
  renderLoan();
  expect(await screen.findByRole('progressbar', { name: 'Saved this month' })).toHaveAttribute('value', '40000000');
  expect(section('Annual coverage').getByText('Still needed by 20/06/2030').parentElement).toHaveTextContent('20.000.000');
  expect(section('Annual coverage').getByText(/Up to 6 months/)).toBeVisible();
  const schedule = section('Bank schedule');
  expect(schedule.queryByText('Still needed by 20/06/2031')).toBeNull();
  fireEvent.click(schedule.getByRole('button', { name: 'View full schedule (2)' }));
  expect(schedule.getByText('Still needed by 20/06/2031').parentElement).toHaveTextContent('60.000.000');
  const holdings = section('Reserved holdings');
  expect(holdings.getByRole('heading', { name: 'House savings' })).toBeVisible();
  expect(holdings.getByRole('heading', { name: 'Other bank' })).toBeVisible();
  expect(holdings.getByText(/Locked deposit.*20\/06\/2030/).parentElement).toHaveTextContent('80.000.000');
  expect(holdings.getByText('Credited interest held').parentElement).toHaveTextContent('600.000');
});

it('shows missing bank inputs and gives no maturity recommendation when there are no entered deadlines', async () => {
  const api = loanApi({ [`GET ${housePath}/readiness`]: {
    ...readiness, monthlyTarget: null, obligations: [], annualGaps: [], latestMaturity: null,
    scheduleIncomplete: true, projectionGap: null,
  } });
  renderLoan();
  expect(await screen.findByText('No bank dues entered yet.')).toBeVisible();
  expect(screen.getByText('No further deadline entered')).toBeVisible();
  expect(screen.getByText(/bank schedule is incomplete/)).toBeVisible();
  expect(screen.getByText('Set your monthly savings target in Edit loan.')).toBeVisible();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(api.calls.some(({ path }) => path.includes('/planner') || path.includes('/funds/'))).toBe(false);
});

it('prefills an expense with the due and selected component and shows overdue interest at zero principal', async () => {
  const monthly = { ...annual, id: 'last-month', type: 'monthly', principal: 0, date: '2026-01-15' };
  loanApi({ [`GET ${housePath}/readiness`]: { ...readiness, outstandingPrincipal: 0, obligations: [monthly] } });
  renderLoan();
  expect(await screen.findByRole('link', { name: 'Record interest' })).toHaveAttribute('href', '/entries/new?loanId=house&dueId=last-month&part=interest');
  expect(screen.getByText('Overdue')).toBeVisible();
  expect(screen.getByText('Pay outstanding interest due through today before settling.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Settle loan' })).toBeNull();
});

it('keeps linked repayments and third-party history readable after archiving', async () => {
  const payment = { id: 'paid', date: '2026-01-15', principal: 20_000_000, interest: 10_000_000, extraPrincipal: 0,
    fee: 0, obligationId: annual.id, transactionId: 'expense', source: 'wallet', createdAt: '2026-01-15T00:00:00Z' };
  loanApi({
    [`GET ${housePath}`]: { loan: { ...loan, archivedAt: '2026-02-01' } },
    [`GET ${housePath}/history`]: { ...history, payments: [payment, { ...payment, id: 'other', source: 'other', transactionId: null }] },
  });
  renderLoan();
  expect(await screen.findByRole('link', { name: 'View linked transaction' })).toHaveAttribute('href', '/entries/expense');
  expect(screen.getByText('Paid by someone else')).toBeVisible();
  expect(screen.getByText('Archived')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  expect(section('Loan history').queryByRole('button', { name: /Reverse/ })).toBeNull();
});

it('accepts a confirmed bank figure of zero and retains superseded corrections in history', async () => {
  const figures = [
    { id: 'old', kind: 'correction', date: '2026-04-01', principal: 585_000_000, createdAt: '2026-04-01' },
    { id: 'current', kind: 'correction', date: '2026-05-01', principal: 580_000_000, createdAt: '2026-05-01', supersedesAnchorId: 'old' },
  ];
  const api = loanApi({
    [`GET ${housePath}/history`]: { ...history, anchors: [...history.anchors, ...figures] },
    [`POST ${housePath}/figures`]: { history },
  });
  renderLoan();
  expect(await screen.findByText('Replaced balance')).toBeVisible();
  expect(section('Loan history').getAllByRole('button', { name: /Reverse/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'More' }));
  fireEvent.click(screen.getByRole('button', { name: 'Balance correction' }));
  const save = screen.getByRole('button', { name: 'Save correction' });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Bank principal outstanding'), { target: { value: '0' } });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Confirm the bank balance for this date' }));
  fireEvent.click(save);
  await vi.waitFor(() => expect(api.calls.find(({ method }) => method === 'POST')?.body).toMatchObject({
    revision: 7, principalLeft: 0, requestId: expect.any(String),
  }));
});
