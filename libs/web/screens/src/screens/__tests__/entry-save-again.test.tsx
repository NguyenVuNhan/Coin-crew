import type { JSX } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  ContractLoanBase,
  LoanOverview,
  TermDepositView,
  TripView,
  WalletDetailView,
} from '@cc/core';
import type { ReservationsResponse } from '@cc/core-loans';
import { planReadiness } from '@cc/core-loans';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { DepositSheet } from '@cc/web-loans/components/DepositSheet';
import { LoanScreen } from '@cc/web-loans/screens/LoanScreen';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { mockApi } from '../../test/render';
import { EntryPage } from '../EntryPage';

const today = '2026-12-20';
const dueDate = '2027-06-20';

const everydayWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Bank',
  currency: 'VND',
  balance: 200_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 200_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 200_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

function makeSavingWallet(balance = 150_000_000): WalletDetailView {
  return {
    id: 'w-sav',
    name: 'Savings',
    currency: 'VND',
    balance,
    isDefault: false,
    kind: 'saving',
    startAmount: balance,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: balance,
    icon: null,
    sortOrder: 1,
    archived: false,
    entryCount: 1,
  };
}

const foodCat: CategoryView = {
  id: 'cat-food',
  type: 'expense',
  name: 'Banking',
  icon: 'house',
  parentId: null,
  sortOrder: 0,
  hidden: false,
  systemKey: 'food',
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat],
  recentIds: ['cat-food'],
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
    reservationId: null,
    archivedAt: null,
    rates: [],
    fees: [],
    figures: [],
    state: { principalLeft: 500_000_000, interestAccrued: 0 },
    createdAt: today,
    updatedAt: today,
    ...over,
  } as unknown as ContractLoanBase;
}

function makeDeposit(over: Partial<TermDepositView> = {}): TermDepositView {
  return {
    id: 'dep-ended',
    walletId: 'w-sav',
    cashWalletId: null,
    amount: 100_000_000,
    rateBps: 520,
    startDate: '2026-06-10',
    endDate: '2026-12-10',
    note: null,
    loanId: 'loan-house',
    reservationId: null,
    status: 'matured',
    interest: 3_000_000,
    returnAmount: 103_000_000,
    depositTxId: 'tx-dep-1',
    principalTxId: 'tx-ret-1',
    interestTxId: 'tx-int-1',
    closedAt: null,
    ...over,
  };
}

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
    monthlyTarget: 40_000_000,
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

function directTripView(): TripView {
  return {
    trip: {
      id: 't-led',
      name: 'Quick expenses',
      currency: 'VND',
      fewestTransfers: true,
      archived: false,
      version: 1,
      total: 0,
      preset: 'direct',
    },
    me: { kind: 'member', participantId: 'led-o', participantPending: false, isOrganiser: true },
    people: [{ id: 'led-o', name: 'An', status: 'active', isMember: true, bank: 'none' }],
    balances: { 'led-o': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function makeReservations(savingWallet: WalletDetailView): ReservationsResponse {
  return {
    reservations: [],
    lots: [],
    wallets: [
      {
        walletId: savingWallet.id,
        liquidMinor: savingWallet.balance,
        availableMinor: savingWallet.balance,
        reservedMinor: 0,
        lockedMinor: 0,
      },
      {
        walletId: everydayWallet.id,
        liquidMinor: everydayWallet.balance,
        availableMinor: everydayWallet.balance,
        reservedMinor: 0,
        lockedMinor: 0,
      },
    ],
  };
}

function setupRoutes(opts: {
  savingBalance?: number;
  deposits?: TermDepositView[];
  loans?: ContractLoanBase[];
  extra?: Record<string, unknown>;
} = {}) {
  const savingWallet = makeSavingWallet(opts.savingBalance ?? 150_000_000);
  const deposits = opts.deposits ?? [makeDeposit()];
  const loans = opts.loans ?? [makeLoan()];
  return mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: today }, personalArea: true },
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets: [everydayWallet, savingWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    'GET /api/me/personal/reservations': makeReservations(savingWallet),
    'GET /api/me/personal/loans': { loans },
    'GET /api/me/personal/loans/loan-house': { loan: loans[0] ?? makeLoan() },
    'GET /api/me/personal/loans/loan-house/readiness': makeOverview(),
    'GET /api/me/personal/loans/loan-house/history': {
      principal: 500_000_000,
      revision: 1,
      needsReview: false,
      anchors: [],
      draws: [],
      payments: [],
    },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/notifications': { settings: { depositReminderDays: 5 } },
    'GET /api/me/personal/deposits': { deposits },
    'POST /api/me/personal/deposits': { deposit: { id: 'dep-new' } },
    ...(opts.extra ?? {}),
  } as Parameters<typeof mockApi>[0]);
}

function renderWithRouter(route: string, element: JSX.Element, path: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/trips', route]} initialIndex={1}>
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path={path} element={element} />
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 10, 0, 0));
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

describe('Save again', () => {
  it('an ended saving offers Save again and an active one does not', async () => {
    const user = userEvent.setup();
    setupRoutes();

    // Matured saving offers Save again in sheet
    const ended = makeDeposit({ id: 'dep-matured', status: 'matured' });
    const first = renderWithRouter(
      '/wallets/w-sav',
      <DepositSheet deposit={ended} open={true} onClose={vi.fn()} walletBalance={150_000_000} />,
      '/wallets/:id',
    );
    const btn = await screen.findByRole('link', { name: 'Save again' });
    expect(btn).toHaveAttribute('href', '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-matured');
    expect(btn).toHaveClass('fsl-button--secondary');
    first.unmount();

    // Closed early saving also offers Save again
    const closed = makeDeposit({ id: 'dep-closed', status: 'closed_early' });
    const second = renderWithRouter(
      '/wallets/w-sav',
      <DepositSheet deposit={closed} open={true} onClose={vi.fn()} walletBalance={150_000_000} />,
      '/wallets/:id',
    );
    const closedBtn = await screen.findByRole('link', { name: 'Save again' });
    expect(closedBtn).toHaveAttribute('href', '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-closed');
    second.unmount();

    // Active saving does not offer Save again
    const active = makeDeposit({
      id: 'dep-active',
      status: 'active',
      endDate: '2027-06-10',
      principalTxId: null,
      interestTxId: null,
    });
    const third = renderWithRouter(
      '/wallets/w-sav',
      <DepositSheet deposit={active} open={true} onClose={vi.fn()} walletBalance={150_000_000} />,
      '/wallets/:id',
    );
    await screen.findByTestId('deposit-sheet');
    expect(screen.queryByRole('link', { name: 'Save again' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save again' })).not.toBeInTheDocument();
    third.unmount();

    // Loan page returned line also offers Save again beside the text
    setupRoutes({
      extra: {
        'GET /api/me/personal/loans/loan-house/readiness': {
          ...makeOverview({
            returnedSavings: [
              {
                depositId: 'dep-ended',
                walletId: 'w-sav',
                walletName: 'Savings',
                amount: 103_000_000,
                returnedOn: '2026-12-10',
              },
            ],
          }),
          surplusSnapshotVersion: 1,
        },
      },
    });
    renderWithRouter(
      '/loans/loan-house',
      <LoanScreen />,
      '/loans/:id',
    );
    const loanSaveAgain = await screen.findByRole('link', { name: 'Save again' });
    expect(loanSaveAgain).toHaveAttribute('href', '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-ended');
    expect(loanSaveAgain).toHaveClass('fsl-button--secondary');

    // Clicking it opens the prefilled EntryPage
    await user.click(loanSaveAgain);
    await waitFor(() => expect(screen.getByTestId('deposit-rate')).toHaveValue('5.2'));
  });

  it('fills in amount, rate, term and loan', async () => {
    const requestedUrls: string[] = [];
    setupRoutes();
    const prevFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrls.push(String(input));
      return prevFetch(input, init);
    });
    renderWithRouter(
      '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-ended',
      <EntryPage />,
      '/entries/new',
    );

    await waitFor(() => expect(screen.getByTestId('deposit-rate')).toHaveValue('5.2'));
    expect(screen.getByTestId('amount-display')).toHaveTextContent('103.000.000');
    expect(screen.getByTestId('deposit-start-date')).toHaveTextContent('Today');
    expect(screen.getByTestId('deposit-term-6')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('deposit-end-date')).toHaveTextContent('20/06/2027');
    await waitFor(() => expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('House loan'));

    expect(
      requestedUrls.some(
        (u) =>
          u.includes('/api/me/personal/deposits') &&
          u.includes('status=all') &&
          u.includes('walletId=w-sav'),
      ),
    ).toBe(true);
  });

  it('never fills in more than the wallet holds', async () => {
    setupRoutes({ savingBalance: 60_000_000 });
    renderWithRouter(
      '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-ended',
      <EntryPage />,
      '/entries/new',
    );

    await waitFor(() => expect(screen.getByTestId('deposit-rate')).toHaveValue('5.2'));
    expect(screen.getByTestId('amount-display')).toHaveTextContent('60.000.000');
    expect(screen.getByTestId('entry-save-btn')).toBeEnabled();
  });

  it('starts today with the same number of months, or days', async () => {
    // 45 days (not a whole number of months): 2026-11-01 -> 2026-12-16
    const daysDep = makeDeposit({
      id: 'dep-days',
      startDate: '2026-11-01',
      endDate: '2026-12-16',
    });
    setupRoutes({ deposits: [daysDep] });
    renderWithRouter(
      '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-days',
      <EntryPage />,
      '/entries/new',
    );

    await waitFor(() => expect(screen.getByTestId('deposit-rate')).toHaveValue('5.2'));
    expect(screen.getByTestId('deposit-start-date')).toHaveTextContent('Today');
    // 2026-12-20 + 45 days = 2027-02-03
    expect(screen.getByTestId('deposit-end-date')).toHaveTextContent('03/02/2027');
    expect(screen.getByTestId('deposit-term-1')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('deposit-term-3')).toHaveAttribute('aria-pressed', 'false');
  });

  it('leaves out a settled loan', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes({
      loans: [makeLoan({ id: 'loan-house', name: 'House loan', archivedAt: '2026-12-15T00:00:00.000Z' })],
    });
    renderWithRouter(
      '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-ended',
      <EntryPage />,
      '/entries/new',
    );

    await waitFor(() => expect(screen.getByTestId('deposit-rate')).toHaveValue('5.2'));
    expect(screen.getByTestId('amount-display')).toHaveTextContent('103.000.000');
    expect(screen.queryByTestId('deposit-loan-row')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/deposits'))).toHaveLength(1),
    );
    const body = calls.find((c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/deposits'))!
      .body as Record<string, unknown>;
    expect(body).not.toHaveProperty('loanId');
  });

  it('an unknown saving opens an empty form', async () => {
    setupRoutes({ deposits: [] });
    renderWithRouter(
      '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-missing',
      <EntryPage />,
      '/entries/new',
    );

    expect(await screen.findByTestId('deposit-rate')).toHaveValue('');
    expect(screen.getByTestId('amount-display')).not.toHaveTextContent(/[1-9]/);
    expect(screen.getByTestId('deposit-end-date')).toHaveTextContent('or pick a date');
    expect(await screen.findByTestId('deposit-loan-row')).toHaveTextContent('None');
  });

  it('changes nothing until Save is tapped', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderWithRouter(
      '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-ended',
      <EntryPage />,
      '/entries/new',
    );

    await waitFor(() => expect(screen.getByTestId('deposit-rate')).toHaveValue('5.2'));
    expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('House loan');
    expect(calls.some((c) => c.method !== 'GET')).toBe(false);

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/deposits'))).toHaveLength(1),
    );
    const post = calls.find((c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/deposits'))!;
    expect(post.body).toMatchObject({
      walletId: 'w-sav',
      amount: 103_000_000,
      rateBps: 520,
      startDate: '2026-12-20',
      endDate: '2027-06-20',
      loanId: 'loan-house',
    });
  });

  it('does not overwrite fields the user already changed', async () => {
    const user = userEvent.setup();
    let resolveDeposits!: (res: Response) => void;
    const delayedDeposits = new Promise<Response>((resolve) => {
      resolveDeposits = resolve;
    });

    const savingWallet = makeSavingWallet(150_000_000);
    const origFetch = mockApi({
      'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: today }, personalArea: true },
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, savingWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
      'GET /api/me/personal/reservations': makeReservations(savingWallet),
      'GET /api/me/personal/loans': { loans: [makeLoan()] },
      'GET /api/me/personal/loans/loan-house/readiness': makeOverview(),
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/tags': { tags: [] },
    } as Parameters<typeof mockApi>[0]);
    void origFetch;
    const prevFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/me/personal/deposits')) return delayedDeposits;
      return prevFetch(input, init);
    });

    renderWithRouter(
      '/entries/new?type=expense&wallet=w-sav&saveAgain=dep-ended',
      <EntryPage />,
      '/entries/new',
    );

    const rateInput = await screen.findByTestId('deposit-rate');
    await user.type(rateInput, '6.5');

    resolveDeposits(
      new Response(JSON.stringify({ deposits: [makeDeposit()] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await waitFor(() => expect(screen.getByTestId('amount-display')).toHaveTextContent('103.000.000'));
    expect(screen.getByTestId('deposit-rate')).toHaveValue('6.5');
  });
});
