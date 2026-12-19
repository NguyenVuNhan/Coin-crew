import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  ContractLoanBase,
  ContractLoanPartDefaultsResponse,
  ContractLoanView,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { finishAmount } from '../../test/entry';
import { NavHistoryProvider } from '../../lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '../../components/UndoSnackbarHost';
import { holdDateTime, releaseHeldDateTime } from '../entry/heldDate';
import { EntryPage } from '../EntryPage';

const MOCK_TODAY = '2026-12-19';

vi.mock('@cc/web-util/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-util/localDate')>();
  return {
    ...actual,
    todayLocal: (now?: Date) => (now ? actual.todayLocal(now) : MOCK_TODAY),
    currentMonthLocal: () => MOCK_TODAY.slice(0, 7),
  };
});

let mockedGuessedCategoryId: string | null = null;

vi.mock('../../components/quickShare/useCategoryGuess', () => ({
  useCategoryGuess: () => mockedGuessedCategoryId,
}));

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Techcombank',
  currency: 'VND',
  balance: 100_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 100_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 100_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

const houseFundWallet: WalletDetailView = {
  ...bankWallet,
  id: 'w-house',
  name: 'Quỹ nhà',
  isDefault: false,
  sortOrder: 1,
};

const foodCat: CategoryView = {
  id: 'cat-food',
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const coffeeCat: CategoryView = {
  id: 'cat-coffee',
  type: 'expense',
  name: 'Cà phê',
  icon: 'coffee',
  parentId: null,
  sortOrder: 1,
  hidden: false,
};

const transportCat: CategoryView = {
  id: 'cat-transport',
  type: 'expense',
  name: 'Đi lại',
  icon: 'car',
  parentId: null,
  sortOrder: 2,
  hidden: false,
};

const shoppingCat: CategoryView = {
  id: 'cat-shopping',
  type: 'expense',
  name: 'Mua sắm',
  icon: 'shopping-bag',
  parentId: null,
  sortOrder: 3,
  hidden: false,
};

const houseCat: CategoryView = {
  id: 'cat-house',
  type: 'expense',
  name: 'Trả nợ nhà',
  icon: 'home',
  parentId: null,
  sortOrder: 4,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, coffeeCat, transportCat, shoppingCat, houseCat],
  recentIds: ['cat-food', 'cat-coffee', 'cat-transport', 'cat-shopping'],
};

const sampleLoan: ContractLoanBase = {
  id: 'loan-main',
  name: 'Techcombank – HĐ chính',
  lender: 'Techcombank',
  principal: 100_000_000,
  totalDisbursed: 100_000_000,
  startDate: '2025-01-15',
  endDate: '2030-01-15',
  interest: { kind: 'monthly', day: 15 },
  principalMode: 'free',
  graceEnd: null,
  shortenOnPrepay: false,
  dayCount: 'skip_first',
  feeFreePerYear: 0,
  minPrepay: 0,
  minPrincipalPerYear: 0,
  paidBy: 'owner',
  fundWalletId: 'w-house',
  archivedAt: null,
  rates: [
    {
      id: 'rate-1',
      fromDate: '2025-01-15',
      partAMicro: 7_000_000,
      partBMicro: 2_500_000,
    },
  ],
  fees: [],
  figures: [],
  state: {
    principalLeft: 80_000_000,
    interestAccrued: 1_200_000,
    interestOverdue: 0,
    lastInterestDate: '2026-11-15',
    nextInterestDate: '2026-12-15',
    nextInterestEstimate: 1_200_000,
    figureDiff: null,
    paidOff: false,
  },
  createdAt: '2025-01-15T00:00:00Z',
  updatedAt: '2026-11-15T00:00:00Z',
};

const sampleLoanView: ContractLoanView = {
  ...sampleLoan,
  upcoming: [],
  disbursements: [],
  schedule: [],
  payments: [],
  endLump: null,
};

const samplePartDefaults: ContractLoanPartDefaultsResponse = {
  contractTagId: null,
  principal: {
    categoryId: 'cat-house',
    excludeFromReports: true,
    tags: ['#HĐ-chính', '#Gốc'],
  },
  interest: {
    categoryId: 'cat-house',
    excludeFromReports: false,
    tags: ['#HĐ-chính', '#Lãi'],
  },
  fee: {
    categoryId: null,
    excludeFromReports: false,
    tags: ['#HĐ-chính', '#Phí'],
  },
};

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
    me: {
      kind: 'member',
      participantId: 'led-o',
      participantPending: false,
      isOrganiser: true,
    },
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

function setupApi(overrides: Record<string, unknown> = {}) {
  return mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    'GET /api/me/personal/wallets': { wallets: [bankWallet, houseFundWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/loans': { loans: [sampleLoan] },
    'GET /api/me/personal/loans/loan-main': { loan: sampleLoanView },
    'GET /api/me/personal/loans/loan-main/part-defaults': samplePartDefaults,
    'POST /api/me/personal/loans/loan-main/payments': () =>
      Response.json(
        {
          payment: {
            id: 'pay-1',
            loanId: 'loan-main',
            date: MOCK_TODAY,
            part: 'principal',
            amount: 3_800_000,
            transactionId: 'tx-1',
            source: 'wallet',
            createdAt: `${MOCK_TODAY}T00:00:00Z`,
          },
          entry: null,
          loan: sampleLoanView,
        },
        { status: 201 },
      ),
    'POST /api/me/personal/transactions': () =>
      Response.json({ entries: [{ id: 'tx-new' }] }, { status: 201 }),
    ...overrides,
  });
}

function renderEntryPage(route = '/entries/new?type=expense') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const [pathname, search] = route.split('?');
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={[
            { pathname: '/personal' },
            { pathname, search: search ? `?${search}` : '' },
          ]}
          initialIndex={1}
        >
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/personal" element={<div data-testid="personal-route">Home</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${MOCK_TODAY}T10:00:00`));
  mockedGuessedCategoryId = null;
  releaseHeldDateTime();
  localStorage.clear();
  hideUndo();
  setLang('vi');
  mockMedia();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  mockedGuessedCategoryId = null;
  releaseHeldDateTime();
  localStorage.clear();
  hideUndo();
});

describe('EntryPage — B9 critique fixes (W1)', () => {
  it('item 1 (F2): shows guess tag next to a guessed category and removes it once picked', async () => {
    const user = userEvent.setup();
    mockedGuessedCategoryId = 'cat-coffee';
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-000'));
    await user.click(screen.getByTestId('key-done'));

    const categoryRow = await screen.findByTestId('entry-category-row');
    expect(categoryRow).toHaveTextContent('Cà phê');
    expect(screen.getByTestId('entry-category-guess')).toHaveTextContent('đoán');
    expect(screen.getByTestId('entry-save-btn')).toHaveTextContent('Cà phê');

    await user.click(categoryRow);
    await user.click(await screen.findByRole('button', { name: 'Ăn uống' }));

    expect(screen.queryByTestId('entry-category-guess')).toBeNull();
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Ăn uống');
  });

  it('item 2 (F13): hides recent categories until amount > 0, caps at 3 chips + fixed all chip above keypad', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    const keypad = await screen.findByTestId('amount-keypad');

    expect(screen.queryByTestId('entry-recent-categories')).toBeNull();

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));

    const recentRow = screen.getByTestId('entry-recent-categories');
    const chips = recentRow.querySelectorAll('[data-testid^="entry-recent-category-"]');
    expect(chips).toHaveLength(3);

    const allChip = screen.getByTestId('entry-recent-all');
    expect(allChip).toBeInTheDocument();
    // All chip sits outside the horizontal scroll container so it is never clipped.
    expect(allChip.parentElement?.className).not.toContain('overflow-x-auto');
    // On touch, recent categories sit directly before the keypad inside the bottom dock.
    expect(recentRow.compareDocumentPosition(keypad) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('item 2 (F9): shows recent categories under the amount field on mouse pointer once amount > 0', async () => {
    const user = userEvent.setup();
    mockMedia({ mouse: true });
    setupApi();

    renderEntryPage();
    const amountInput = await screen.findByTestId('amount-input');

    expect(screen.queryByTestId('entry-recent-categories')).toBeNull();

    await user.type(amountInput, '50000');

    const recentRow = await screen.findByTestId('entry-recent-categories');
    expect(recentRow.querySelectorAll('[data-testid^="entry-recent-category-"]')).toHaveLength(3);
    expect(screen.getByTestId('entry-recent-all')).toBeInTheDocument();
  });

  it('item 3 (F3): picking a loan on Chuyển stays on Chuyển, shows payTo row, clears back to plain transfer, and saves via loan path', async () => {
    const user = userEvent.setup();
    const api = setupApi();
    renderEntryPage('/entries/new?type=transfer');

    await finishAmount(user, '5000000');
    await user.click(await screen.findByTestId('entry-to-wallet-row'));
    await user.click(await screen.findByTestId('loan-option-loan-main'));

    // Stays on Chuyển tab visually, keeps Từ ví, replaces Đến ví with entry-transfer-loan.
    expect(screen.getByTestId('entry-tab-transfer')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('entry-wallet-row')).toBeInTheDocument();
    expect(screen.queryByTestId('entry-to-wallet-row')).toBeNull();
    expect(screen.getByTestId('entry-transfer-loan')).toHaveTextContent(
      'Trả vào: Techcombank – HĐ chính',
    );
    // Amount keeps neutral transfer tone (not expense danger red).
    expect(screen.getByTestId('amount-display').innerHTML).not.toContain('text-danger');

    await waitFor(() => {
      expect(
        api.calls.some(
          (c) => c.method === 'GET' && c.path === '/api/me/personal/loans/loan-main/part-defaults',
        ),
      ).toBe(true);
    });

    // Clearing with ✕ returns to a plain transfer.
    await user.click(screen.getByTestId('entry-transfer-loan-clear'));
    expect(screen.queryByTestId('entry-transfer-loan')).toBeNull();
    expect(screen.getByTestId('entry-to-wallet-row')).toBeInTheDocument();

    // Pick loan again and save via contract-loan path.
    await user.click(screen.getByTestId('entry-to-wallet-row'));
    await user.click(await screen.findByTestId('loan-option-loan-main'));
    await user.click(await screen.findByTestId('entry-save-btn'));

    await waitFor(() => {
      const paymentPosts = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/loans/loan-main/payments',
      );
      expect(paymentPosts).toHaveLength(2);
    });
  });

  it('item 5 (F14): held date pill shows relative day + dd/MM for yesterday, dd/MM for older days, and snackbar adds the day', async () => {
    const user = userEvent.setup();
    setupApi();
    holdDateTime('2026-12-18T14:30');

    const { unmount } = renderEntryPage();
    await screen.findByTestId('amount-keypad');

    expect(screen.getByTestId('entry-held-date-pill')).toHaveTextContent('Ghi cho hôm qua 18/12');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-000'));
    await user.click(screen.getByTestId('entry-recent-category-cat-food'));

    // Owner: a held date looks like any other date, with no tag.
    expect(screen.queryByTestId('entry-held-date-tag')).toBeNull();
    expect(screen.getByTestId('entry-date-row').className).not.toContain('bg-warning-soft');

    await user.click(await screen.findByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('hôm qua 18/12');
    });

    unmount();

    holdDateTime('2026-12-15T09:00');
    renderEntryPage();
    await screen.findByTestId('amount-keypad');
    expect(screen.getByTestId('entry-held-date-pill')).toHaveTextContent('Ghi cho 15/12');
  });
});
