import { chooseDepositTerm } from './chooseDepositTerm';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  ContractLoanBase,
  TermDepositView,
  TripView,
  WalletDetailView,
} from '@cc/core';
import type { LoanSavingsPlan } from '@cc/core-loans';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { mockApi } from '../../test/render';
import { finishAmount } from '../../test/entry';
import { EntryPage } from '../EntryPage';

const today = '2026-12-28';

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

function makeSavingWallet(balance = 200_000_000): WalletDetailView {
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
    entryCount: 0,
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

function makeLoan(id: string, name: string, over: Partial<ContractLoanBase> = {}): ContractLoanBase {
  return {
    id,
    name,
    lender: 'Bank',
    principal: 500_000_000,
    totalDisbursed: 500_000_000,
    startDate: '2026-01-01',
    endDate: '2036-01-01',
    interest: { kind: 'fixed', rateBps: 750, dueDay: 15, everyMonths: 1 },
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

const houseLoan = makeLoan('loan-h', 'House loan');
const carLoan = makeLoan('loan-c', 'Car loan');

function makeD1Plan(): LoanSavingsPlan {
  return {
    today,
    loans: [
      {
        id: 'loan-h',
        name: 'House loan',
        outstandingPrincipal: 500_000_000,
        bills: [{ id: 'b-h', date: '2027-07-15', amount: 60_000_000 }],
      },
      {
        id: 'loan-c',
        name: 'Car loan',
        outstandingPrincipal: 300_000_000,
        bills: [{ id: 'b-c', date: '2027-09-01', amount: 85_000_000 }],
      },
    ],
    savings: [],
    returned: [],
  };
}

function makeEndedDeposit(over: Partial<TermDepositView> = {}): TermDepositView {
  return {
    id: 'dep-ended',
    walletId: 'w-sav',
    cashWalletId: null,
    amount: 100_000_000,
    rateBps: 520,
    startDate: '2026-06-28',
    endDate: '2026-12-28',
    note: null,
    loanId: 'loan-h',
    status: 'matured',
    interest: 2_600_000,
    returnAmount: 102_600_000,
    depositTxId: 'tx-dep-1',
    principalTxId: 'tx-ret-1',
    interestTxId: 'tx-int-1',
    closedAt: null,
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

function setupRoutes(opts: {
  savingBalance?: number;
  loans?: ContractLoanBase[];
  plan?: LoanSavingsPlan;
  deposits?: TermDepositView[];
  extra?: Record<string, unknown>;
} = {}) {
  const savingWallet = makeSavingWallet(opts.savingBalance ?? 200_000_000);
  return mockApi({
    'GET /api/me': { user: { id: 'owner', name: 'Owner', consentAt: today }, personalArea: true },
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets: [everydayWallet, savingWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    'GET /api/me/personal/loans': { loans: opts.loans ?? [houseLoan, carLoan] },
    'GET /api/me/personal/loan-savings': opts.plan ?? makeD1Plan(),
    'GET /api/me/personal/deposits': { deposits: opts.deposits ?? [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/tags': { tags: [] },
    'POST /api/me/personal/deposits': { deposit: { id: 'dep-new' } },
    ...(opts.extra ?? {}),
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
  return calls
    .filter((c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/deposits'))
    .map((c) => c.body as Record<string, unknown>);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 28, 10, 0, 0));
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

describe('EntryPage — saving for several loans', () => {
  it('sends neither loanId nor loans when no loan is chosen', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');

    await finishAmount(user, '50000000');
    await screen.findByTestId('deposit-loan-row');
    await user.type(screen.getByTestId('deposit-rate'), '5.2');
    await chooseDepositTerm(user, 6);
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    const body = depositPosts(calls)[0]!;
    expect(body).toEqual({
      walletId: 'w-sav',
      amount: 50_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      requestId: expect.any(String),
    });
    expect(body).not.toHaveProperty('loanId');
    expect(body).not.toHaveProperty('loans');
  });

  it('sends exact POST body for one loan (including via saveFor)', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav&saveFor=loan-h');

    await finishAmount(user, '50000000');
    await waitFor(() => expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('House loan'));
    await user.type(screen.getByTestId('deposit-rate'), '5.2');
    await chooseDepositTerm(user, 6);
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]).toEqual({
      walletId: 'w-sav',
      amount: 50_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      loanId: 'loan-h',
      loans: [{ loanId: 'loan-h' }],
      requestId: expect.any(String),
    });
  });

  it('sends exact POST body for automatic shared loans and remembers deposit settings', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    const first = renderEntryPage('/entries/new?type=expense&wallet=w-sav');

    await finishAmount(user, '100000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5.2');
    await chooseDepositTerm(user, 6);

    await user.click(screen.getByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loan-option-loan-h'));
    await user.click(screen.getByTestId('deposit-loan-option-loan-c'));
    await user.click(screen.getByTestId('deposit-loans-done'));

    expect(await screen.findByTestId('deposit-loans-share-loan-h')).toHaveTextContent('60.000.000₫');
    expect(screen.getByTestId('deposit-loans-share-loan-c')).toHaveTextContent('40.000.000₫');

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]).toEqual({
      walletId: 'w-sav',
      amount: 100_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      loanId: 'loan-h',
      loans: [{ loanId: 'loan-h' }, { loanId: 'loan-c' }],
      requestId: expect.any(String),
    });
    expect(await screen.findByTestId('trips-route')).toBeInTheDocument();
    first.unmount();

    // Next deposit still remembers rate and term, without carrying over loans
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '30000000');
    expect(await screen.findByTestId('deposit-rate')).toHaveValue('5.2');
    expect(screen.getByTestId('deposit-term-select')).toHaveTextContent('6 months');
    expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('None');
  });

  it('sends exact POST body for typed shared loans', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');

    await finishAmount(user, '100000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5.2');
    await chooseDepositTerm(user, 6);

    await user.click(screen.getByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loan-option-loan-h'));
    await user.click(screen.getByTestId('deposit-loan-option-loan-c'));
    await user.click(await screen.findByTestId('deposit-loans-mode-typed'));

    const houseInput = await screen.findByTestId('deposit-loans-amount-loan-h');
    const carInput = screen.getByTestId('deposit-loans-amount-loan-c');
    await user.clear(houseInput);
    await user.type(houseInput, '30000000');
    await user.clear(carInput);
    await user.type(carInput, '70000000');
    await user.click(screen.getByTestId('deposit-loans-done'));

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]).toEqual({
      walletId: 'w-sav',
      amount: 100_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      loanId: 'loan-h',
      loans: [
        { loanId: 'loan-h', amount: 30_000_000 },
        { loanId: 'loan-c', amount: 70_000_000 },
      ],
      requestId: expect.any(String),
    });
  });

  it('shows mismatch and disables Save with aria-describedby when amount changes after typing', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');

    await finishAmount(user, '100000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5.2');
    await chooseDepositTerm(user, 6);

    // Choose typed 30M + 70M
    await user.click(screen.getByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loan-option-loan-h'));
    await user.click(screen.getByTestId('deposit-loan-option-loan-c'));
    await user.click(await screen.findByTestId('deposit-loans-mode-typed'));
    const houseInput = await screen.findByTestId('deposit-loans-amount-loan-h');
    const carInput = screen.getByTestId('deposit-loans-amount-loan-c');
    await user.clear(houseInput);
    await user.type(houseInput, '30000000');
    await user.clear(carInput);
    await user.type(carInput, '70000000');
    await user.click(screen.getByTestId('deposit-loans-done'));
    expect(screen.getByTestId('entry-save-btn')).toBeEnabled();

    // Change amount from 100,000,000 to 120,000,000
    await user.click(screen.getByTestId('amount-display'));
    for (let i = 0; i < 8; i++) {
      await user.click(screen.getByTestId('key-back'));
    }
    await user.click(screen.getByTestId('key-2'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-000'));
    await user.click(screen.getByTestId('key-000'));
    await user.click(screen.getByTestId('key-done'));

    const mismatch = await screen.findByTestId('deposit-loans-mismatch');
    expect(mismatch).toHaveTextContent(
      'You divided 100.000.000₫, but the saving is 120.000.000₫. Divide it again before saving.',
    );
    expect(mismatch.id).not.toBe('');

    const saveBtn = screen.getByTestId('entry-save-btn');
    expect(saveBtn).toBeDisabled();
    expect(saveBtn).toHaveAttribute('aria-describedby', mismatch.id);

    // Clicking "Divide again" opens the picker to fix the split
    await user.click(within(mismatch).getByRole('button', { name: 'Divide again' }));
    const carReinput = await screen.findByTestId('deposit-loans-amount-loan-c');
    await user.clear(carReinput);
    await user.type(carReinput, '90000000');
    await user.click(screen.getByTestId('deposit-loans-done'));

    expect(screen.queryByTestId('deposit-loans-mismatch')).not.toBeInTheDocument();
    expect(saveBtn).toBeEnabled();

    await user.click(saveBtn);
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]).toEqual({
      walletId: 'w-sav',
      amount: 120_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      loanId: 'loan-h',
      loans: [
        { loanId: 'loan-h', amount: 30_000_000 },
        { loanId: 'loan-c', amount: 90_000_000 },
      ],
      requestId: expect.any(String),
    });
  });

  it('clears multiple chosen loans when switching to a non-saving wallet', async () => {
    const user = userEvent.setup();
    const { calls } = setupRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');

    await finishAmount(user, '100000000');
    await user.click(await screen.findByTestId('deposit-loan-row'));
    await user.click(await screen.findByTestId('deposit-loan-option-loan-h'));
    await user.click(screen.getByTestId('deposit-loan-option-loan-c'));
    await user.click(screen.getByTestId('deposit-loans-done'));
    expect(await screen.findByTestId('deposit-loans-card')).toHaveTextContent('Saving for 2 loans');

    // Switch to everyday wallet
    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-bank'));
    await waitFor(() => expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Expense'));

    // Switch back to saving wallet: loans were cleared
    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-sav'));
    expect(await screen.findByTestId('deposit-loan-row')).toHaveTextContent('None');

    await user.type(screen.getByTestId('deposit-rate'), '5.2');
    await chooseDepositTerm(user, 6);
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]).not.toHaveProperty('loanId');
    expect(depositPosts(calls)[0]).not.toHaveProperty('loans');
  });

  it('save again drops a settled loan for an automatic shared saving', async () => {
    const user = userEvent.setup();
    const settledHouse = makeLoan('loan-h', 'House loan', {
      archivedAt: '2026-12-20T00:00:00.000Z',
    });
    const ended = makeEndedDeposit({
      loanId: 'loan-h',
      loanLinks: [
        { loanId: 'loan-h', typedAmount: null, finalAmount: 60_000_000 },
        { loanId: 'loan-c', typedAmount: null, finalAmount: 40_000_000 },
      ],
    });
    const { calls } = setupRoutes({
      loans: [settledHouse, carLoan],
      deposits: [ended],
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-sav&saveAgain=dep-ended');

    await waitFor(() => expect(screen.getByTestId('deposit-rate')).toHaveValue('5.2'));
    expect(screen.getByTestId('amount-display')).toHaveTextContent('102.600.000');
    await waitFor(() => expect(screen.getByTestId('deposit-loan-row')).toHaveTextContent('Car loan'));

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]).toEqual({
      walletId: 'w-sav',
      amount: 102_600_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      loanId: 'loan-c',
      loans: [{ loanId: 'loan-c' }],
      requestId: expect.any(String),
    });
  });

  it('save again scales typed shares to the filled-in amount after one loan is settled', async () => {
    const user = userEvent.setup();
    const settledExtra = makeLoan('loan-x', 'Extra loan', {
      archivedAt: '2026-12-20T00:00:00.000Z',
    });
    const ended = makeEndedDeposit({
      loanId: 'loan-h',
      returnAmount: 102_600_000,
      loanLinks: [
        { loanId: 'loan-h', typedAmount: 50_000_000, finalAmount: 50_000_000 },
        { loanId: 'loan-x', typedAmount: 30_000_000, finalAmount: 30_000_000 },
        { loanId: 'loan-c', typedAmount: 20_000_000, finalAmount: 20_000_000 },
      ],
    });
    // Wallet holds 70M, so save again fills 70M and splits 50M / 20M across H and C.
    const { calls } = setupRoutes({
      savingBalance: 70_000_000,
      loans: [houseLoan, settledExtra, carLoan],
      deposits: [ended],
    });

    renderEntryPage('/entries/new?type=expense&wallet=w-sav&saveAgain=dep-ended');

    await waitFor(() => expect(screen.getByTestId('deposit-rate')).toHaveValue('5.2'));
    expect(screen.getByTestId('amount-display')).toHaveTextContent('70.000.000');
    expect(await screen.findByTestId('deposit-loans-card')).toHaveTextContent('Saving for 2 loans');
    expect(await screen.findByTestId('deposit-loans-share-loan-h')).toHaveTextContent('50.000.000₫');
    expect(screen.getByTestId('deposit-loans-share-loan-c')).toHaveTextContent('20.000.000₫');
    expect(screen.queryByTestId('deposit-loans-mismatch')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]).toEqual({
      walletId: 'w-sav',
      amount: 70_000_000,
      rateBps: 520,
      startDate: '2026-12-28',
      endDate: '2027-06-28',
      loanId: 'loan-h',
      loans: [
        { loanId: 'loan-h', amount: 50_000_000 },
        { loanId: 'loan-c', amount: 20_000_000 },
      ],
      requestId: expect.any(String),
    });
  });
});
