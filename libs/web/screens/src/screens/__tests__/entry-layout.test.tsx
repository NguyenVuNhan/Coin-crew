import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, CategoryView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { finishAmount, openCategorySheet } from '../../test/entry';
import { mockMedia } from '../../test/media';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { CategoryPicker } from '@cc/web-shared/components/CategoryPicker';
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

const vndBank: WalletDetailView = {
  id: 'w-bank',
  name: 'Vietcombank',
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

const usdWallet: WalletDetailView = {
  id: 'w-usd',
  name: 'USD Cash',
  currency: 'USD',
  balance: 10000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 10000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 2_500_000,
  icon: null,
  sortOrder: 2,
  archived: false,
  entryCount: 0,
};

const foodParent: CategoryView = {
  id: 'cat-food',
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const eatOutChild: CategoryView = {
  id: 'cat-eat-out',
  type: 'expense',
  name: 'Ăn ngoài',
  icon: 'utensils',
  parentId: 'cat-food',
  sortOrder: 1,
  hidden: false,
};

const transportCat: CategoryView = {
  id: 'cat-transport',
  type: 'expense',
  name: 'Di chuyển',
  icon: 'car',
  parentId: null,
  sortOrder: 2,
  hidden: false,
};

const coffeeCat: CategoryView = {
  id: 'cat-coffee',
  type: 'expense',
  name: 'Cà phê',
  icon: 'coffee',
  parentId: null,
  sortOrder: 3,
  hidden: false,
};

const shoppingCat: CategoryView = {
  id: 'cat-shopping',
  type: 'expense',
  name: 'Mua sắm',
  icon: 'shopping-bag',
  parentId: null,
  sortOrder: 4,
  hidden: false,
};

const billsCat: CategoryView = {
  id: 'cat-bills',
  type: 'expense',
  name: 'Hóa đơn',
  icon: 'receipt',
  parentId: null,
  sortOrder: 5,
  hidden: false,
};

const healthCat: CategoryView = {
  id: 'cat-health',
  type: 'expense',
  name: 'Sức khỏe',
  icon: 'heart',
  parentId: null,
  sortOrder: 6,
  hidden: false,
};

const salaryCat: CategoryView = {
  id: 'cat-salary',
  type: 'income',
  name: 'Lương',
  icon: 'wallet',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [
    foodParent,
    eatOutChild,
    transportCat,
    coffeeCat,
    shoppingCat,
    billsCat,
    healthCat,
    salaryCat,
  ],
  recentIds: ['cat-eat-out', 'cat-transport', 'cat-coffee', 'cat-shopping'],
};

function renderEntryPage(route: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[route]}>
          <NavHistoryProvider>
            <UndoSnackbarHost />
            <Routes>
              <Route path="/entries/new" element={<EntryPage />} />
              <Route path="/entries/:id/edit" element={<EntryPage />} />
            </Routes>
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

function setupDefaultApi(wallets: WalletDetailView[] = [vndCash, vndBank]) {
  mockApi({
    'GET /api/me/personal/wallets': { wallets },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/entries': { items: [], nextCursor: null },
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/recurring': { items: [] },
    'GET /api/me/personal/inbox': { items: [] },
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
    'GET /api/me/personal/budgets/impact': { impacts: [] },
  });
}

describe('EntryPage layout redesign', () => {
  it('renders three header tabs including Transfer, selects Transfer on ?type=transfer, and omits transfer tile from Expense grid', async () => {
    const user = userEvent.setup();
    setupDefaultApi();
    renderEntryPage('/entries/new?type=transfer');

    const expenseTab = await screen.findByTestId('entry-tab-expense');
    const incomeTab = screen.getByTestId('entry-tab-income');
    const transferTab = screen.getByTestId('entry-tab-transfer');

    expect(expenseTab).toHaveTextContent('Chi');
    expect(incomeTab).toHaveTextContent('Thu');
    expect(transferTab).toHaveTextContent('Chuyển');
    expect(transferTab).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('entry-wallet-row')).toBeInTheDocument();
    expect(screen.getByTestId('entry-to-wallet-row')).toBeInTheDocument();

    // Switch to Expense and enter amount to inspect the category grid
    await user.click(expenseTab);
    expect(expenseTab).toHaveAttribute('aria-selected', 'true');
    await finishAmount(user, '50000');
    await openCategorySheet(user);

    expect(await screen.findByTestId('category-grid')).toBeInTheDocument();
    expect(screen.queryByTestId('category-tile-transfer')).not.toBeInTheDocument();
  });

  it('shows parent hint on a lone sub-category tile and orders parent before child in the first row', () => {
    const qc = new QueryClient();
    const { rerender } = render(
      <PlatformProvider platform={browserPlatform}>
        <QueryClientProvider client={qc}>
          <CategoryPicker
            type="expense"
            categories={[
              foodParent,
              eatOutChild,
              transportCat,
              coffeeCat,
              shoppingCat,
              billsCat,
              healthCat,
              { ...healthCat, id: 'cat-extra', name: 'Khác 1', sortOrder: 7 },
              { ...healthCat, id: 'cat-extra-2', name: 'Khác 2', sortOrder: 8 },
            ]}
            recentIds={['cat-eat-out', 'cat-transport', 'cat-coffee', 'cat-shopping', 'cat-bills', 'cat-health', 'cat-extra']}
            value={null}
            onChange={vi.fn()}
          />
        </QueryClientProvider>
      </PlatformProvider>,
    );

    const loneTile = screen.getByTestId('category-tile-cat-eat-out');
    expect(loneTile).toHaveTextContent('Ăn ngoài');
    expect(loneTile).toHaveTextContent('Ăn uống');

    // When parent and child are both in the first row, parent comes first and no parent hint is needed
    rerender(
      <PlatformProvider platform={browserPlatform}>
        <QueryClientProvider client={qc}>
          <CategoryPicker
            type="expense"
            categories={[foodParent, eatOutChild, transportCat, coffeeCat]}
            recentIds={['cat-eat-out', 'cat-transport', 'cat-food', 'cat-coffee']}
            value={null}
            onChange={vi.fn()}
          />
        </QueryClientProvider>
      </PlatformProvider>,
    );

    const grid = screen.getByTestId('category-grid');
    const buttons = within(grid).getAllByRole('button');
    expect(buttons[0]).toHaveAttribute('data-testid', 'category-tile-cat-food');
    expect(buttons[1]).toHaveAttribute('data-testid', 'category-tile-cat-eat-out');
    expect(screen.getByTestId('category-tile-cat-eat-out')).not.toHaveTextContent('Ăn uống');
  });

  it('shows recent categories above the open keypad once there is an amount; a tap picks and closes', async () => {
    const user = userEvent.setup();
    setupDefaultApi();
    renderEntryPage('/entries/new?type=expense');

    // B9: the row shows once there is an amount.
    expect(screen.queryByTestId('entry-recent-categories')).not.toBeInTheDocument();
    await user.click(await screen.findByTestId('key-4'));
    const recentBox = await screen.findByTestId('entry-recent-categories');
    expect(recentBox).toHaveTextContent('Danh mục gần đây');
    // Three recent categories, then the "Tất cả" chip that opens the category sheet.
    expect(within(recentBox).getAllByRole('button')).toHaveLength(4);
    expect(within(recentBox).getByTestId('entry-recent-all')).toHaveTextContent('Tất cả');

    await user.click(screen.getByTestId('entry-recent-category-cat-eat-out'));
    // B9: a recent chip picks the category and closes the keypad.
    await waitFor(() => expect(screen.queryByTestId('amount-keypad')).not.toBeInTheDocument());
    const categoryRow = await screen.findByTestId('entry-category-row');
    expect(categoryRow).toHaveTextContent('Ăn ngoài');
    expect(screen.queryByTestId('entry-recent-categories')).not.toBeInTheDocument();
  });

  it('hides recent categories above keypad on mouse layout', async () => {
    mockMedia({ mouse: true });
    setupDefaultApi();
    renderEntryPage('/entries/new?type=expense');

    await screen.findByTestId('amount-input');
    expect(screen.queryByTestId('entry-recent-categories')).not.toBeInTheDocument();
  });

  it('places wallet chip in the amount card and opens the wallet picker', async () => {
    const user = userEvent.setup();
    setupDefaultApi();
    renderEntryPage('/entries/new?type=expense');

    const amountBox = await screen.findByTestId('amount-display-box');
    const walletChip = within(amountBox).getByTestId('entry-wallet-row');
    expect(walletChip).toHaveTextContent('Tiền mặt');

    await user.click(walletChip);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Vietcombank')).toBeInTheDocument();
  });

  // A VND-only user keeps the button (it is how a foreign amount is entered on a VND wallet), but it reads just "₫".
  it('shows a quiet ₫ currency button for VND wallets, whether or not a non-VND wallet exists', async () => {
    setupDefaultApi([vndCash, vndBank]);
    const { unmount } = renderEntryPage('/entries/new?type=expense');

    const amountBox = await screen.findByTestId('amount-display-box');
    expect(await screen.findByTestId('amount-currency-trigger')).toHaveTextContent('₫');
    expect(amountBox).not.toHaveTextContent('VND');
    unmount();

    setupDefaultApi([vndCash, usdWallet]);
    renderEntryPage('/entries/new?type=expense');
    const trigger = await screen.findByTestId('amount-currency-trigger');
    expect(trigger).toHaveTextContent('₫');
    expect(trigger).not.toHaveTextContent('VND');
  });
});
