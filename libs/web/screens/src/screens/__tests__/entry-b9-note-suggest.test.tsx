import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  SyncEntryRow,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { EntryPage } from '../EntryPage';

function makeEntry(
  id: string,
  note: string,
  categoryId: string,
  date = '2026-12-18',
): SyncEntryRow {
  return {
    id,
    walletId: 'w-vnd',
    type: 'expense',
    amount: 50_000,
    categoryId,
    assetId: null,
    quantity: null,
    transferId: null,
    counterpartWalletId: null,
    date,
    time: null,
    note,
    tagIds: [],
    excludeFromReports: false,
    createdAt: `${date}T08:00:00.000Z`,
    syncVersion: 1,
  };
}

const mockTxCopyEntries: SyncEntryRow[] = [
  makeEntry('e-1', 'phở bò', 'cat-food', '2026-12-18'),
  makeEntry('e-2', 'phở bò', 'cat-food', '2026-12-17'),
  makeEntry('e-3', 'phở bò', 'cat-food', '2026-12-16'),
  makeEntry('e-4', 'cà phê sáng', 'cat-coffee', '2026-12-18'),
  makeEntry('e-5', 'cà phê sáng', 'cat-coffee', '2026-12-15'),
];

vi.mock('@cc/web-data-access/txCopy/hooks', () => ({
  useTxCopy: () => ({
    status: 'ready' as const,
    snapshot: {
      state: {
        format: 1,
        epoch: 'epoch-1',
        version: 1,
        ledgerVersion: 0,
        ready: true,
      },
      entries: mockTxCopyEntries,
      ledger: [],
    },
  }),
}));

vi.mock('@cc/web-data-access/txCopy/groupCopy', () => ({
  useCopyGroupRows: () => ({
    groupRows: [],
    ready: true,
  }),
}));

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

function setupApi(wallets: WalletDetailView[] = [vndCash]) {
  mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
  });
}

function renderEntryPage(route = '/entries/new?type=expense') {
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

describe('EntryPage — B9 note suggestions', () => {
  it('focusing the note shows the listbox with phở bò, typing pho keeps it, and Escape closes', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-done'));

    const noteInput = await screen.findByTestId('entry-note-input');
    await user.click(noteInput);

    const listbox = await screen.findByRole('listbox');
    expect(listbox).toHaveTextContent('phở bò');

    await user.type(noteInput, 'pho');
    expect(screen.getByRole('listbox')).toHaveTextContent('phở bò');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });
  });

  it('picking phở bò with no category picked sets the category row and shows entry-category-from-note', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-done'));

    const noteInput = await screen.findByTestId('entry-note-input');
    await user.click(noteInput);
    // With "Cà phê" picked, the empty-field list only offers coffee notes; typing finds the others.
    await user.type(noteInput, 'pho');

    const option = await screen.findByRole('option', { name: /phở bò/i });
    await user.click(option);

    expect(noteInput).toHaveValue('phở bò');
    const categoryRow = screen.getByTestId('entry-category-row');
    expect(categoryRow).toHaveTextContent('Ăn uống');
    expect(screen.getByTestId('entry-category-from-note')).toBeInTheDocument();
  });

  it('with a category picked by hand first, picking a suggestion leaves the category unchanged and shows no tag', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('entry-recent-category-cat-coffee'));

    const categoryRow = await screen.findByTestId('entry-category-row');
    expect(categoryRow).toHaveTextContent('Cà phê');

    const noteInput = screen.getByTestId('entry-note-input');
    await user.click(noteInput);
    // With "Cà phê" picked, the empty-field list only offers coffee notes; typing finds the others.
    await user.type(noteInput, 'pho');

    const option = await screen.findByRole('option', { name: /phở bò/i });
    await user.click(option);

    expect(noteInput).toHaveValue('phở bò');
    expect(screen.getByTestId('entry-category-row')).toHaveTextContent('Cà phê');
    expect(screen.queryByTestId('entry-category-from-note')).toBeNull();
  });

  it('typing in the note does not call fetch', async () => {
    const user = userEvent.setup();
    setupApi();

    renderEntryPage();
    await screen.findByTestId('amount-keypad');

    await user.click(screen.getByTestId('key-5'));
    await user.click(screen.getByTestId('key-0'));
    await user.click(screen.getByTestId('key-done'));

    const noteInput = await screen.findByTestId('entry-note-input');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const callsBefore = fetchSpy.mock.calls.length;

    await user.click(noteInput);
    await user.type(noteInput, 'pho bo');

    // The amount's debounced dismissed-match check may land here; nothing may fetch because of the note.
    const noteCalls = fetchSpy.mock.calls
      .slice(callsBefore)
      .map((c) => String(c[0]))
      .filter((url) => !url.includes('/inbox/dismissed-match'));
    expect(noteCalls).toEqual([]);
  });
});
