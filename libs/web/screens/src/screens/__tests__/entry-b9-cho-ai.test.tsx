import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, type InitialEntry } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  TripListItem,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { todayLocal } from '@cc/web-util/localDate';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { EntryPage } from '../EntryPage';
import { addCarryState, readAddCarry } from '@cc/web-shared/lib/addCarry';

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
  mockMedia();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

const vndCash: WalletDetailView = {
  id: 'w-vnd',
  name: 'Tiền mặt',
  currency: 'VND',
  balance: 1_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 1_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 1_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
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

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, coffeeCat],
  recentIds: ['cat-food', 'cat-coffee'],
};

const myGroupsList: TripListItem[] = [
  { id: 'g-dalat', name: 'Đà Lạt 2026', archived: false, myBalance: 0, preset: 'trip' },
  { id: 'g-japan', name: 'Nhật Bản 2026', archived: false, myBalance: 0, preset: 'trip' },
];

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
      { id: 'led-minh', name: 'Minh', status: 'active', isMember: false, bank: 'none' },
    ],
    balances: { 'led-o': 0, 'led-minh': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function dalatTripView(): TripView {
  return {
    trip: {
      id: 'g-dalat',
      name: 'Đà Lạt 2026',
      currency: 'VND',
      fewestTransfers: true,
      archived: false,
      version: 1,
      total: 0,
      preset: 'trip',
      multiCurrency: false,
    },
    me: {
      kind: 'member',
      participantId: 'gp-me',
      participantPending: false,
      isOrganiser: false,
    },
    people: [
      { id: 'gp-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
      { id: 'gp-minh', name: 'Minh', status: 'active', isMember: true, bank: 'none' },
      { id: 'gp-lan', name: 'Lan', status: 'active', isMember: true, bank: 'none' },
    ],
    balances: { 'gp-me': 0, 'gp-minh': 0, 'gp-lan': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function japanTripView(): TripView {
  return {
    trip: {
      id: 'g-japan',
      name: 'Nhật Bản 2026',
      currency: 'VND',
      fewestTransfers: true,
      archived: false,
      version: 1,
      total: 0,
      preset: 'trip',
      multiCurrency: true,
    },
    me: {
      kind: 'member',
      participantId: 'jp-me',
      participantPending: false,
      isOrganiser: false,
    },
    people: [
      { id: 'jp-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
      { id: 'jp-minh', name: 'Minh', status: 'active', isMember: true, bank: 'none' },
    ],
    balances: { 'jp-me': 0, 'jp-minh': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function setupApi(wallets: WalletDetailView[] = [vndCash]) {
  mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/trips': myGroupsList,
    'GET /api/trips/t-led': directTripView(),
    'GET /api/trips/t-led/version': { version: 1 },
    'GET /api/trips/g-dalat': dalatTripView(),
    'GET /api/trips/g-dalat/version': { version: 1 },
    'GET /api/trips/g-japan': japanTripView(),
    'GET /api/trips/g-japan/version': { version: 1 },
    'GET /api/me/people/candidates': [],
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
  });
}

function GroupExpenseProbe() {
  const location = useLocation();
  const carry = readAddCarry(location.state);
  return (
    <div data-testid="group-expense-probe" data-pathname={location.pathname}>
      {JSON.stringify(carry)}
    </div>
  );
}

function renderEntryPage(initialEntry: InitialEntry = '/entries/new?type=expense') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/trips', initialEntry]} initialIndex={1}>
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/t/:tripId/expenses/new" element={<GroupExpenseProbe />} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

describe('EntryPage — B9 Cho ai picker and group handover', () => {
  it('shows "Chỉ mình tôi" on the Cho ai row and opens the picker', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('entry-recent-category-cat-food'));

    const choAiRow = await screen.findByTestId('entry-cho-ai-row');
    expect(choAiRow).toHaveTextContent('Chỉ mình tôi');
    expect(screen.queryByTestId('entry-people')).toBeNull();

    await user.click(choAiRow);
    expect(await screen.findByTestId('choai-me')).toBeInTheDocument();
  });

  it('picking a VND group sets the row to the group name, shows payer/split rows, and requires a note', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-2'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-000'));
    await user.click(screen.getByTestId('entry-recent-category-cat-food'));

    await user.click(await screen.findByTestId('entry-cho-ai-row'));
    await user.click(await screen.findByTestId('choai-group-g-dalat'));

    expect(screen.getByTestId('entry-cho-ai-row')).toHaveTextContent('Đà Lạt 2026');
    expect(await screen.findByTestId('entry-payer-chip')).toBeInTheDocument();
    expect(screen.getByTestId('entry-split-fold')).toBeInTheDocument();
    expect(screen.getByTestId('entry-note-required-hint')).toBeInTheDocument();
  });

  it('picking a multi-currency trip group hands over to /t/:tripId/expenses/new with addCarry state', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-1'));
    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-000'));
    await user.click(screen.getByTestId('entry-recent-category-cat-food'));

    const noteInput = await screen.findByTestId('entry-note-input');
    await user.type(noteInput, 'ramen');

    await user.click(screen.getByTestId('entry-cho-ai-row'));
    await user.click(await screen.findByTestId('choai-group-g-japan'));

    const probe = await screen.findByTestId('group-expense-probe');
    expect(probe).toHaveAttribute('data-pathname', '/t/g-japan/expenses/new');
    const carry = JSON.parse(probe.textContent ?? 'null') as {
      amountText: string;
      currency: string | null;
      note: string;
      date: string | null;
    };
    expect(carry.amountText).toBe('150000');
    expect(carry.currency).toBeNull();
    expect(carry.note).toBe('ramen');
  });

  it('pre-fills amount and note when arriving with location.state.addCarry', async () => {
    const user = userEvent.setup();
    setupApi();
    const today = todayLocal();

    renderEntryPage({
      pathname: '/entries/new',
      search: '?type=expense',
      state: addCarryState({
        amountText: '120000',
        currency: null,
        note: 'phở bò',
        date: today,
      }),
    });

    await waitFor(() => {
      expect(screen.getByTestId('amount-display')).toHaveTextContent('120.000');
    });

    await user.click(await screen.findByTestId('entry-recent-category-cat-food'));

    const noteInput = await screen.findByTestId('entry-note-input');
    expect(noteInput).toHaveValue('phở bò');
  });
});
