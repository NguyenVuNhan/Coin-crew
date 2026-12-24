import { useState } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { planReadiness, type Reservation } from '@cc/core-loans';
import { type LoanOverview } from '@cc/core';
import { mockApi, renderAt } from '@cc/web-shared/test/render';
import { ReservationPicker } from './ReservationPicker';
import { DepositReservation } from './DepositReservation';

const today = '2026-12-20';
const dueDate = '2027-06-20';
const walletId = 'savings';
const due = { id: 'june', date: dueDate, kind: 'annual' as const, principalRemaining: 120_000_000, interestRemaining: 0 };
const house: Reservation = { id: 'house', name: 'House loan', userId: 'owner', revision: 1, archivedAt: null, createdAt: today, updatedAt: today };
const trip = { ...house, id: 'trip', name: 'Family trip' };
const apiPath = '/api/me/personal';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shows the June cutoff when renewal leaves too little cash for June', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 10));
  const input = { today, outstandingPrincipal: 120_000_000, monthlyTarget: 40_000_000, freshContributions: 30_000_000 };
  const overview: LoanOverview = {
    ...input,
    ...planReadiness({ ...input, holdings: [{ amount: 150_000_000, availableOn: null }], obligations: [due] }),
    scheduledEndDate: null,
    totalReserved: 150_000_000,
    earnedInterest: 0,
    reservationId: house.id,
    holdingsByWallet: [
      { walletId, walletName: 'Savings', holdings: [
        { kind: 'cash', depositId: null, amount: 120_000_000, maturityDate: null, availableOn: null, availableNow: true },
      ] },
      { walletId: 'other', walletName: 'Other savings', holdings: [
        { kind: 'cash', depositId: null, amount: 30_000_000, maturityDate: null, availableOn: null, availableNow: true },
      ] },
    ],
    obligations: [{ id: due.id, date: due.date, type: 'annual', principal: due.principalRemaining, interest: 0, paidPrincipal: 0, paidInterest: 0 }],
    needsReview: false,
    futurePrincipalExceedsOutstanding: false,
  };
  mockApi({
    'GET /api/me': { user: { id: house.userId } },
    [`GET ${apiPath}/reservations`]: { reservations: [house], wallets: [], lots: [] },
    [`GET ${apiPath}/loans`]: { loans: [{ id: 'loan', reservationId: house.id }] },
    [`GET ${apiPath}/loans/loan/readiness`]: overview,
  });
  function Preview() {
    const [reservedFunding, setReservedFunding] = useState(120_000_000);
    const [endDate, setEndDate] = useState('2027-12-20');
    return (
      <>
        <DepositReservation
          value={house.id} onChange={() => {}} startDate={today} endDate={endDate}
          proposedDeposit={{
            walletId, amount: 120_000_000,
            fundingLots: reservedFunding > 0 ? [{ lotId: 'cash', amount: reservedFunding }] : [],
          }}
        />
        <button onClick={() => setEndDate(dueDate)}>Shorten</button>
        <button onClick={() => setReservedFunding(30_000_000)}>Use some reserved cash</button>
        <button onClick={() => setReservedFunding(0)}>Use fresh cash</button>
        <button onClick={() => setEndDate('2027-12-20')}>Extend</button>
      </>
    );
  }
  renderAt(<Preview />);
  const user = userEvent.setup();
  expect(await screen.findByTestId('reservation-maturity-warning')).toHaveTextContent('20/06/2027');
  expect(screen.getByText(/6 months/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Shorten' }));
  expect(screen.queryByTestId('reservation-maturity-warning')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Use some reserved cash' }));
  await user.click(screen.getByRole('button', { name: 'Extend' }));
  expect(screen.queryByTestId('reservation-maturity-warning')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Use fresh cash' }));
  expect(screen.queryByTestId('reservation-maturity-warning')).toBeNull();
});

it.each(['House loan', 'No reservation', 'Clear externally'])('keeps %s when a pending purpose creation completes', async (choice) => {
  let resolveCreate!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => { resolveCreate = resolve; });
  const { calls } = mockApi({
    'GET /api/me': { user: { id: house.userId } },
    [`GET ${apiPath}/reservations`]: { reservations: [house], wallets: [], lots: [] },
    [`POST ${apiPath}/reservations`]: () => pending,
  });
  function Picker() {
    const [value, setValue] = useState<string | null>(choice === 'Clear externally' ? house.id : null);
    return (
      <>
        <ReservationPicker value={value} onChange={setValue} />
        <button onClick={() => setValue(null)}>Clear externally</button>
      </>
    );
  }
  const user = userEvent.setup();
  renderAt(<Picker />);
  await user.click(screen.getByTestId('reservation-picker'));
  await user.click(screen.getByRole('button', { name: 'New purpose' }));
  await user.type(screen.getByLabelText('Purpose name'), trip.name);
  await user.click(screen.getByRole('button', { name: 'Create purpose' }));
  await waitFor(() => expect(calls.some(({ method }) => method === 'POST')).toBe(true));
  await user.click(screen.getByRole('button', { name: choice }));
  resolveCreate(Response.json({ reservation: trip }));
  if (choice !== 'Clear externally') await user.click(screen.getByTestId('reservation-picker'));
  expect(await screen.findByRole('button', { name: trip.name })).toBeVisible();
  expect(screen.getByTestId('reservation-picker')).toHaveTextContent(choice === 'House loan' ? choice : 'No reservation');
});
