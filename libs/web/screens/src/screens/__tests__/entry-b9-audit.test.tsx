import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  ContractLoanBase,
  ContractLoanPartDefaultsResponse,
  ContractLoanView,
  NoteSuggestion,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { finishAmount } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { NoteCombobox } from '@cc/web-shared/components/NoteCombobox';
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

const houseCat: CategoryView = {
  id: 'cat-house',
  type: 'expense',
  name: 'Trả nợ nhà',
  icon: 'home',
  parentId: null,
  sortOrder: 2,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, coffeeCat, houseCat],
  recentIds: ['cat-food', 'cat-coffee', 'cat-house'],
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
    people: [
      { id: 'led-o', name: 'An', status: 'active', isMember: true, bank: 'none' },
      { id: 'led-b', name: 'Bình', status: 'active', isMember: false, bank: 'none' },
    ],
    balances: { 'led-o': 0, 'led-b': 0 },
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
    'GET /api/me': { user: { id: 'u-1', name: 'Owner', consentAt: MOCK_TODAY }, personalArea: true },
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
  releaseHeldDateTime();
  localStorage.clear();
  hideUndo();
  setLang('vi');
  mockMedia();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  releaseHeldDateTime();
  localStorage.clear();
  hideUndo();
});

describe('EntryPage — B9 audit fixes (A1)', () => {
  it('item 3: held-date pill omits aria-label, starts with visible text, appends sr-only clear text, and returns focus to keypad', async () => {
    const user = userEvent.setup();
    setupApi();
    holdDateTime('2026-12-18T14:30');

    renderEntryPage();
    const keypad = await screen.findByTestId('amount-keypad');
    const pill = screen.getByTestId('entry-held-date-pill');

    expect(pill).not.toHaveAttribute('aria-label');
    expect(pill).toHaveAccessibleName('Ghi cho hôm qua 18/12, Về hôm nay');

    await user.click(pill);
    expect(screen.queryByTestId('entry-held-date-pill')).toBeNull();
    await waitFor(() => {
      expect(keypad).toHaveFocus();
    });
  });

  it('item 4: links rendered save-disabled reasons and note-required hint to Save button via aria-describedby', async () => {
    const user = userEvent.setup();
    mockMedia({ mouse: true });
    setupApi();

    renderEntryPage();
    const saveBtn = await screen.findByTestId('entry-save-btn');
    const amountReason = await screen.findByTestId('entry-save-disabled-reason');

    expect(amountReason.id).toBeTruthy();
    expect(saveBtn.getAttribute('aria-describedby')?.split(/\s+/)).toContain(amountReason.id);

    const amountInput = screen.getByTestId('amount-input');
    await user.type(amountInput, '50000');

    expect(screen.queryByTestId('entry-save-disabled-reason')).toBeNull();
    expect(saveBtn).not.toHaveAttribute('aria-describedby');

    await user.click(screen.getByTestId('entry-cho-ai-row'));
    await user.click(await screen.findByTestId('choai-person-led-b'));

    const noteHint = await screen.findByTestId('entry-note-required-hint');
    expect(noteHint).toHaveAttribute('id', 'entry-note-required-hint');
    expect(saveBtn.getAttribute('aria-describedby')?.split(/\s+/)).toContain(
      'entry-note-required-hint',
    );

    await user.type(screen.getByTestId('entry-note-input'), 'Cà phê');
    expect(screen.queryByTestId('entry-note-required-hint')).toBeNull();
    expect(saveBtn).not.toHaveAttribute('aria-describedby');
  });

  it('item 5: entry-cho-ai-row exposes aria-haspopup="dialog" and toggles aria-expanded', async () => {
    const user = userEvent.setup();
    mockMedia({ mouse: true });
    setupApi();

    renderEntryPage();
    const choAiRow = await screen.findByTestId('entry-cho-ai-row');

    expect(choAiRow).toHaveAttribute('aria-haspopup', 'dialog');
    expect(choAiRow).toHaveAttribute('aria-expanded', 'false');

    await user.click(choAiRow);
    expect(choAiRow).toHaveAttribute('aria-expanded', 'true');
  });

  it('returns focus to the restored wallet row after clearing a transfer disbursement', async () => {
    const user = userEvent.setup();
    setupApi();
    renderEntryPage('/entries/new?type=transfer');

    await finishAmount(user, '5000000');
    await user.click(await screen.findByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('loan-option-loan-main'));

    const clearBtn = await screen.findByTestId('entry-transfer-loan-from-clear');
    await user.click(clearBtn);

    const fromWalletRow = await screen.findByTestId('entry-from-wallet-row');
    await waitFor(() => {
      expect(fromWalletRow).toHaveFocus();
    });
  });

  it('item 6 & 7: NoteCombobox picks on click (not pointerDown) and sets aria-controls only while open', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    const suggestion: NoteSuggestion = {
      note: 'Cà phê sáng',
      categoryId: 'cat-coffee',
      uses: 4,
    };

    render(
      <NoteCombobox
        id="test-note-input"
        value=""
        onChange={() => {}}
        placeholder="Ghi chú"
        suggestions={[suggestion]}
        heading="Gợi ý"
        categoryInfo={() => ({ icon: 'coffee', label: 'Cà phê' })}
        onPick={onPick}
      />,
    );

    const input = screen.getByTestId('entry-note-input');
    expect(input).not.toHaveAttribute('aria-controls');

    await user.click(input);
    const listbox = await screen.findByRole('listbox');
    expect(input).toHaveAttribute('aria-controls', listbox.id);

    const option = screen.getByRole('option', { name: /Cà phê sáng/ });
    fireEvent.pointerDown(option);
    expect(onPick).not.toHaveBeenCalled();

    await user.click(option);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(suggestion);
    expect(input).not.toHaveAttribute('aria-controls');
  });
});
