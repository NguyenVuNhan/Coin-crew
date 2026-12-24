import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { clickCategoryTile } from '../../test/entry';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, CategoryView, EntryView, TripView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { todayLocal } from '@cc/web-util/localDate';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { EntryPage } from '../EntryPage';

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

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'VCB',
  currency: 'VND',
  balance: 5_000_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 5_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 5_000_000,
  icon: null,
  sortOrder: 1,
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

const categoriesResp: CategoriesResponse = {
  categories: [foodCat],
  recentIds: ['cat-food'],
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

function mockEntryApi(wallets: WalletDetailView[] = [vndCash, bankWallet]) {
  return mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/assets': { assets: [] },
    'GET /api/me/personal/holdings': { holdings: [] },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
  });
}

function renderEntryPage(route: string, state?: unknown) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const [pathname, search] = route.split('?');
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={[
            { pathname: '/trips' },
            { pathname, search: search ? `?${search}` : '', state },
          ]}
          initialIndex={1}
        >
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/entries/:id/edit" element={<EntryPage />} />
              <Route path="/trips" element={<div data-testid="trips-route">Trips</div>} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

async function enterAmountAndFold(user: ReturnType<typeof userEvent.setup>, digits = '120000') {
  await screen.findByTestId('amount-keypad');
  for (const ch of digits) {
    await user.click(screen.getByTestId(`key-${ch}`));
  }
  await user.click(screen.getByTestId('key-done'));
  await screen.findByTestId('amount-display');
}

describe('EntryPage — details rows are always visible (B9)', () => {
  it('opens an edit with note "Phở", date yesterday, wallet and exclude switch visible', async () => {
    mockEntryApi();
    const now = new Date();
    const yesterday = todayLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
    const existingEntry: EntryView = {
      id: 'e-edit-1',
      type: 'expense',
      amount: 55_000,
      currency: 'VND',
      walletId: vndCash.id,
      categoryId: foodCat.id,
      date: yesterday,
      time: '08:30',
      note: 'Phở',
      tags: [],
      excludeFromReports: false,
      transferId: null,
      counterpartWalletId: null,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-11-10T08:30:00Z',
    };

    renderEntryPage('/entries/e-edit-1/edit', { entry: existingEntry });

    const noteInput = await screen.findByTestId('entry-note-input');
    expect(noteInput).toHaveValue('Phở');
    expect(screen.queryByTestId('entry-fold-details')).toBeNull();
    expect(screen.getByTestId('entry-date-value')).toHaveTextContent('Hôm qua');
    expect(screen.getByTestId('entry-wallet-row')).toBeInTheDocument();
    expect(screen.getByTestId('entry-exclude-switch')).toBeInTheDocument();
  });

  it('an archived wallet keeps its wallet row visible with the archived notice', async () => {
    const archivedCash: WalletDetailView = {
      ...vndCash,
      archived: true,
    };
    mockEntryApi([archivedCash, bankWallet]);
    const today = todayLocal(new Date());
    const archivedEntry: EntryView = {
      id: 'e-arch-1',
      type: 'expense',
      amount: 50_000,
      currency: 'VND',
      walletId: archivedCash.id,
      categoryId: foodCat.id,
      date: today,
      time: '09:00',
      note: '',
      tags: [],
      excludeFromReports: false,
      transferId: null,
      counterpartWalletId: null,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-11-10T09:00:00Z',
    };

    renderEntryPage('/entries/e-arch-1/edit', { entry: archivedEntry });

    expect(await screen.findByTestId('entry-wallet-row')).toBeInTheDocument();
    expect(screen.queryByTestId('entry-fold-details')).toBeNull();
    expect(screen.getByText('Ví này đã lưu trữ. Khôi phục ví để sửa giao dịch.')).toBeInTheDocument();
  });

  it('allows adding tags when creating a new transaction and sends them on save', async () => {
    const user = userEvent.setup();
    let savedBody: Record<string, unknown> | null = null;
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
      'GET /api/me/personal/wallets': { wallets: [vndCash, bankWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'GET /api/me/personal/tags': {
        tags: [{ id: 'tag-1', name: 'work', count: 2 }],
      },
      'GET /api/trips/t-led': directTripView(),
      'GET /api/me/people/candidates': [],
      'POST /api/me/personal/transactions': (init?: RequestInit) => {
        savedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return {
          entries: [
            {
              id: 'e-new-1',
              type: 'expense',
              amount: 120_000,
              currency: 'VND',
              walletId: vndCash.id,
              categoryId: foodCat.id,
              date: todayLocal(new Date()),
              time: '12:00',
              note: null,
              tags: savedBody.tags ?? [],
              excludeFromReports: false,
              transferId: null,
              counterpartWalletId: null,
              source: 'manual',
              beforeStart: false,
              createdAt: '2026-12-06T12:00:00Z',
            },
          ],
        };
      },
    });

    renderEntryPage('/entries/new?type=expense');
    await enterAmountAndFold(user);
    await clickCategoryTile(user, 'category-tile-cat-food');


    const tagsRow = await screen.findByTestId('entry-row-field-tags');
    await user.click(tagsRow);

    const tagField = await screen.findByTestId('tag-input-field');
    await user.type(tagField, 'cafe{Enter}');
    await user.type(tagField, 'wo');
    await user.click(await screen.findByTestId('tag-suggestion-work'));

    expect(tagsRow).toHaveTextContent('#cafe #work');

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(savedBody).not.toBeNull());

    expect(savedBody!.tags).toEqual(['cafe', 'work']);
  });
});
