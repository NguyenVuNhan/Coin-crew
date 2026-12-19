import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  ContractLoanBase,
  ContractLoanPartDefaultsResponse,
  ContractLoanView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { finishAmount } from '../../test/entry';
import { NavHistoryProvider } from '../../lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '../../components/UndoSnackbarHost';
import { EntryPage } from '../EntryPage';

const MOCK_TODAY = '2026-12-02';

vi.mock('@cc/web-util/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-util/localDate')>();
  return {
    ...actual,
    todayLocal: () => MOCK_TODAY,
    currentMonthLocal: () => MOCK_TODAY.slice(0, 7),
  };
});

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

const houseCat: CategoryView = {
  id: 'cat-house',
  type: 'expense',
  name: 'Trả nợ nhà',
  icon: 'home',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const interestCat: CategoryView = {
  id: 'cat-interest',
  type: 'expense',
  name: 'Lãi vay',
  icon: 'percent',
  parentId: null,
  sortOrder: 1,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [houseCat, interestCat],
  recentIds: ['cat-house', 'cat-interest'],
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
    categoryId: 'cat-interest',
    excludeFromReports: false,
    tags: ['#HĐ-chính', '#Lãi'],
  },
  fee: {
    categoryId: null,
    excludeFromReports: false,
    tags: ['#HĐ-chính', '#Phí'],
  },
};

function setupApi({
  loans = [sampleLoan],
  partDefaults = samplePartDefaults,
  overrides = {},
}: {
  loans?: ContractLoanBase[];
  partDefaults?: ContractLoanPartDefaultsResponse;
  overrides?: Record<string, unknown>;
} = {}) {
  return mockApi({
    'GET /api/me/personal/wallets': { wallets: [bankWallet, houseFundWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/loans': { loans },
    'GET /api/me/personal/loans/loan-main': { loan: sampleLoanView },
    'GET /api/me/personal/loans/loan-main/part-defaults': partDefaults,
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
    'POST /api/me/personal/transactions': () => Response.json({ entries: [] }, { status: 201 }),
    ...overrides,
  });
}

function NewLoanLocationProbe() {
  const loc = useLocation();
  return <div data-testid="new-loan-route">{`${loc.pathname}${loc.search}`}</div>;
}

function renderEntry(route = '/entries/new?type=transfer') {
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
              <Route path="/loans/new" element={<NewLoanLocationProbe />} />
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
  localStorage.clear();
  hideUndo();
  setLang('vi');
  mockMedia();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

describe('EntryPage — B9 stage 4 loan transfer & Loại', () => {
  it('picking a loan on Chuyển to-side switches to installment repayment and posts interest then principal', async () => {
    const user = userEvent.setup();
    const api = setupApi();
    renderEntry('/entries/new?type=transfer');

    await finishAmount(user, '5000000');
    const toWalletRow = await screen.findByTestId('entry-to-wallet-row');
    await user.click(toWalletRow);

    const loanOption = await screen.findByTestId('loan-option-loan-main');
    expect(loanOption).toHaveTextContent('Techcombank – HĐ chính');
    await user.click(loanOption);

    const loanRow = await screen.findByTestId('entry-loan-row');
    expect(loanRow).toHaveTextContent('Techcombank – HĐ chính');
    expect(screen.getByTestId('entry-loan-kind-installment')).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByTestId('entry-loan-remaining')).toHaveTextContent('76.200.000₫');

    await waitFor(() => {
      expect(
        api.calls.some(
          (c) => c.method === 'GET' && c.path === '/api/me/personal/loans/loan-main/part-defaults',
        ),
      ).toBe(true);
    });

    await user.click(await screen.findByTestId('entry-save-btn'));

    await waitFor(() => {
      const paymentPosts = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/loans/loan-main/payments',
      );
      expect(paymentPosts).toHaveLength(2);
      expect(paymentPosts[0]?.body).toMatchObject({
        part: 'interest',
        amount: 1_200_000,
        date: MOCK_TODAY,
        source: 'wallet',
        walletId: 'w-bank',
        categoryId: 'cat-house',
      });
      expect(paymentPosts[1]?.body).toMatchObject({
        part: 'principal',
        amount: 3_800_000,
        date: MOCK_TODAY,
        source: 'wallet',
        walletId: 'w-bank',
        categoryId: 'cat-house',
      });
    });
  });

  it('prepay posts a single principal payment', async () => {
    const user = userEvent.setup();
    const api = setupApi();
    renderEntry('/entries/new?type=transfer');

    await finishAmount(user, '5000000');
    await user.click(await screen.findByTestId('entry-to-wallet-row'));
    await user.click(await screen.findByTestId('loan-option-loan-main'));

    await screen.findByTestId('entry-loan-row');
    await user.click(screen.getByTestId('entry-loan-kind-prepay'));
    expect(screen.getByTestId('entry-loan-kind-prepay')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('entry-loan-remaining')).toHaveTextContent('75.000.000₫');

    await waitFor(() => {
      expect(
        api.calls.some(
          (c) => c.method === 'GET' && c.path === '/api/me/personal/loans/loan-main/part-defaults',
        ),
      ).toBe(true);
    });

    await user.click(await screen.findByTestId('entry-save-btn'));

    await waitFor(() => {
      const paymentPosts = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/loans/loan-main/payments',
      );
      expect(paymentPosts).toHaveLength(1);
      expect(paymentPosts[0]?.body).toMatchObject({
        part: 'principal',
        amount: 5_000_000,
        date: MOCK_TODAY,
        source: 'wallet',
        walletId: 'w-bank',
      });
    });
  });

  it('from-side picker offers loan-option-new and navigates to /loans/new with disburse params', async () => {
    const user = userEvent.setup();
    setupApi();
    renderEntry('/entries/new?type=transfer');

    await finishAmount(user, '5000000');
    await user.click(await screen.findByTestId('entry-wallet-row'));

    const newLoanBtn = await screen.findByTestId('loan-option-new');
    await user.click(newLoanBtn);

    const routeEl = await screen.findByTestId('new-loan-route');
    expect(routeEl.textContent).toBe(
      `/loans/new?disburse=1&amount=5000000&date=${MOCK_TODAY}&wallet=w-house`,
    );
  });
});
