import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  CategoriesResponse,
  CategoryView,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { finishAmount, pickPeople, clickCategoryTile, openCategorySheet, closeSheet } from '../../test/entry';
import { hideUndo } from '../../components/UndoSnackbarHost';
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

const foodCat: CategoryView = {
  id: 'cat-food',
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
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
  sortOrder: 0,
  hidden: false,
};

const lendCat: CategoryView = {
  id: 'u-1:lend',
  type: 'expense',
  name: 'Cho vay',
  icon: 'hand-coins',
  systemKey: 'lend',
  parentId: null,
  sortOrder: 1,
  hidden: false,
};

const borrowCat: CategoryView = {
  id: 'u-1:borrow',
  type: 'income',
  name: 'Đi vay',
  icon: 'hand-coins',
  systemKey: 'borrow',
  parentId: null,
  sortOrder: 2,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, salaryCat, lendCat, borrowCat],
  recentIds: ['cat-food', 'cat-salary'],
};

const meResp = {
  user: { id: 'u-1', email: 'an@example.com', name: 'An', consentAt: '2026-01-01T00:00:00Z' },
  personalArea: true,
  signIn: { zalo: false },
  mergeRequests: { incoming: [], outgoing: [], joining: [], claim: null },
};

function directTripView(overrides: Partial<TripView> = {}): TripView {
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
      participantId: 'p-me',
      participantPending: false,
      isOrganiser: true,
    },
    people: [
      { id: 'p-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
      { id: 'p-minh', name: 'Minh', status: 'active', isMember: false, bank: 'none' },
      { id: 'p-lan', name: 'Lan', status: 'active', isMember: false, bank: 'none' },
    ],
    balances: { 'p-me': 0, 'p-minh': 0, 'p-lan': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
    ...overrides,
  };
}

function baseRoutes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /api/me': meResp,
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
    'GET /api/trips/t-led': directTripView(),
    'GET /api/trips/t-led/version': { version: 1 },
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

describe('EntryPage — Loan/Debt folded into Split with', () => {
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

  it('shows only Expense and Income tabs and hides lend/borrow link categories from grids', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    const expenseTab = await screen.findByTestId('entry-tab-expense');
    const incomeTab = screen.getByTestId('entry-tab-income');
    expect(expenseTab).toBeInTheDocument();
    expect(incomeTab).toBeInTheDocument();
    expect(screen.queryByTestId('entry-tab-loan-debt')).not.toBeInTheDocument();

    // Finish amount to inspect category grid on Expense
    await finishAmount(user, '50000');
    await openCategorySheet(user);
    expect(await screen.findByTestId('category-tile-cat-food')).toBeInTheDocument();
    expect(screen.queryByTestId('category-tile-u-1:lend')).not.toBeInTheDocument();
    await closeSheet(user);

    // Switch to Income and verify borrow link category is hidden
    await user.click(incomeTab);
    await openCategorySheet(user);
    expect(await screen.findByTestId('category-tile-cat-salary')).toBeInTheDocument();
    expect(screen.queryByTestId('category-tile-u-1:borrow')).not.toBeInTheDocument();
  });

  it('blocks save when people are chosen and note is empty, then sends intent: loan with lend category and note as description when switch is OFF', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(
      baseRoutes({
        'POST /api/trips/t-led/expenses': () =>
          Response.json({ expenseId: 'ex-1' }, { status: 201 }),
        'PUT /api/me/personal/group-links/ex-1': () =>
          Response.json({
            link: {
              walletId: 'w-bank',
              categoryId: 'u-1:lend',
              tagIds: [],
              intent: 'loan',
              excludeFromReports: false,
            },
          }),
      }),
    );

    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '500000');

    // Open the people sheet: the whole row is one button with the user-plus icon
    const peopleSection = await screen.findByTestId('entry-people');
    const chooseBtn = within(peopleSection).getAllByRole('button')[0]!;
    expect(chooseBtn).toBeInTheDocument();
    await user.click(chooseBtn);

    // Pick Minh and turn OFF "I'm part of this"
    await user.click(await screen.findByRole('button', { name: 'Add Minh' }));
    const partOfThisSwitch = await screen.findByTestId('split-part-of-this-switch');
    expect(partOfThisSwitch).toHaveAttribute('aria-checked', 'true');
    await user.click(partOfThisSwitch);
    expect(partOfThisSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(screen.getByRole('button', { name: 'Done' }));

    // Split row restates lent result in plain words with success tone
    const outcome = await screen.findByTestId('entry-outcome');
    expect(outcome).toHaveTextContent('Minh owes you 500.000₫');
    expect(within(peopleSection).getByText('Lent · not counted as spending')).toBeInTheDocument();

    // Note is required when splitting; save is disabled with reason
    expect(screen.getByText('What for')).toBeInTheDocument();
    expect(screen.getByTestId('entry-note-required-hint')).toHaveTextContent(
      'So Minh knows what this loan was for',
    );
    const saveBtn = screen.getByTestId('entry-save-btn');
    expect(saveBtn).toBeDisabled();
    expect(saveBtn).toHaveTextContent('Save · Lent 500.000₫ to Minh');

    // Type note -> save becomes enabled and sends intent: 'loan', lend category, and note as description
    await user.type(screen.getByTestId('entry-note-input'), 'Rent deposit');
    expect(screen.queryByTestId('entry-note-required-hint')).not.toBeInTheDocument();
    expect(saveBtn).not.toBeDisabled();

    await user.click(saveBtn);

    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/ex-1'),
      ).toBe(true);
    });

    const postCall = calls.find((c) => c.method === 'POST' && c.path === '/api/trips/t-led/expenses');
    const putCall = calls.find((c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/ex-1');

    expect(postCall?.body).toMatchObject({
      description: 'Rent deposit',
      amount: 500_000,
      payerId: 'p-me',
      entries: [{ participantId: 'p-minh', value: 1 }],
    });
    expect(putCall?.body).toMatchObject({
      intent: 'loan',
      categoryId: 'u-1:lend',
      walletId: 'w-bank',
    });
  });

  it('Income tab + person means borrowed (flipped, switch hidden) and saves with borrow category', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(
      baseRoutes({
        'POST /api/trips/t-led/expenses': () =>
          Response.json({ expenseId: 'ex-2' }, { status: 201 }),
        'PUT /api/me/personal/group-links/ex-2': () =>
          Response.json({
            link: {
              walletId: 'w-bank',
              categoryId: 'u-1:borrow',
              tagIds: [],
              intent: 'loan',
              excludeFromReports: false,
            },
          }),
      }),
    );

    renderAt(<App />, { route: '/entries/new?type=income' });

    await finishAmount(user, '300000');

    const peopleSection = await screen.findByTestId('entry-people');
    expect(within(peopleSection).getByText('From whom')).toBeInTheDocument();

    // Open people sheet: switch must be hidden on Income
    await user.click(within(peopleSection).getAllByRole('button')[0]!);
    expect(screen.queryByTestId('split-part-of-this-switch')).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Add Minh' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    // Outcome restates borrowed with danger tone
    const outcome = await screen.findByTestId('entry-outcome');
    expect(outcome).toHaveTextContent('You owe Minh 300.000₫');
    expect(within(peopleSection).getByText('Borrowed')).toBeInTheDocument();

    const saveBtn = screen.getByTestId('entry-save-btn');
    expect(saveBtn).toHaveTextContent('Save · Borrowed 300.000₫ from Minh');
    expect(saveBtn).toBeDisabled();

    await user.type(screen.getByTestId('entry-note-input'), 'Emergency cash');
    expect(saveBtn).not.toBeDisabled();
    await user.click(saveBtn);

    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/ex-2'),
      ).toBe(true);
    });

    const postCall = calls.find((c) => c.method === 'POST' && c.path === '/api/trips/t-led/expenses');
    const putCall = calls.find((c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/ex-2');

    expect(postCall?.body).toMatchObject({
      description: 'Emergency cash',
      amount: 300_000,
      payerId: 'p-minh',
      entries: [{ participantId: 'p-me', value: 1 }],
    });
    expect(putCall?.body).toMatchObject({
      intent: 'loan',
      categoryId: 'u-1:borrow',
      walletId: 'w-bank',
    });
  });

  it('editing an existing borrowed loan opens Income tab with person chosen and PATCHes on save', async () => {
    const user = userEvent.setup();

    const existingExpense = {
      id: 'ex-borrow-1',
      rootId: 'ex-borrow-1',
      description: 'Old loan',
      amount: 200_000,
      spentOn: '2026-11-10',
      payerId: 'p-minh',
      mode: 'equal' as const,
      shares: [{ participantId: 'p-me', amount: 200_000, inputValue: 1 }],
      categoryKey: null,
      note: null,
      status: 'approved' as const,
      rejectReason: null,
      disabledByName: null,
      createdById: 'u-1',
      createdAt: '2026-11-10T00:00:00Z',
    };

    const { calls } = mockApi(
      baseRoutes({
        'GET /api/trips/t-led': directTripView({ expenses: [existingExpense] }),
        'GET /api/me/personal/transactions': {
          rows: [],
          groupRows: [
            {
              id: 'ex-borrow-1',
              rootId: 'ex-borrow-1',
              tripId: 't-led',
              tripName: 'Quick expenses',
              description: 'Old loan',
              date: '2026-11-10',
              amount: 200_000,
              currency: 'VND',
              link: {
                intent: 'loan',
                categoryId: 'u-1:borrow',
                walletId: 'w-bank',
                tagIds: [],
                excludeFromReports: false,
              },
            },
          ],
        },
        'PATCH /api/trips/t-led/expenses/ex-borrow-1': () =>
          Response.json({ expenseId: 'ex-borrow-1' }),
        'PUT /api/me/personal/group-links/ex-borrow-1': () =>
          Response.json({
            link: {
              walletId: 'w-bank',
              categoryId: 'u-1:borrow',
              tagIds: [],
              intent: 'loan',
              excludeFromReports: false,
            },
          }),
      }),
    );

    renderAt(<App />, { route: '/entries/ex-borrow-1/edit?group=1' });

    const incomeTab = await screen.findByTestId('entry-tab-income');
    await waitFor(() => {
      expect(incomeTab).toHaveAttribute('aria-selected', 'true');
    });

    const outcome = await screen.findByTestId('entry-outcome');
    expect(outcome).toHaveTextContent('You owe Minh 200.000₫');
    expect(screen.getByTestId('entry-note-input')).toHaveValue('Old loan');

    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'PATCH' && c.path === '/api/trips/t-led/expenses/ex-borrow-1'),
      ).toBe(true);
    });
    const patchCall = calls.find(
      (c) => c.method === 'PATCH' && c.path === '/api/trips/t-led/expenses/ex-borrow-1',
    );
    expect(patchCall?.body).toMatchObject({
      description: 'Old loan',
      amount: 200_000,
      payerId: 'p-minh',
    });
  });

  it('"Paid by" Minh: you stay in the split, the wallet is not used, and it saves with Minh as payer', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(
      baseRoutes({
        'POST /api/trips/t-led/expenses': () =>
          Response.json({ expenseId: 'ex-1' }, { status: 201 }),
        'PUT /api/me/personal/group-links/ex-1': () =>
          Response.json({
            link: { walletId: 'w-bank', categoryId: 'cat-food', tagIds: [], intent: 'shared', excludeFromReports: false },
          }),
      }),
    );

    renderAt(<App />, { route: '/entries/new' });
    await finishAmount(user, '300000');
    await clickCategoryTile(user, 'category-tile-cat-food');

    // Switch off first: picking another payer turns it back on and locks it.
    await user.click(within(await screen.findByTestId('entry-people')).getAllByRole('button')[0]!);
    await user.click(await screen.findByRole('button', { name: 'Add Minh' }));
    await user.click(await screen.findByTestId('split-part-of-this-switch'));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    const chip = await screen.findByTestId('entry-payer-chip');
    expect(chip).toHaveTextContent('Paid byYou');
    await user.click(chip);
    await user.click(await screen.findByTestId('entry-payer-option-p-minh'));
    expect(screen.getByTestId('entry-payer-chip')).toHaveTextContent('Paid byMinh');

    expect(screen.getByTestId('entry-outcome')).toHaveTextContent('Minh paid · You owe Minh 150.000₫');
    expect(screen.getByTestId('entry-wallet-row')).toHaveTextContent('Not from a wallet');

    await user.click(within(screen.getByTestId('entry-people')).getAllByRole('button')[0]!);
    const sw = await screen.findByTestId('split-part-of-this-switch');
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw).toBeDisabled();
    expect(screen.getByText("On: Minh paid, so you're in it")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));

    await user.type(screen.getByTestId('entry-note-input'), 'Dinner');
    const saveBtn = screen.getByTestId('entry-save-btn');
    expect(saveBtn).toHaveTextContent('Save · You owe Minh 150.000₫');
    await user.click(saveBtn);

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/ex-1')).toBe(true);
    });
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/trips/t-led/expenses')?.body).toMatchObject({
      amount: 300_000,
      payerId: 'p-minh',
      entries: [
        { participantId: 'p-me', value: 1 },
        { participantId: 'p-minh', value: 1 },
      ],
    });
    expect(calls.find((c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/ex-1')?.body).toMatchObject({
      intent: 'shared',
      categoryId: 'cat-food',
    });
  });

  it('"Paid by" back to You restores the normal split', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });
    await finishAmount(user, '300000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    await user.click(within(await screen.findByTestId('entry-people')).getAllByRole('button')[0]!);
    await user.click(await screen.findByRole('button', { name: 'Add Minh' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    await user.click(await screen.findByTestId('entry-payer-chip'));
    await user.click(await screen.findByTestId('entry-payer-option-p-minh'));
    await user.click(screen.getByTestId('entry-payer-chip'));
    await user.click(await screen.findByTestId('entry-payer-option-p-me'));

    expect(screen.getByTestId('entry-payer-chip')).toHaveTextContent('Paid byYou');
    expect(screen.getByTestId('entry-outcome')).toHaveTextContent('Minh owes you 150.000₫');
    expect(screen.getByTestId('entry-wallet-row')).not.toHaveTextContent('Not from a wallet');
  });

  it('requires note for shared splits too', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '100000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    await pickPeople(user, ['Minh']);

    const saveBtn = screen.getByTestId('entry-save-btn');
    expect(saveBtn).toBeDisabled();
    expect(screen.getByTestId('entry-note-required-hint')).toHaveTextContent(
      'Required when you split, so Minh can tell what it was for',
    );
  });
});
