import { chooseDepositTerm } from './chooseDepositTerm';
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
  TripView,
  WalletDetailView,
} from '@cc/core';
import { planReadiness, type LoanSavingsPlan } from '@cc/core-loans';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { finishAmount } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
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

const savingWallet: WalletDetailView = {
  id: 'w-sav',
  name: 'Savings',
  currency: 'VND',
  balance: 100_000_000,
  isDefault: false,
  kind: 'saving',
  startAmount: 100_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 100_000_000,
  icon: null,
  sortOrder: 1,
  archived: false,
  entryCount: 0,
};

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

function makePlan(): LoanSavingsPlan {
  return {
    today,
    loans: [{
      id: 'loan-house',
      name: 'House loan',
      outstandingPrincipal: 500_000_000,
      bills: [{ id: 'due-annual', date: dueDate, amount: 100_000_000 }],
    }],
    savings: [],
    returned: [],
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

function setupRoutes(extra: Record<string, unknown> = {}) {
  return mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: today }, personalArea: true },
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets: [everydayWallet, savingWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    'GET /api/me/personal/loans': { loans: [makeLoan()] },
    'GET /api/me/personal/loans/loan-house/readiness': makeOverview(),
    'GET /api/me/personal/loans/loan-house/history': {
      revision: 8,
      principal: 500_000_000,
      anchors: [
        {
          id: 'opening',
          date: '2026-01-01',
          principal: 500_000_000,
          kind: 'opening',
          supersedesAnchorId: null,
          reversedAt: null,
        },
      ],
      draws: [],
      payments: [],
    },
    'GET /api/me/personal/loan-savings': makePlan(),
    'GET /api/me/personal/budgets': { budgets: [] },
    'POST /api/me/personal/deposits': { deposit: { id: 'dep-1' } },
    'POST /api/me/personal/transactions': { entries: [] },
    ...extra,
  } as Parameters<typeof mockApi>[0]);
}

function renderEntryPage(route: string) {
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
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

function depositPosts(calls: { method: string; path: string; body?: unknown }[]) {
  return calls.filter((c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/deposits'));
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

describe('EntryPage — save for a loan', () => {
  it('selects House loan below the amount, warns on a long term, and saves the shorter term', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '10000000');
    const picker = await screen.findByTestId('deposit-loan-row');
    expect(picker).toBeVisible();
    expect(picker.compareDocumentPosition(screen.getByTestId('deposit-rate')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    picker.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('House loan');
    await user.type(screen.getByTestId('deposit-rate'), '5.2');
    await chooseDepositTerm(user, 12);
    expect(await screen.findByTestId('deposit-loan-warning')).toHaveTextContent('20/06/2027');
    expect(screen.getByTestId('entry-save-btn')).toBeEnabled();
    await chooseDepositTerm(user, 6);
    expect(screen.queryByTestId('deposit-loan-warning')).toBeNull();
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({
      method: 'POST', path: '/api/me/personal/deposits',
      body: expect.objectContaining({ amount: 10_000_000, loanId: 'loan-house', endDate: '2027-06-20' }),
    })));
  });

  it('sends the chosen loan', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');

    const loanRow = await screen.findByTestId('deposit-loan-row');
    await user.click(loanRow);
    await waitFor(() => expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('House loan'));

    await user.type(screen.getByTestId('deposit-rate'), '5.2');
    await chooseDepositTerm(user, 6);
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    const body = depositPosts(calls)[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({
      walletId: 'w-sav',
      amount: 50_000_000,
      loanId: 'loan-house',
    });
    expect(body).not.toHaveProperty('reservationId');
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/transactions'))).toBe(false);
  });

  it('sends no loanId when none is chosen', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '30000000');

    await screen.findByTestId('deposit-loan-row');
    await user.type(screen.getByTestId('deposit-rate'), '5');
    await chooseDepositTerm(user, 3);
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    const body = depositPosts(calls)[0]!.body as Record<string, unknown>;
    expect(body).toMatchObject({ amount: 30_000_000 });
    expect(body).not.toHaveProperty('fundingLots');
    expect(body).not.toHaveProperty('loanId');
    expect(body).not.toHaveProperty('reservationId');
  });

  it('shows the loan row instead of Reserve for', async () => {
    const user = userEvent.setup();
    setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav&saveFor=loan-house');
    await finishAmount(user, '50000000');

    const loanRow = await screen.findByTestId('deposit-loan-row');
    expect(loanRow).toHaveTextContent('House loan');
    expect(screen.queryByTestId('reservation-picker')).not.toBeInTheDocument();
    expect(screen.queryByTestId('entry-loan-row')).not.toBeInTheDocument();
    expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Deposit');
  });

  it('changing to a wallet that is not a saving wallet drops the loan', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav&saveFor=loan-house');
    await finishAmount(user, '50000000');

    await waitFor(() => expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('House loan'));

    // Switch to everyday wallet
    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-bank'));
    await waitFor(() => expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Expense'));
    expect(screen.queryByTestId('deposit-loan-row')).not.toBeInTheDocument();
    expect(screen.getByTestId('entry-loan-row')).toHaveTextContent('None');
    expect(screen.getByTestId('entry-loan-row')).not.toHaveTextContent('House loan');

    // Switch back to saving wallet: the chosen loan was dropped
    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-sav'));
    const rowBack = await screen.findByTestId('deposit-loan-row');
    expect(rowBack).toHaveTextContent('None');

    await user.type(screen.getByTestId('deposit-rate'), '5');
    await chooseDepositTerm(user, 3);
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]!.body).not.toHaveProperty('loanId');
  });

  it('the loan payment tab is unchanged', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?loanId=loan-house&dueId=due-annual&part=principal&wallet=w-sav');

    expect(await screen.findByTestId('entry-loan-row')).toHaveTextContent('House loan');
    expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Expense');
    expect(screen.queryByTestId('deposit-loan-row')).not.toBeInTheDocument();

    // Switching to another tab and back to Deposit does not copy loanId into depositLoanId
    await user.click(screen.getByTestId('entry-tab-income'));
    await user.click(screen.getByTestId('entry-tab-expense'));
    const depositRow = await screen.findByTestId('deposit-loan-row');
    expect(depositRow).toHaveTextContent('None');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});
