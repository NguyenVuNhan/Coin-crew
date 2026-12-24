import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CategoriesResponse, CategoryView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { finishAmount, clickCategoryTile, openCategorySheet } from '../../test/entry';
import { hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { App } from '../../App';

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Techcombank',
  currency: 'VND',
  balance: 2_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 2_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 2_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

const stockFoodCat: CategoryView = {
  id: 'u-1:food',
  type: 'expense',
  name: 'Ăn uống',
  systemKey: 'food',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const renamedFoodDiningCat: CategoryView = {
  id: 'u-1:food-dining',
  type: 'expense',
  name: 'Cơm trưa văn phòng',
  systemKey: 'food-dining',
  icon: 'utensils-crossed',
  parentId: 'u-1:food',
  sortOrder: 1,
  hidden: false,
};

const stockSalaryCat: CategoryView = {
  id: 'u-1:salary',
  type: 'income',
  name: 'Lương',
  icon: 'wallet',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [stockFoodCat, renamedFoodDiningCat, stockSalaryCat],
  recentIds: ['u-1:food', 'u-1:food-dining', 'u-1:salary'],
};

const meResp = {
  user: { id: 'u-1', email: 'an@example.com', name: 'An', consentAt: '2026-01-01T00:00:00Z' },
  personalArea: true,
  signIn: { zalo: false },
  mergeRequests: { incoming: [], outgoing: [], joining: [], claim: null },
};

function baseRoutes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /api/me': meResp,
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
    'GET /api/me/people/candidates': [],
    'GET /api/me/personal/wallets': { wallets: [bankWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/summary': {
      month: '2026-11',
      totalVnd: 2_000_000,
      spentVnd: 0,
      incomeVnd: 0,
      hasUnvaluedForeign: false,
    },
    'GET /api/me/personal/transactions': { rows: [] },
    'GET /api/me/people/summary': { people: [], incomplete: false },
    'GET /api/me/personal/group-settings': {
      settings: { defaultGroupCategoryId: null, countLoans: false },
    },
    'GET /api/me/personal/balance-checks': { walletIds: [] },
    ...overrides,
  };
}

describe('EntryPage — wording and save feedback (clarify)', () => {
  beforeEach(() => {
    setLang('en');
    localStorage.clear();
  });

  afterEach(() => {
    act(() => {
      hideUndo();
    });
    vi.restoreAllMocks();
  });

  it('shows English stock category names when unrenamed and keeps user-renamed names', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '45000');
    await openCategorySheet(user);

    const foodTile = await screen.findByTestId('category-tile-u-1:food');
    expect(foodTile).toHaveTextContent('Food & drink');

    const renamedTile = screen.getByTestId('category-tile-u-1:food-dining');
    expect(renamedTile).toHaveTextContent('Cơm trưa văn phòng');

    // Open All-categories sheet and verify both labels there too
    await user.click(screen.getByTestId('category-more'));
    const sheetList = await screen.findByTestId('category-sheet-list');
    expect(within(sheetList).getByTestId('category-option-u-1:food')).toHaveTextContent('Food & drink');
    expect(within(sheetList).getByTestId('category-option-u-1:food-dining')).toHaveTextContent(
      'Cơm trưa văn phòng',
    );

    // Select stock food from the sheet; folded category line and Save button show "Food & drink"
    await user.click(within(sheetList).getByTestId('category-option-u-1:food'));
    expect(await screen.findByTestId('entry-category-row')).toHaveTextContent('Food & drink');
    expect(screen.getByTestId('entry-save-btn')).toHaveTextContent('Save 45.000₫ · Food & drink');
  });

  it('shows disabled-Save reason when no amount is entered on Expense and Income', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await screen.findByTestId('amount-keypad');
    await user.keyboard('{Escape}');

    const reason = await screen.findByTestId('entry-save-disabled-reason');
    expect(reason).toHaveTextContent('Enter an amount');
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();

    // Also on Income
    await user.click(screen.getByTestId('entry-tab-income'));
    const incomeReason = await screen.findByTestId('entry-save-disabled-reason');
    expect(incomeReason).toHaveTextContent('Enter an amount');
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();
  });

  it('removes More-details toggle and shows exclude switch with hint directly in details', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '50000');
    await clickCategoryTile(user, 'category-tile-u-1:food');

    expect(screen.queryByTestId('entry-more-details-toggle')).toBeNull();
    const excludeSwitch = await screen.findByTestId('entry-exclude-switch');
    expect(excludeSwitch).toBeInTheDocument();
    expect(screen.getByText('Budgets leave it out too')).toBeInTheDocument();
  });

  it('shows All / Tất cả on the category-more tile in en and vi', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '50000');
    await openCategorySheet(user);
    expect(await screen.findByTestId('category-more')).toHaveTextContent('All');

    act(() => {
      setLang('vi');
    });
    expect(screen.getByTestId('category-more')).toHaveTextContent('Tất cả');
  });
});
