import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, CategoryView, EntryView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { finishAmount, clickCategoryTile, openCategorySheet } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('vi');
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

const categoriesResp: CategoriesResponse = {
  categories: [foodCat],
  recentIds: ['cat-food'],
};

function makeEntry(overrides: Partial<EntryView> = {}): EntryView {
  return {
    id: 'e-created-1',
    type: 'expense',
    walletId: 'w-vnd',
    currency: 'VND',
    amount: 85_000,
    categoryId: 'cat-food',
    date: '2026-11-17',
    time: '09:00',
    note: null,
    tags: [],
    excludeFromReports: false,
    transferId: null,
    counterpartWalletId: null,
    source: 'manual',
    beforeStart: false,
    createdAt: '2026-11-17T02:00:00Z',
    ...overrides,
  };
}

function renderEntryPage(route = '/entries/new?type=expense') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const [pathname, search = ''] = route.split('?');
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter
          initialEntries={['/trips', { pathname, search: search ? `?${search}` : '' }]}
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

describe('EntryPage desktop layout (lg+, 1024px)', () => {
  it('uses two-column grid from lg, places Save in the right column (no bottom bar), and saves', async () => {
    mockMedia({ wide: true, mouse: true });
    const user = userEvent.setup();
    let savedBody: unknown = null;
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/personal/wallets': { wallets: [vndCash] },
      'GET /api/me/personal/categories': categoriesResp,
      'POST /api/me/personal/transactions': (init?: RequestInit) => {
        savedBody = JSON.parse(String(init?.body ?? '{}'));
        return Response.json({ entries: [makeEntry()] }, { status: 201 });
      },
    });

    renderEntryPage('/entries/new?type=expense');

    const columns = await screen.findByTestId('entry-form-columns');
    expect(columns.className).toContain('lg:grid');
    expect(columns.className).toContain('lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]');
    expect(columns.className).toContain('lg:gap-6');

    const main = columns.closest('main');
    expect(main?.className).toContain('lg:max-w-[880px]');
    expect(screen.getByTestId('entry-back').parentElement?.className).toContain('lg:max-w-[880px]');
    expect(screen.getByTestId('entry-tab-expense').className).toContain('min-h-11');

    const left = screen.getByTestId('entry-form-left');
    const right = screen.getByTestId('entry-form-right');
    expect(within(left).getByTestId('amount-display')).toBeInTheDocument();
    // B9: the essentials list (note, category row, date) sits in the left column; Cho ai and Save on the right.
    expect(within(left).getByTestId('entry-category-row')).toBeInTheDocument();
    expect(within(left).getByTestId('entry-note-input')).toBeInTheDocument();
    expect(within(left).getByTestId('entry-date-row')).toBeInTheDocument();

    expect(document.querySelector('.fsl-bottom-bar')).toBeNull();
    expect(screen.getAllByTestId('entry-save-btn')).toHaveLength(1);
    const saveBtn = within(right).getByTestId('entry-save-btn');
    expect(saveBtn.closest('.fsl-bottom-bar')).toBeNull();
    expect(within(right).getByTestId('entry-save-disabled-reason')).toBeInTheDocument();

    const amountInput = screen.getByTestId('amount-input');
    await user.clear(amountInput);
    await user.type(amountInput, '85000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody).toMatchObject({
      type: 'expense',
      walletId: 'w-vnd',
      amount: 85000,
      categoryId: 'cat-food',
    });
  });

  it('keeps Ctrl+Enter keyboard shortcut working on desktop', async () => {
    mockMedia({ wide: true, mouse: true });
    const user = userEvent.setup();
    let savedBody: unknown = null;
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/personal/wallets': { wallets: [vndCash] },
      'GET /api/me/personal/categories': categoriesResp,
      'POST /api/me/personal/transactions': (init?: RequestInit) => {
        savedBody = JSON.parse(String(init?.body ?? '{}'));
        return Response.json({ entries: [makeEntry()] }, { status: 201 });
      },
    });

    renderEntryPage('/entries/new?type=expense');
    const amountInput = await screen.findByTestId('amount-input');
    await user.clear(amountInput);
    await user.type(amountInput, '85000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    await user.keyboard('{Control>}{Enter}{/Control}');

    await waitFor(() => expect(savedBody).not.toBeNull());
  });

  it('uses BottomBar on narrow viewports (< lg) as before', async () => {
    mockMedia({ wide: false, mouse: false });
    const user = userEvent.setup();
    mockApi({
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/me/personal/wallets': { wallets: [vndCash] },
      'GET /api/me/personal/categories': categoriesResp,
    });

    renderEntryPage('/entries/new?type=expense');
    await finishAmount(user, '85000');

    const saveBtns = screen.getAllByTestId('entry-save-btn');
    expect(saveBtns).toHaveLength(1);
    const saveBtn = saveBtns[0]!;
    expect(saveBtn.closest('.fsl-bottom-bar')).not.toBeNull();
    const right = screen.getByTestId('entry-form-right');
    expect(within(right).queryByTestId('entry-save-btn')).toBeNull();
  });
});
