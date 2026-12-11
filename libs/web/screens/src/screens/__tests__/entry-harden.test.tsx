import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CategoriesResponse, CategoryView, WalletDetailView } from '@cc/core';
import { setLang, t } from '@cc/web-i18n';
import { todayLocal } from '@cc/web-util/localDate';
import { mockApi, renderAt } from '../../test/render';
import { finishAmount } from '../../test/entry';
import { mockMedia } from '../../test/media';
import { hideUndo } from '../../components/UndoSnackbarHost';
import { formatDetailsFoldSummary } from '../EntryPage';
import { entryDraftKey } from '../entry/entryDraft';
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

const cashWallet: WalletDetailView = {
  id: 'w-cash',
  name: 'Cash',
  currency: 'VND',
  balance: 500_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 500_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 500_000,
  icon: null,
  sortOrder: 1,
  archived: false,
  entryCount: 0,
};

const foodCat: CategoryView = {
  id: 'u-1:food',
  type: 'expense',
  name: 'Ăn uống',
  systemKey: 'food',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const salaryCat: CategoryView = {
  id: 'u-1:salary',
  type: 'income',
  name: 'Lương',
  systemKey: 'salary',
  icon: 'wallet',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, salaryCat],
  recentIds: ['u-1:food', 'u-1:salary'],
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
    'GET /api/me/personal/wallets': { wallets: [bankWallet, cashWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/summary': {
      month: '2026-11',
      totalVnd: 2_500_000,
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

describe('EntryPage — trim leftovers and harden (Task 5)', () => {
  beforeEach(() => {
    setLang('en');
    localStorage.clear();
    act(() => {
      hideUndo();
    });
  });

  afterEach(() => {
    act(() => {
      hideUndo();
    });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('1. folded details summary omits "No note" when Note row is visible and shows date + time instead', async () => {
    const today = todayLocal(new Date());
    expect(
      formatDetailsFoldSummary({
        date: today,
        time: '14:23',
        note: '',
        includeWallet: false,
        includeNote: false,
        translate: t,
      }),
    ).toBe('Today · 14:23');

    expect(
      formatDetailsFoldSummary({
        date: today,
        time: '14:23',
        note: '',
        includeWallet: false,
        includeNote: true,
        translate: t,
      }),
    ).toBe('Today · No note');

    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '50000');
    await user.click(await screen.findByTestId('category-tile-u-1:food'));

    const foldDetails = await screen.findByTestId('entry-fold-details');
    expect(foldDetails).not.toHaveTextContent('No note');
    expect(foldDetails).toHaveTextContent(/Today · \d{2}:\d{2}/);
  });

  it('2. tags row shows "Add tags" placeholder in muted style and toggles down/up chevron inline', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '50000');
    await user.click(await screen.findByTestId('category-tile-u-1:food'));
    await user.click(await screen.findByTestId('entry-fold-details'));

    const tagsRow = await screen.findByTestId('entry-row-field-tags');
    expect(tagsRow).toHaveAttribute('aria-expanded', 'false');
    expect(tagsRow).toHaveTextContent('Add tags');
    expect(tagsRow.querySelector('.text-muted-foreground')).not.toBeNull();

    await user.click(tagsRow);
    expect(tagsRow).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByPlaceholderText('Add tag...')).toBeInTheDocument();
  });

  it('3. touch Save label reads "Choose a category", focuses category grid on tap, and returns to summary after pick', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '50000');

    const saveBtn = await screen.findByTestId('entry-save-btn');
    expect(saveBtn).toHaveTextContent('Choose a category');

    await user.click(saveBtn);
    const foodTile = await screen.findByTestId('category-tile-u-1:food');
    expect(document.activeElement).toBe(foodTile);

    await user.click(foodTile);
    expect(screen.getByTestId('entry-save-btn')).toHaveTextContent('Save 50.000₫ · Food & drink');
  });

  it('4. create screen renders an sr-only h1 that follows the active tab in en and vi', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    const heading = await screen.findByRole('heading', { level: 1 });
    expect(heading).toHaveClass('sr-only');
    expect(heading).toHaveTextContent('New expense');

    await user.click(screen.getByTestId('entry-tab-income'));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New income');

    await user.click(screen.getByTestId('entry-tab-transfer'));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New transfer');

    act(() => {
      setLang('vi');
    });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Chuyển tiền mới');
  });

  it('5a. draft banner restores unsaved entry on Continue and deletes it on Start over', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      entryDraftKey('expense'),
      JSON.stringify({
        savedAt: Date.now() - 60_000,
        primaryExpr: '75000',
        categoryId: 'u-1:food',
        note: 'Bún bò',
        dateTime: '2026-12-06T12:00',
        walletId: 'w-bank',
        chosenPeopleIds: [],
        iAmPartOfThis: true,
        pickedGroupId: null,
      }),
    );

    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new?type=expense' });

    const banner = await screen.findByTestId('entry-draft-banner');
    expect(banner).toHaveTextContent('Continue your unsaved entry?');

    await user.click(within(banner).getByTestId('entry-draft-continue'));
    expect(screen.queryByTestId('entry-draft-banner')).toBeNull();
    expect(screen.getByTestId('amount-display')).toHaveTextContent('75.000');

    // Re-open with a fresh draft and test Start over
    localStorage.setItem(
      entryDraftKey('income'),
      JSON.stringify({
        savedAt: Date.now() - 60_000,
        primaryExpr: '200000',
        categoryId: 'u-1:salary',
        note: 'Bonus',
        dateTime: '2026-12-06T12:00',
        walletId: 'w-bank',
        chosenPeopleIds: [],
        iAmPartOfThis: true,
        pickedGroupId: null,
      }),
    );

    await user.click(screen.getByTestId('entry-tab-income'));
    // Since primaryExpr is non-empty from restored expense, clear it? Instead render fresh at income:
    renderAt(<App />, { route: '/entries/new?type=income' });
    const incomeBanner = await screen.findByTestId('entry-draft-banner');
    await user.click(within(incomeBanner).getByTestId('entry-draft-discard'));
    expect(screen.queryByTestId('entry-draft-banner')).toBeNull();
    expect(localStorage.getItem(entryDraftKey('income'))).toBeNull();
  });

  it('5b. debounced draft is written while editing, cleared on save, and page works when localStorage throws', async () => {
    const user = userEvent.setup();
    const postSpy = vi.fn(() =>
      Response.json(
        {
          entries: [
            {
              id: 'e-new',
              type: 'expense',
              walletId: 'w-bank',
              amount: 50000,
              currency: 'VND',
              categoryId: 'u-1:food',
              date: todayLocal(new Date()),
              time: '12:00',
              note: null,
              tags: [],
              excludeFromReports: false,
              createdAt: '2026-12-06T12:00:00Z',
            },
          ],
        },
        { status: 201 },
      ),
    );
    mockApi(
      baseRoutes({
        'POST /api/me/personal/transactions': postSpy,
      }),
    );

    renderAt(<App />, { route: '/entries/new?type=expense' });
    await finishAmount(user, '50000');

    // Wait for ~500ms debounce to persist draft
    await waitFor(
      () => {
        const raw = localStorage.getItem(entryDraftKey('expense'));
        expect(raw).not.toBeNull();
        expect(JSON.parse(raw!).primaryExpr).toBe('50000');
      },
      { timeout: 1500 },
    );

    await user.click(await screen.findByTestId('category-tile-u-1:food'));
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem(entryDraftKey('expense'))).toBeNull();

    // Now make localStorage throw on getItem/setItem/removeItem and verify page still works
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    renderAt(<App />, { route: '/entries/new?type=expense' });
    expect(await screen.findByTestId('amount-display')).toBeInTheDocument();
  });

  it('6. Ctrl+Enter triggers Save; "Save & add" saves and opens a fresh form', async () => {
    const user = userEvent.setup();
    mockMedia({ mouse: true });
    const postSpy = vi.fn(() =>
      Response.json(
        {
          entries: [
            {
              id: 'e-123',
              type: 'expense',
              walletId: 'w-bank',
              amount: 40000,
              currency: 'VND',
              categoryId: 'u-1:food',
              date: todayLocal(new Date()),
              time: '12:00',
              note: null,
              tags: [],
              excludeFromReports: false,
              createdAt: '2026-12-06T12:00:00Z',
            },
          ],
        },
        { status: 201 },
      ),
    );
    mockApi(
      baseRoutes({
        'POST /api/me/personal/transactions': postSpy,
      }),
    );

    renderAt(<App />, { route: '/entries/new?type=expense' });

    const amountInput = await screen.findByTestId('amount-input');
    await user.type(amountInput, '40000');
    await user.click(await screen.findByTestId('category-tile-u-1:food'));

    fireEvent.keyDown(amountInput, { key: 'Enter', ctrlKey: true });

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));

    const undo = await screen.findByRole('button', { name: 'Undo' });
    expect(undo.closest('.fsl-snackbar')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Add another' })).not.toBeInTheDocument();
  });

  it('7. "Save & add" saves, then opens a fresh form of the same type', async () => {
    const user = userEvent.setup();
    mockMedia({ mouse: true });
    const postSpy = vi.fn(() =>
      Response.json(
        {
          entries: [
            {
              id: 'e-124',
              type: 'expense',
              walletId: 'w-bank',
              amount: 40000,
              currency: 'VND',
              categoryId: 'u-1:food',
              date: todayLocal(new Date()),
              time: '12:00',
              note: null,
              tags: [],
              excludeFromReports: false,
              createdAt: '2026-12-06T12:00:00Z',
            },
          ],
        },
        { status: 201 },
      ),
    );
    mockApi(baseRoutes({ 'POST /api/me/personal/transactions': postSpy }));

    renderAt(<App />, { route: '/entries/new?type=expense' });

    const amountInput = await screen.findByTestId('amount-input');
    await user.type(amountInput, '40000');
    await user.click(await screen.findByTestId('category-tile-u-1:food'));
    await user.click(screen.getByTestId('entry-save-add-btn'));

    await waitFor(() => expect(postSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('New expense'));
    await waitFor(() => expect(screen.getByTestId('amount-input')).toHaveValue(''));
  });
});
