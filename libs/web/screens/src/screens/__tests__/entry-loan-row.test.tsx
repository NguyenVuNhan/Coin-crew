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
  principal: 3_000_000_000,
  totalDisbursed: 3_000_000_000,
  startDate: '2025-01-15',
  endDate: '2040-01-15',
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
    principalLeft: 2_800_000_000,
    interestAccrued: 11_500_000,
    interestOverdue: 0,
    lastInterestDate: '2026-11-15',
    nextInterestDate: '2026-12-15',
    nextInterestEstimate: 21_863_014,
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
            amount: 50_000_000,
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

function renderEntry(route = '/entries/new?loan=loan-main&part=principal') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const [pathname, search] = route.split('?');
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={[
            { pathname: '/loans/loan-main' },
            { pathname, search: search ? `?${search}` : '' },
          ]}
          initialIndex={1}
        >
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/loans/:id" element={<div data-testid="loan-detail-route">Loan</div>} />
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

describe('EntryPage — bank loan row (Task 9)', () => {
  it('?loan=&part=principal preselects the loan and Trả trước gốc', async () => {
    setupApi();
    renderEntry('/entries/new?loan=loan-main&part=principal');

    const row = await screen.findByTestId('entry-loan-row');
    expect(row).toHaveTextContent('Khoản vay ngân hàng');
    expect(row).toHaveTextContent('Techcombank – HĐ chính');

    const kindGroup = screen.getByTestId('entry-loan-kind');
    expect(kindGroup).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Trả trước gốc' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Trả góp kỳ này' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('radio', { name: 'Trả lãi' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('entry-loan-remaining')).toBeInTheDocument();
  });

  it('choosing Trả lãi shows the estimate as text and leaves the amount empty', async () => {
    const user = userEvent.setup();
    setupApi();
    renderEntry('/entries/new?loan=loan-main&part=principal');

    await screen.findByTestId('entry-loan-row');
    await user.click(screen.getByRole('radio', { name: 'Trả lãi' }));

    expect(screen.getByRole('radio', { name: 'Trả lãi' })).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => {
      expect(screen.getByTestId('entry-loan-row')).toHaveTextContent('21.863.014₫');
    });

    // Amount field stays empty (never prefilled with the estimate)
    const amountField = screen.getByTestId('amount-display');
    expect(amountField).not.toHaveTextContent('21.863.014');
  });

  it('save posts to the loan payment route with categoryId, tags and excludeFromReports', async () => {
    const user = userEvent.setup();
    const api = setupApi();
    renderEntry('/entries/new?loan=loan-main&part=principal');

    await screen.findByTestId('entry-loan-row');
    // Wait for part-defaults to load and apply
    await waitFor(() => {
      expect(
        api.calls.some(
          (c) => c.method === 'GET' && c.path === '/api/me/personal/loans/loan-main/part-defaults',
        ),
      ).toBe(true);
    });

    await finishAmount(user, '50000000');
    await user.click(await screen.findByTestId('entry-save-btn'));

    await waitFor(() => {
      const paymentPost = api.calls.find(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/loans/loan-main/payments',
      );
      expect(paymentPost).toBeDefined();
      expect(paymentPost?.body).toMatchObject({
        part: 'principal',
        amount: 50_000_000,
        date: MOCK_TODAY,
        source: 'wallet',
        walletId: 'w-house',
        categoryId: 'cat-house',
        excludeFromReports: true,
        tags: ['#HĐ-chính', '#Gốc'],
      });
    });

    // Must NOT post to the normal transactions route
    expect(
      api.calls.some((c) => c.method === 'POST' && c.path === '/api/me/personal/transactions'),
    ).toBe(false);
  });

  it('Người khác trả hides the wallet field', async () => {
    const user = userEvent.setup();
    const api = setupApi();
    renderEntry('/entries/new?loan=loan-main&part=principal');

    await screen.findByTestId('entry-loan-row');
    expect(screen.getByTestId('entry-wallet-row')).toBeInTheDocument();

    const otherPayerSwitch = screen.getByRole('switch', { name: 'Người khác trả' });
    await user.click(otherPayerSwitch);

    expect(screen.queryByTestId('entry-wallet-row')).not.toBeInTheDocument();
    expect(screen.queryByTestId('category-tile-cat-house')).not.toBeInTheDocument();

    await finishAmount(user, '20000000');
    await user.click(await screen.findByTestId('entry-save-btn'));

    await waitFor(() => {
      const paymentPost = api.calls.find(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/loans/loan-main/payments',
      );
      expect(paymentPost).toBeDefined();
      expect(paymentPost?.body).toMatchObject({
        part: 'principal',
        amount: 20_000_000,
        date: MOCK_TODAY,
        source: 'other',
      });
      expect((paymentPost?.body as Record<string, unknown>).walletId).toBeUndefined();
      expect((paymentPost?.body as Record<string, unknown>).categoryId).toBeUndefined();
    });
  });

  it('loan row is absent on the Vay / nợ tab', async () => {
    setupApi();
    renderEntry('/entries/new?type=loan-debt');

    await waitFor(() => {
      expect(screen.queryByTestId('entry-loan-row')).not.toBeInTheDocument();
    });
  });

  it('Loại radiogroup is labelled "Loại" and arrow keys move selection', async () => {
    const user = userEvent.setup();
    setupApi();
    renderEntry('/entries/new?loan=loan-main&part=principal');

    const group = await screen.findByRole('radiogroup', { name: 'Loại' });
    const principalRadio = screen.getByRole('radio', { name: 'Trả trước gốc' });
    const interestRadio = screen.getByRole('radio', { name: 'Trả lãi' });
    expect(group).toContainElement(principalRadio);
    expect(principalRadio).toHaveAttribute('tabindex', '0');
    expect(interestRadio).toHaveAttribute('tabindex', '-1');

    principalRadio.focus();
    await user.keyboard('{ArrowRight}');
    expect(interestRadio).toHaveAttribute('aria-checked', 'true');
    expect(interestRadio).toHaveFocus();
  });
});
