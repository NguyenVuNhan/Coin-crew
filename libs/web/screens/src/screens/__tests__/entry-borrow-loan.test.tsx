import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  ContractLoanBase,
  ContractLoanDisbursementInput,
  ContractLoanView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { finishAmount, openCategorySheet } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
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

const borrowCat: CategoryView = {
  id: 'u-1:borrow',
  type: 'income',
  name: 'Đi vay',
  icon: 'hand-coins',
  systemKey: 'borrow',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const salaryCat: CategoryView = {
  id: 'cat-salary',
  type: 'income',
  name: 'Lương',
  icon: 'briefcase',
  parentId: null,
  sortOrder: 1,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [borrowCat, salaryCat],
  recentIds: ['cat-salary'],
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

function setupApi() {
  return mockApi({
    'GET /api/me': { user: { id: 'u-1', name: 'Owner', consentAt: MOCK_TODAY }, personalArea: true },
    'GET /api/me/personal/wallets': { wallets: [bankWallet, houseFundWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/loans': { loans: [sampleLoan] },
    'GET /api/me/personal/loans/loan-main/history': {
      revision: 4, principal: 80_000_000, draws: [], payments: [],
      anchors: [{ id: 'opening', date: '2025-01-15', principal: 80_000_000, kind: 'opening', reversedAt: null }],
    },
    'POST /api/me/personal/loans/loan-main/disbursements': (init?: RequestInit) => {
      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as ContractLoanDisbursementInput;
      return Response.json(
        {
          disbursement: {
            id: 'disb-1',
            date: body.date,
            amount: body.amount,
            transactionId: 'tx-disb-1',
            createdAt: `${MOCK_TODAY}T00:00:00Z`,
          },
          entry: {
            id: 'tx-disb-1',
            type: 'income',
            amount: body.amount,
            currency: 'VND',
            walletId: body.walletId,
            categoryId: 'u-1:borrow',
            date: body.date,
            time: null,
            note: body.note ?? null,
            excludeFromReports: true,
            tags: [],
            transferId: null,
            counterpartWalletId: null,
            source: 'manual',
            beforeStart: false,
            createdAt: `${MOCK_TODAY}T00:00:00Z`,
          },
          history: { revision: 5 },
        },
        { status: 201 },
      );
    },
    'POST /api/me/personal/transactions': () => Response.json({ entries: [] }, { status: 201 }),
  });
}

function renderEntry(route: string) {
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

describe('EntryPage — loan disbursements on Thu and Chuyển', () => {
  it('Thu + Đi vay + loan picked posts to /loans/:id/disbursements instead of /transactions', async () => {
    const user = userEvent.setup();
    const api = setupApi();
    renderEntry('/entries/new?type=income');

    await finishAmount(user, '10000000');
    await openCategorySheet(user);
    await user.click(await screen.findByTestId('category-tile-u-1:borrow'));

    const loanRow = await screen.findByTestId('entry-borrow-loan-row');
    await user.click(loanRow);

    await user.click(await screen.findByTestId('borrow-loan-option-loan-main'));
    expect(screen.getByTestId('entry-borrow-loan-row')).toHaveTextContent('Techcombank – HĐ chính');

    await user.click(await screen.findByTestId('entry-save-btn'));

    await waitFor(() => {
      const posts = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/loans/loan-main/disbursements',
      );
      expect(posts).toHaveLength(1);
      expect(posts[0]?.body).toMatchObject({
        date: MOCK_TODAY,
        amount: 10_000_000,
        walletId: 'w-bank',
        revision: 4,
        requestId: expect.any(String),
      });
      const txPosts = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/transactions',
      );
      expect(txPosts).toHaveLength(0);
    });
  });

  it('saves Đi vay as ordinary income when the single active loan is left unlinked', async () => {
    const user = userEvent.setup();
    const api = setupApi();
    renderEntry('/entries/new?type=income');

    await finishAmount(user, '10000000');
    await openCategorySheet(user);
    await user.click(await screen.findByTestId('category-tile-u-1:borrow'));
    expect(await screen.findByTestId('entry-borrow-loan-row')).toHaveTextContent('Không gắn khoản vay');
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(api.calls.filter((call) => call.method === 'POST')).toEqual([
      expect.objectContaining({
        path: '/api/me/personal/transactions',
        body: expect.objectContaining({ categoryId: 'u-1:borrow', amount: 10_000_000 }),
      }),
    ]));
  });

  it('Chuyển from-side loan posts a disbursement into the receiving wallet', async () => {
    const user = userEvent.setup();
    const api = setupApi();
    renderEntry('/entries/new?type=transfer');

    await finishAmount(user, '5000000');
    await user.click(await screen.findByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('loan-option-loan-main'));

    const fromLoanRow = await screen.findByTestId('entry-transfer-loan-from');
    expect(fromLoanRow).toHaveTextContent('Từ víTechcombank – HĐ chính');

    await user.click(await screen.findByTestId('entry-save-btn'));

    await waitFor(() => {
      const posts = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/loans/loan-main/disbursements',
      );
      expect(posts).toHaveLength(1);
      expect(posts[0]?.body).toMatchObject({
        date: MOCK_TODAY,
        amount: 5_000_000,
        walletId: 'w-house',
        revision: 4,
        requestId: expect.any(String),
      });
      const txPosts = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/transactions',
      );
      expect(txPosts).toHaveLength(0);
    });
  });
});
