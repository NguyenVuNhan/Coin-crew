import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  CategoriesResponse,
  CategoryView,
  TripListItem,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { finishAmount } from '../../test/entry';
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

const usdWallet: WalletDetailView = {
  id: 'w-usd',
  name: 'USD Card',
  currency: 'USD',
  balance: 10_000,
  isDefault: false,
  kind: 'everyday',
  startAmount: 10_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 250_000_000,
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

const myGroupsList: TripListItem[] = [
  { id: 'g-dalat', name: 'Đà Lạt 2026', archived: false, myBalance: 0, preset: 'trip' },
  { id: 'g-badminton', name: 'Cầu lông T5', archived: false, myBalance: 0, preset: 'sport' },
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
      participantId: 'p-me',
      participantPending: false,
      isOrganiser: true,
    },
    people: [
      { id: 'p-me', name: 'An', status: 'active', isMember: true, bank: 'none' },
      { id: 'p-minh', name: 'Minh', status: 'active', isMember: false, bank: 'none' },
    ],
    balances: { 'p-me': 0, 'p-minh': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
  };
}

function dalatTripView(overrides: Partial<TripView> = {}): TripView {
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
      { id: 'gp-hoa', name: 'Hoa', status: 'active', isMember: false, bank: 'none' },
      { id: 'gp-left', name: 'LeftGuy', status: 'left', isMember: false, bank: 'none' },
    ],
    balances: { 'gp-me': 0, 'gp-minh': 0, 'gp-lan': 0, 'gp-hoa': 0, 'gp-left': 0 },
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
    'GET /api/trips': myGroupsList,
    'GET /api/trips/t-led': directTripView(),
    'GET /api/trips/t-led/version': { version: 1 },
    'GET /api/trips/g-dalat': dalatTripView(),
    'GET /api/trips/g-dalat/version': { version: 1 },
    'GET /api/me/people/candidates': [],
    'GET /api/me/personal/wallets': { wallets: [bankWallet, usdWallet] },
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

async function openPeopleSheet(user: ReturnType<typeof userEvent.setup>) {
  const peopleSection = await screen.findByTestId('entry-people');
  const openBtn = within(peopleSection).getByRole('button');
  await user.click(openBtn);
}

describe('EntryPage — Split with one of my groups', () => {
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

  it('shows active groups in the people sheet and filters them by the sheet search box', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '200000');
    await openPeopleSheet(user);

    const pills = await screen.findAllByTestId('split-group-pill');
    expect(pills).toHaveLength(2);
    expect(pills[0]).toHaveTextContent('Đà Lạt 2026');
    expect(pills[0]).toHaveAttribute('aria-pressed', 'false');
    expect(pills[1]).toHaveTextContent('Cầu lông T5');

    // Search filters groups using word-start matching
    const searchInput = screen.getByLabelText('Add people');
    await user.type(searchInput, 'cầu');

    const filtered = screen.getAllByTestId('split-group-pill');
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toHaveTextContent('Cầu lông T5');
  });

  it('picking a group ticks all active members (excluding me and left), hides add-new, and unticking one updates the summary', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '300000');
    await user.click(await screen.findByTestId('category-tile-cat-food'));
    await openPeopleSheet(user);

    const pills = await screen.findAllByTestId('split-group-pill');
    await user.click(pills[0]!);

    const membersSection = await screen.findByTestId('split-group-members');
    expect(within(membersSection).getByText("Who's in · 4 of 4 incl. you")).toBeInTheDocument();
    expect(within(membersSection).getByTestId('split-group-toggle-all')).toHaveTextContent('Clear all');

    const checkboxes = within(membersSection).getAllByTestId('split-group-member');
    expect(checkboxes).toHaveLength(3);
    for (const cb of checkboxes) {
      expect(cb).toHaveAttribute('aria-pressed', 'true');
    }
    expect(within(membersSection).queryByText('An')).not.toBeInTheDocument();
    expect(within(membersSection).queryByText('LeftGuy')).not.toBeInTheDocument();

    // Searching while a group is picked does not offer "add someone new"
    const searchInput = screen.getByLabelText('Add people');
    await user.type(searchInput, 'NewPerson');
    expect(screen.queryByTestId('split-add-name')).not.toBeInTheDocument();
    await user.clear(searchInput);

    // Close sheet -> summary shows everyone (4)
    await user.click(screen.getByRole('button', { name: 'Done' }));
    const peopleSection = screen.getByTestId('entry-people');
    expect(within(peopleSection).getByTestId('entry-outcome')).toHaveTextContent(
      'Đà Lạt 2026 · everyone (4)',
    );
    expect(
      within(peopleSection).getByText('Your share 75.000₫ · they owe you 225.000₫'),
    ).toBeInTheDocument();

    // Reopen sheet and untick Hoa -> summary updates to 3 of 4 and 100k / 200k
    await openPeopleSheet(user);
    const reopenedMembers = await screen.findByTestId('split-group-members');
    await user.click(within(reopenedMembers).getByRole('button', { name: 'Hoa' }));
    expect(within(reopenedMembers).getByText("Who's in · 3 of 4 incl. you")).toBeInTheDocument();
    expect(within(reopenedMembers).getByTestId('split-group-toggle-all')).toHaveTextContent(
      'Select all',
    );
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(within(peopleSection).getByTestId('entry-outcome')).toHaveTextContent(
      'Đà Lạt 2026 · 3 of 4',
    );
    expect(
      within(peopleSection).getByText('Your share 100.000₫ · they owe you 200.000₫'),
    ).toBeInTheDocument();

    // Note is required with "the group" reason, and save label names the group
    expect(screen.getByTestId('entry-note-required-hint')).toHaveTextContent(
      'Required when you split, so the group can tell what it was for',
    );
    const saveBtn = screen.getByTestId('entry-save-btn');
    expect(saveBtn).toBeDisabled();
    expect(saveBtn).toHaveTextContent('Add 300.000₫ to Đà Lạt 2026');
  });

  it('saves a shared group expense to the group trip id with payer = my participant id and no categoryKey', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(
      baseRoutes({
        'POST /api/trips/g-dalat/expenses': () =>
          Response.json({ expenseId: 'gexp-1' }, { status: 201 }),
        'PUT /api/me/personal/group-links/gexp-1': () =>
          Response.json({
            link: {
              walletId: 'w-bank',
              categoryId: 'cat-food',
              tagIds: [],
              intent: 'shared',
              excludeFromReports: false,
            },
          }),
      }),
    );

    renderAt(<App />, { route: '/entries/new' });
    await finishAmount(user, '400000');
    await user.click(await screen.findByTestId('category-tile-cat-food'));

    await openPeopleSheet(user);
    const pills = await screen.findAllByTestId('split-group-pill');
    await user.click(pills[0]!);
    await screen.findByTestId('split-group-members');
    await user.click(screen.getByRole('button', { name: 'Done' }));

    await user.type(screen.getByTestId('entry-note-input'), 'Bữa tối Đà Lạt');
    const saveBtn = screen.getByTestId('entry-save-btn');
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'POST' && c.path === '/api/trips/g-dalat/expenses'),
      ).toBe(true);
    });

    const postCall = calls.find(
      (c) => c.method === 'POST' && c.path === '/api/trips/g-dalat/expenses',
    )!;
    const body = postCall.body as Record<string, unknown>;
    expect(body.description).toBe('Bữa tối Đà Lạt');
    expect(body.amount).toBe(400_000);
    expect(body.payerId).toBe('gp-me');
    expect(body.mode).toBe('equal');
    expect(body.categoryKey).toBeUndefined();
    expect(body.entries).toEqual([
      { participantId: 'gp-me', value: 1 },
      { participantId: 'gp-minh', value: 1 },
      { participantId: 'gp-lan', value: 1 },
      { participantId: 'gp-hoa', value: 1 },
    ]);

    const putCall = calls.find(
      (c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/gexp-1',
    )!;
    expect(putCall.body).toMatchObject({
      intent: 'shared',
      categoryId: 'cat-food',
      walletId: 'w-bank',
    });
  });

  it('with "I\'m part of this" switch OFF, sends intent: loan and excludes me from entries', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(
      baseRoutes({
        'POST /api/trips/g-dalat/expenses': () =>
          Response.json({ expenseId: 'gexp-2' }, { status: 201 }),
        'PUT /api/me/personal/group-links/gexp-2': () =>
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
    await finishAmount(user, '300000');

    await openPeopleSheet(user);
    const pills = await screen.findAllByTestId('split-group-pill');
    await user.click(pills[0]!);
    const membersSection = await screen.findByTestId('split-group-members');

    // Turn OFF "I'm part of this" -> heading drops "incl. you"
    await user.click(screen.getByTestId('split-part-of-this-switch'));
    expect(within(membersSection).getByText("Who's in · 3 of 3")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));

    const peopleSection = screen.getByTestId('entry-people');
    expect(within(peopleSection).getByTestId('entry-outcome')).toHaveTextContent(
      'Đà Lạt 2026 · everyone (3)',
    );
    expect(within(peopleSection).getByText('They owe you all 300.000₫')).toBeInTheDocument();

    await user.type(screen.getByTestId('entry-note-input'), 'Vé cáp treo');
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'POST' && c.path === '/api/trips/g-dalat/expenses'),
      ).toBe(true);
    });

    const postCall = calls.find(
      (c) => c.method === 'POST' && c.path === '/api/trips/g-dalat/expenses',
    )!;
    const body = postCall.body as Record<string, unknown>;
    expect(body.payerId).toBe('gp-me');
    expect(body.entries).toEqual([
      { participantId: 'gp-minh', value: 1 },
      { participantId: 'gp-lan', value: 1 },
      { participantId: 'gp-hoa', value: 1 },
    ]);

    const putCall = calls.find(
      (c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/gexp-2',
    )!;
    expect(putCall.body).toMatchObject({
      intent: 'loan',
      categoryId: 'u-1:lend',
      walletId: 'w-bank',
    });
  });

  it('lets a group split use another mode (Shares) and saves that mode with its values', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(
      baseRoutes({
        'POST /api/trips/g-dalat/expenses': () =>
          Response.json({ expenseId: 'gexp-1' }, { status: 201 }),
        'PUT /api/me/personal/group-links/gexp-1': () =>
          Response.json({
            link: { walletId: 'w-bank', categoryId: 'cat-food', tagIds: [], intent: 'shared', excludeFromReports: false },
          }),
      }),
    );

    renderAt(<App />, { route: '/entries/new' });
    await finishAmount(user, '500000');
    await user.click(await screen.findByTestId('category-tile-cat-food'));
    await openPeopleSheet(user);
    await user.click((await screen.findAllByTestId('split-group-pill'))[0]!);
    await screen.findByTestId('split-group-members');
    await user.click(screen.getByRole('button', { name: 'Done' }));

    // The same "Split" line as a split with people, for the group's members.
    await user.click(await screen.findByTestId('entry-split-fold'));
    await user.click(screen.getByRole('radio', { name: 'Shares' }));
    const minhInput = within(screen.getByTestId('entry-split-row-gp-minh')).getByRole('textbox');
    await user.clear(minhInput);
    await user.type(minhInput, '2');

    // Me 1 + Minh 2 + Lan 1 + Hoa 1 = 5 shares of 500.000₫ → my share 100.000₫.
    expect(screen.getByTestId('entry-people')).toHaveTextContent('100.000₫');

    await user.type(screen.getByTestId('entry-note-input'), 'Phòng');
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/trips/g-dalat/expenses')).toBe(true);
    });
    const body = calls.find((c) => c.method === 'POST' && c.path === '/api/trips/g-dalat/expenses')!
      .body as Record<string, unknown>;
    expect(body.mode).toBe('shares');
    // Shares go to the API scaled by 100 (as for a split with people).
    expect(body.entries).toEqual([
      { participantId: 'gp-me', value: 100 },
      { participantId: 'gp-minh', value: 200 },
      { participantId: 'gp-lan', value: 100 },
      { participantId: 'gp-hoa', value: 100 },
    ]);
  });

  it('a group member as "Paid by" saves the group expense with that member as payer', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(
      baseRoutes({
        'POST /api/trips/g-dalat/expenses': () =>
          Response.json({ expenseId: 'gexp-1' }, { status: 201 }),
        'PUT /api/me/personal/group-links/gexp-1': () =>
          Response.json({
            link: { walletId: 'w-bank', categoryId: 'cat-food', tagIds: [], intent: 'shared', excludeFromReports: false },
          }),
      }),
    );

    renderAt(<App />, { route: '/entries/new' });
    await finishAmount(user, '400000');
    await user.click(await screen.findByTestId('category-tile-cat-food'));
    await openPeopleSheet(user);
    await user.click((await screen.findAllByTestId('split-group-pill'))[0]!);
    await screen.findByTestId('split-group-members');
    await user.click(screen.getByRole('button', { name: 'Done' }));

    await user.click(await screen.findByTestId('entry-payer-chip'));
    await user.click(await screen.findByTestId('entry-payer-option-gp-minh'));
    expect(within(screen.getByTestId('entry-people')).getByText('Minh paid · your share 100.000₫')).toBeInTheDocument();

    await user.type(screen.getByTestId('entry-note-input'), 'Taxi');
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST' && c.path === '/api/trips/g-dalat/expenses')).toBe(true);
    });
    const body = calls.find((c) => c.method === 'POST' && c.path === '/api/trips/g-dalat/expenses')!
      .body as Record<string, unknown>;
    expect(body.payerId).toBe('gp-minh');
    expect(body.entries).toEqual([
      { participantId: 'gp-me', value: 1 },
      { participantId: 'gp-minh', value: 1 },
      { participantId: 'gp-lan', value: 1 },
      { participantId: 'gp-hoa', value: 1 },
    ]);
  });

  it('disables save when nobody is ticked, and tapping the picked group pill again returns to people', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '200000');
    await user.click(await screen.findByTestId('category-tile-cat-food'));
    await user.type(screen.getByTestId('entry-note-input'), 'Coffee');

    await openPeopleSheet(user);
    const pills = await screen.findAllByTestId('split-group-pill');
    await user.click(pills[0]!);
    await screen.findByTestId('split-group-members');

    await user.click(screen.getByTestId('split-group-toggle-all'));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.getByTestId('split-disabled-reason')).toHaveTextContent(
      'Pick at least one person in the group',
    );
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();

    // Tap the picked group pill again -> back to ledger people
    await openPeopleSheet(user);
    const activePill = screen.getAllByTestId('split-group-pill')[0]!;
    expect(activePill).toHaveAttribute('aria-pressed', 'true');
    await user.click(activePill);
    expect(screen.queryByTestId('split-group-members')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Add Minh' })).toBeInTheDocument();
  });

  it('hides groups for a non-VND wallet and on the Income tab', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '100000');

    // Switch to Income tab -> SplitWithPeople is shown, but no group pills inside the sheet
    await user.click(screen.getByTestId('entry-tab-income'));
    await openPeopleSheet(user);
    expect(screen.queryByTestId('split-group-pill')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Done' }));

    // Switch back to Expense and switch wallet to USD -> entire split section is hidden
    await user.click(screen.getByTestId('entry-tab-expense'));
    // The wallet is a chip in the amount card; once the amount folds it lives in the folded details.
    if (!screen.queryByTestId('entry-wallet-row')) await user.click(screen.getByTestId('entry-fold-details'));
    await user.click(screen.getAllByTestId('entry-wallet-row')[0]!);
    await user.click(await screen.findByText('USD Card'));

    expect(screen.queryByTestId('entry-people')).not.toBeInTheDocument();
  });

  it('shows waiting-for-approval snackbar if the server answers status: pending', async () => {
    const user = userEvent.setup();
    mockApi(
      baseRoutes({
        'POST /api/trips/g-dalat/expenses': () =>
          Response.json({ expenseId: 'gexp-pending', status: 'pending' }, { status: 201 }),
        'PUT /api/me/personal/group-links/gexp-pending': () =>
          Response.json({
            link: {
              walletId: 'w-bank',
              categoryId: 'cat-food',
              tagIds: [],
              intent: 'shared',
              excludeFromReports: false,
            },
          }),
      }),
    );

    renderAt(<App />, { route: '/entries/new' });
    await finishAmount(user, '200000');
    await user.click(await screen.findByTestId('category-tile-cat-food'));

    await openPeopleSheet(user);
    const pills = await screen.findAllByTestId('split-group-pill');
    await user.click(pills[0]!);
    await screen.findByTestId('split-group-members');
    await user.click(screen.getByRole('button', { name: 'Done' }));

    await user.type(screen.getByTestId('entry-note-input'), 'Ăn sáng');
    await user.click(screen.getByTestId('entry-save-btn'));

    expect(await screen.findByText('Sent to Đà Lạt 2026 for approval')).toBeInTheDocument();
  });
});
