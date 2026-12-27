import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import type { ContractLoanBase, LoanOverview, TermDepositView, WalletDetailView } from '@cc/core';
import type { Reservation, ReservationsResponse } from '@cc/core-loans';
import { planReadiness } from '@cc/core-loans';
import { setLang } from '@cc/web-i18n';
import { mockApi as mockUnauthenticatedApi, renderAt } from '@cc/web-shared/test/render';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { DepositSheet } from '../DepositSheet';
import { DepositList } from '../DepositList';

const today = '2026-12-26';
const dueDate = '2027-06-20';

const savingWallet: WalletDetailView = {
  id: 'w-sav',
  name: 'Savings',
  currency: 'VND',
  balance: 30_000_000,
  isDefault: false,
  kind: 'saving',
  startAmount: 30_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 30_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 1,
};

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Bank',
  currency: 'VND',
  balance: 50_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 50_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 50_000_000,
  icon: null,
  sortOrder: 1,
  archived: false,
  entryCount: 1,
};

function makeLoan(over: Partial<ContractLoanBase> = {}): ContractLoanBase {
  return {
    id: 'loan-house',
    name: 'House loan',
    lender: 'Bank',
    principal: 500_000_000,
    totalDisbursed: 500_000_000,
    startDate: '2026-01-01',
    endDate: '2036-01-01',
    interest: { kind: 'fixed', rateBps: 750, dueDay: 20, everyMonths: 1 },
    principalMode: 'annuity',
    graceEnd: null,
    shortenOnPrepay: false,
    dayCount: 'skip_first',
    feeFreePerYear: 0,
    minPrepay: 0,
    minPrincipalPerYear: 0,
    paidBy: 'self',
    fundWalletId: null,
    archivedAt: null,
    rates: [],
    fees: [],
    figures: [],
    state: 'active',
    createdAt: today,
    updatedAt: today,
    ...over,
  } as ContractLoanBase;
}

const houseLoan = makeLoan({ id: 'loan-house', name: 'House loan' });
const carLoan = makeLoan({ id: 'loan-car', name: 'Car loan' });

function makeOverview(over: Partial<LoanOverview> = {}): LoanOverview {
  const due = {
    id: 'due-annual',
    date: dueDate,
    kind: 'annual' as const,
    principalRemaining: 100_000_000,
    interestRemaining: 0,
  };
  const input = {
    today,
    outstandingPrincipal: 500_000_000,
    monthlyTarget: 0,
    freshContributions: 0,
  };
  return {
    ...input,
    ...planReadiness({ ...input, holdings: [], obligations: [due] }),
    scheduledEndDate: null,
    totalReserved: 0,
    earnedInterest: 0,
    reservationId: null,
    holdingsByWallet: [],
    returnedSavings: [],
    obligations: [
      {
        id: due.id,
        date: due.date,
        type: 'annual',
        principal: due.principalRemaining,
        interest: 0,
        paidPrincipal: 0,
        paidInterest: 0,
      },
    ],
    needsReview: false,
    futurePrincipalExceedsOutstanding: false,
    ...over,
  };
}

function makeDeposit(over: Partial<TermDepositView> = {}): TermDepositView {
  return {
    id: 'd-1',
    walletId: 'w-sav',
    cashWalletId: null,
    amount: 50_000_000,
    rateBps: 520,
    startDate: '2026-12-01',
    endDate: '2027-05-01',
    note: null,
    loanId: null,
    reservationId: null,
    status: 'active',
    interest: 1_075_616,
    returnAmount: 51_075_616,
    depositTxId: 'tx-dep-1',
    principalTxId: null,
    interestTxId: null,
    closedAt: null,
    ...over,
  };
}

const houseReservation: Reservation = {
  id: 'res-house',
  name: 'Old purpose',
  userId: 'owner',
  revision: 1,
  archivedAt: null,
  createdAt: today,
  updatedAt: today,
};

function reservationsResp(reservations: Reservation[] = []): ReservationsResponse {
  return {
    reservations,
    wallets: [savingWallet, bankWallet].map((w) => ({
      walletId: w.id,
      liquidMinor: w.balance,
      availableMinor: w.balance,
      reservedMinor: 0,
      lockedMinor: 0,
    })),
    lots: [],
  };
}

function mockApi(routes: Parameters<typeof mockUnauthenticatedApi>[0]) {
  return mockUnauthenticatedApi({
    'GET /api/me': {
      user: { id: 'owner', name: 'Owner', consentAt: '2026-01-01' },
      personalArea: true,
    },
    'GET /api/me/personal/wallets': { wallets: [bankWallet, savingWallet] },
    'GET /api/me/personal/reservations': reservationsResp(),
    'GET /api/me/personal/loans': { loans: [houseLoan, carLoan] },
    'GET /api/me/personal/loans/loan-house/readiness': makeOverview(),
    'GET /api/me/personal/loans/loan-car/readiness': makeOverview(),
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/notifications': { settings: { depositReminderDays: 5 } },
    ...routes,
  });
}

function renderSheet(deposit: TermDepositView, extra: Parameters<typeof mockUnauthenticatedApi>[0] = {}) {
  const onClose = vi.fn();
  const api = mockApi(extra);
  renderAt(
    <>
      <Routes>
        <Route
          path="/wallets/:id"
          element={
            <DepositSheet
              deposit={deposit}
              open={true}
              onClose={onClose}
              walletBalance={savingWallet.balance}
            />
          }
        />
        <Route path="/loans/:id" element={<div data-testid="loan-page">Loan detail</div>} />
      </Routes>
      <UndoSnackbarHost />
    </>,
    { route: '/wallets/w-sav', path: '*' },
  );
  return { ...api, onClose };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 26, 10, 0, 0));
  localStorage.clear();
  hideUndo();
  setLang('en');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

describe('DepositSheet — loan link', () => {
  it("shows the loan's name and links to it", async () => {
    const user = userEvent.setup();
    renderSheet(makeDeposit({ loanId: 'loan-house' }));

    const link = await screen.findByTestId('deposit-loan-link');
    expect(link).toHaveTextContent('House loan');
    expect(link).toHaveAttribute('href', '/loans/loan-house');

    await user.click(link);
    expect(await screen.findByTestId('loan-page')).toBeInTheDocument();
  });

  it('shows nothing when the loan is not in the list', async () => {
    renderSheet(makeDeposit({ loanId: 'loan-unknown' }));
    await screen.findByTestId('deposit-sheet');
    expect(screen.queryByTestId('deposit-loan-link')).not.toBeInTheDocument();
    expect(screen.getByTestId('deposit-sheet')).not.toHaveTextContent('loan-unknown');
  });

  it('edits the loan and sends it only when changed', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({ loanId: 'loan-house' });
    const { calls } = renderSheet(dep, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: dep },
    });

    await screen.findByTestId('deposit-loan-link');
    await user.click(screen.getByTestId('deposit-edit'));

    // Edit note only -> PATCH must omit loanId
    await user.type(screen.getByTestId('deposit-edit-note'), 'Bank A');
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    const unchangedPatch = calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>;
    expect(unchangedPatch).not.toHaveProperty('loanId');

    // Now reopen edit and switch loan -> PATCH must send the new loanId
    await user.click(screen.getByTestId('deposit-edit'));
    await user.click(await screen.findByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loan-option-loan-car'));
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(2));
    const changedPatch = calls.filter((c) => c.method === 'PATCH')[1]!.body as Record<string, unknown>;
    expect(changedPatch.loanId).toBe('loan-car');
  });

  it('sends null when removed', async () => {
    const user = userEvent.setup();
    const dep = makeDeposit({ loanId: 'loan-house' });
    const { calls } = renderSheet(dep, {
      'PATCH /api/me/personal/deposits/d-1': { deposit: { ...dep, loanId: null } },
    });

    await screen.findByTestId('deposit-loan-link');
    await user.click(screen.getByTestId('deposit-edit'));
    await user.click(await screen.findByTestId('deposit-loan-remove'));
    await user.click(screen.getByTestId('deposit-edit-save'));

    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    const body = calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>;
    expect(body.loanId).toBeNull();
  });

  it('an ended saving shows the loan but cannot change it', async () => {
    renderSheet(
      makeDeposit({
        loanId: 'loan-house',
        status: 'matured',
        endDate: '2026-12-10',
        principalTxId: 'tx-ret-1',
      }),
    );

    const link = await screen.findByTestId('deposit-loan-link');
    expect(link).toHaveTextContent('House loan');
    expect(screen.queryByTestId('deposit-edit')).not.toBeInTheDocument();
    expect(screen.queryByTestId('deposit-loan-row')).not.toBeInTheDocument();
  });

  it('closing early or deleting says it stops counting', async () => {
    const user = userEvent.setup();
    renderSheet(makeDeposit({ loanId: 'loan-house', status: 'active' }));

    await screen.findByTestId('deposit-loan-link');

    // Close early dialog
    await user.click(screen.getByTestId('deposit-close-early'));
    expect(await screen.findByTestId('deposit-close-body')).toHaveTextContent(
      'It will no longer count as saved for House loan.',
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Delete dialog
    await user.click(screen.getByTestId('deposit-delete'));
    expect(await screen.findByTestId('deposit-delete-body')).toHaveTextContent(
      'It will no longer count as saved for House loan.',
    );
  });

  it('deleting an ended linked saving does not say it stops counting', async () => {
    const user = userEvent.setup();
    renderSheet(
      makeDeposit({
        loanId: 'loan-house',
        status: 'matured',
        endDate: '2026-12-10',
        principalTxId: 'tx-ret-1',
      }),
    );

    await screen.findByTestId('deposit-loan-link');
    await user.click(screen.getByTestId('deposit-delete'));
    const body = await screen.findByTestId('deposit-delete-body');
    expect(body).not.toHaveTextContent('It will no longer count as saved for House loan.');
  });

  it('the old reserve button shows only for a saving that still has a purpose', async () => {
    // 1) Deposit without reservationId -> no reserve button even when reservations loaded
    mockApi({
      'GET /api/me/personal/reservations': reservationsResp([houseReservation]),
    });
    const first = renderAt(
      <DepositSheet
        deposit={makeDeposit({ reservationId: null, loanId: 'loan-house' })}
        open={true}
        onClose={vi.fn()}
        walletBalance={savingWallet.balance}
      />,
      { route: '/wallets/w-sav', path: '/wallets/:id' },
    );
    await screen.findByTestId('deposit-loan-link');
    expect(screen.queryByRole('button', { name: 'Assign deposit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change deposit reservation' })).not.toBeInTheDocument();
    first.unmount();

    // 2) Deposit with reservationId -> shows the old reserve button
    renderSheet(makeDeposit({ reservationId: houseReservation.id }), {
      'GET /api/me/personal/reservations': reservationsResp([houseReservation]),
    });
    expect(
      await screen.findByRole('button', { name: 'Change deposit reservation' }),
    ).toBeInTheDocument();
  });
});

describe('DepositList — loan pill', () => {
  it("shows the loan's name as a pill", async () => {
    mockApi({});
    const linked = makeDeposit({ id: 'd-linked', loanId: 'loan-house' });
    const unknownLoan = makeDeposit({ id: 'd-unknown', loanId: 'loan-missing', endDate: '2027-06-01' });

    renderAt(
      <DepositList
        walletId="w-sav"
        deposits={[linked, unknownLoan]}
        onOpen={vi.fn()}
      />,
      { route: '/wallets/w-sav', path: '/wallets/:id' },
    );

    const linkedRow = await screen.findByTestId('deposit-row-d-linked');
    await waitFor(() =>
      expect(within(linkedRow).getByTestId('deposit-loan-pill')).toHaveTextContent('House loan'),
    );

    const unknownRow = screen.getByTestId('deposit-row-d-unknown');
    expect(within(unknownRow).queryByTestId('deposit-loan-pill')).not.toBeInTheDocument();
    expect(unknownRow).not.toHaveTextContent('loan-missing');
  });
});
