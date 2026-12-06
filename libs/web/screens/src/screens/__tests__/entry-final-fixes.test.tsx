import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  CategoriesResponse,
  CategoryView,
  PersonView,
  TripListItem,
  TripView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../test/render';
import { mockMedia } from '../../test/media';
import { finishAmount } from '../../test/entry';
import { hideUndo } from '../../components/UndoSnackbarHost';
import { SplitBetween } from '../../components/SplitBetween';
import { CategoryPicker } from '../../components/CategoryPicker';
import { showBudgetSaved } from '../../components/budgets/BudgetWarning';
import { UndoSnackbarHost } from '../../components/UndoSnackbarHost';
import { App } from '../../App';

const bankWallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Techcombank Very Long Account Name',
  currency: 'VND',
  balance: 20_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 20_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 20_000_000,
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
  systemKey: 'food',
  parentId: null,
  sortOrder: 0,
  hidden: false,
};

const entertainmentCat: CategoryView = {
  id: 'cat-ent',
  type: 'expense',
  name: 'Giải trí',
  icon: 'film',
  systemKey: 'entertainment',
  parentId: null,
  sortOrder: 1,
  hidden: false,
};

const electronicsCat: CategoryView = {
  id: 'cat-elec',
  type: 'expense',
  name: 'Đồ điện tử',
  icon: 'laptop',
  systemKey: 'home-electronics',
  parentId: 'cat-missing-parent',
  sortOrder: 2,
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

const bonusCat: CategoryView = {
  id: 'cat-bonus',
  type: 'income',
  name: 'Thưởng',
  icon: 'gift',
  parentId: null,
  sortOrder: 1,
  hidden: false,
};

const refundCat: CategoryView = {
  id: 'cat-refund',
  type: 'income',
  name: 'Hoàn tiền',
  icon: 'rotate-ccw',
  parentId: null,
  sortOrder: 2,
  hidden: false,
};

const otherIncomeCat: CategoryView = {
  id: 'cat-other-inc',
  type: 'income',
  name: 'Thu khác',
  icon: 'coins',
  parentId: null,
  sortOrder: 3,
  hidden: false,
};

const lendCat: CategoryView = {
  id: 'u-1:lend',
  type: 'expense',
  name: 'Cho vay',
  icon: 'hand-coins',
  systemKey: 'lend',
  parentId: null,
  sortOrder: 10,
  hidden: false,
};

const borrowCat: CategoryView = {
  id: 'u-1:borrow',
  type: 'income',
  name: 'Đi vay',
  icon: 'hand-coins',
  systemKey: 'borrow',
  parentId: null,
  sortOrder: 11,
  hidden: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [
    foodCat,
    entertainmentCat,
    electronicsCat,
    salaryCat,
    bonusCat,
    refundCat,
    otherIncomeCat,
    lendCat,
    borrowCat,
  ],
  recentIds: ['cat-food'],
};

const meResp = {
  user: { id: 'u-1', email: 'an@example.com', name: 'An', consentAt: '2026-01-01T00:00:00Z' },
  personalArea: true,
  signIn: { zalo: false },
  mergeRequests: { incoming: [], outgoing: [], joining: [], claim: null },
};

const longGroupName = 'Chuyến đi Đà Lạt cuối tuần cùng hội bạn thân đại học 2026';

const myGroupsList: TripListItem[] = [
  { id: 'g-dalat', name: 'Đà Lạt 2026', archived: false, myBalance: 0, preset: 'trip' },
  { id: 'g-long', name: longGroupName, archived: false, myBalance: 0, preset: 'trip' },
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
      { id: 'p-lan', name: 'Lan', status: 'active', isMember: false, bank: 'none' },
    ],
    balances: { 'p-me': 0, 'p-minh': 0, 'p-lan': 0 },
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
    ],
    balances: { 'gp-me': 0, 'gp-minh': 0, 'gp-lan': 0, 'gp-hoa': 0 },
    suggestions: [],
    expenses: [],
    payments: [],
    myBalance: null,
    approvals: [],
    links: null,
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
    'GET /api/me/personal/wallets': { wallets: [bankWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/me/personal/tags': { tags: [] },
    'GET /api/me/personal/events': { events: [] },
    'GET /api/me/personal/budgets': { budgets: [] },
    'GET /api/me/personal/summary': {
      month: '2026-11',
      totalVnd: 20_000_000,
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

describe('EntryPage — final critique & audit fixes', () => {
  beforeEach(() => {
    setLang('en');
    localStorage.clear();
    hideUndo();
  });

  afterEach(() => {
    act(() => {
      hideUndo();
    });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  // Item 1: You are not a pick-able person in the sheet
  it('excludes me from suggestions, chips, and count in the people sheet', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '100000');
    await openPeopleSheet(user);

    // 2 other people (Minh, Lan), not 3 (An is excluded)
    expect(screen.getByText('0 of 2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add An' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Minh' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Lan' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add Minh' }));
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
  });

  // Item 2 & 3: Loan category is fixed to Lending/Borrowing, loan copy for note reason, switch back restores grid
  it('locks loan category to Lending, ignores previously picked category on save, uses loan note copy, and restores empty grid when switch turns back on', async () => {
    const user = userEvent.setup();
    const { calls } = mockApi(
      baseRoutes({
        'POST /api/trips/t-led/expenses': () =>
          Response.json({ expenseId: 'exp-loan-1' }, { status: 201 }),
        'PUT /api/me/personal/group-links/exp-loan-1': () =>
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
    await finishAmount(user, '45000');
    // Pick Food first
    await user.click(await screen.findByTestId('category-tile-cat-food'));
    expect(screen.getByTestId('entry-fold-category')).toBeInTheDocument();

    // Open people sheet, pick Minh, and turn OFF "I'm part of this"
    await openPeopleSheet(user);
    await user.click(screen.getByRole('button', { name: 'Add Minh' }));
    await user.click(screen.getByTestId('split-part-of-this-switch'));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    // Category grid & fold line are hidden; read-only loan category row is shown
    expect(screen.queryByTestId('category-grid')).not.toBeInTheDocument();
    expect(screen.queryByTestId('entry-fold-category')).not.toBeInTheDocument();
    const loanRow = screen.getByTestId('entry-loan-category-row');
    expect(loanRow).toHaveTextContent('Category');
    expect(loanRow).toHaveTextContent('Lending');
    expect(loanRow).toHaveTextContent('Loans are kept out of spending');

    // Item 3: Loan copy for note reason
    expect(screen.getByTestId('entry-note-required-hint')).toHaveTextContent(
      'So Minh knows what this loan was for',
    );

    // Turn switch back ON -> normal grid returns with no category picked
    await openPeopleSheet(user);
    await user.click(screen.getByTestId('split-part-of-this-switch'));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByTestId('entry-loan-category-row')).not.toBeInTheDocument();
    const grid = screen.getByTestId('category-grid');
    expect(within(grid).getByTestId('category-tile-cat-food')).toHaveAttribute('aria-pressed', 'false');

    // Pick Food again, then turn switch OFF again and save -> saves with u-1:lend, not cat-food
    await user.click(screen.getByTestId('category-tile-cat-food'));
    await openPeopleSheet(user);
    await user.click(screen.getByTestId('split-part-of-this-switch'));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    await user.type(screen.getByTestId('entry-note-input'), 'Lunch advance');
    await user.click(screen.getByTestId('entry-save-btn'));

    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/exp-loan-1'),
      ).toBe(true);
    });
    const putCall = calls.find(
      (c) => c.method === 'PUT' && c.path === '/api/me/personal/group-links/exp-loan-1',
    )!;
    expect(putCall.body).toMatchObject({
      intent: 'loan',
      categoryId: 'u-1:lend',
    });

    // Item 12: Saved snackbar restates the outcome and has no Close button (only Add another)
    expect(await screen.findByText('Saved · Minh owes you 45.000₫')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add another' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });

  // Item 3 (Income with lender) & Item 4 (Note field labelled, aria-required, aria-describedby, example placeholder)
  it('labels note field with htmlFor, sets aria-required & aria-describedby when splitting, uses example placeholder, and keeps What for on Income loan', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new?type=income' });

    await finishAmount(user, '200000');
    await openPeopleSheet(user);
    await user.click(screen.getByRole('button', { name: 'Add Minh' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));

    // Loan category row shows Borrowing on Income
    expect(screen.getByTestId('entry-loan-category-row')).toHaveTextContent('Borrowing');

    // Note input is labelled "What for" via real <label htmlFor>
    const noteInput = screen.getByLabelText('What for');
    expect(noteInput).toBe(screen.getByTestId('entry-note-input'));
    expect(noteInput).toHaveAttribute('aria-required', 'true');
    expect(noteInput).toHaveAttribute('placeholder', 'e.g. Coffee');

    const hint = screen.getByTestId('entry-note-required-hint');
    expect(hint).toHaveTextContent('So Minh knows what this loan was for');
    expect(noteInput).toHaveAttribute('aria-describedby', hint.id);
  });

  // Item 5: Focus after loan shortcut's auto-opened sheet closes
  it('moves focus to the split row button when the ?type=loan-debt auto-opened sheet closes', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new?type=loan-debt' });

    await finishAmount(user, '50000');
    // Sheet opened automatically after keypad Done
    const doneBtn = await screen.findByRole('button', { name: 'Done' });
    await user.click(doneBtn);

    const splitBtn = within(screen.getByTestId('entry-people')).getByRole('button');
    await waitFor(() => {
      expect(document.activeElement).toBe(splitBtn);
    });
  });

  // Item 17: ?type=loan-debt on desktop does NOT auto-open the sheet
  it('does not auto-open the people sheet for ?type=loan-debt on desktop mouse layout', async () => {
    mockMedia({ wide: true, mouse: true });
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new?type=loan-debt' });

    await screen.findByTestId('amount-input');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByTestId('split-part-of-this-switch')).not.toBeInTheDocument();
  });

  // Item 6: Folded amount never clipped (class & structure)
  it('keeps folded amount non-truncating with flex-[1_0_auto] and allows wallet chip to shrink and wrap', async () => {
    const user = userEvent.setup();
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '15000000');
    const foldAmount = await screen.findByTestId('entry-fold-amount');
    const foldWrapper = foldAmount.parentElement!;
    const row = foldWrapper.parentElement!;
    const walletChip = screen.getByTestId('entry-wallet-row');

    expect(row.className).toContain('flex-wrap');
    expect(foldWrapper.className).toContain('flex-[1_0_auto]');
    expect(foldAmount).toHaveTextContent('15.000.000₫');
    const valueSpan = foldAmount.querySelectorAll('span')[1]!;
    expect(valueSpan.className).toContain('whitespace-nowrap');
    expect(valueSpan.className).not.toContain('truncate');
    expect(walletChip.className).toContain('min-w-0');
    expect(walletChip.className).toContain('shrink');
  });

  // Item 7, 8, 9: Switch at top of sheet, agreeing group counts, long pill truncation, failed group retry
  it('places the loan switch above Your groups with aria-describedby, aligns group counts, truncates long pills, and shows danger retry on failed group', async () => {
    const user = userEvent.setup();
    mockApi(
      baseRoutes({
        'GET /api/trips/g-long': () =>
          Response.json({ code: 'INTERNAL', message: 'boom' }, { status: 500 }),
      }),
    );
    renderAt(<App />, { route: '/entries/new' });

    await finishAmount(user, '300000');
    await openPeopleSheet(user);

    // Item 7: Switch is above Your groups, styled with rounded-xl bg-muted px-3, no aria-label, linked via aria-describedby
    const switchEl = screen.getByTestId('split-part-of-this-switch');
    expect(switchEl).not.toHaveAttribute('aria-label');
    expect(switchEl).toHaveAttribute('aria-describedby', 'split-part-of-this-hint');
    expect(screen.getByRole('switch', { name: "I'm part of this" })).toBe(switchEl);

    const partRow = switchEl.closest('.fsl-split-sheet__part-of-this')!;
    expect(partRow.className).toContain('rounded-xl');
    expect(partRow.className).toContain('bg-muted');
    expect(partRow.className).toContain('px-3');
    expect(partRow.className).not.toContain('border-t');

    const groupsSection = document.querySelector('.fsl-split-sheet__my-groups')!;
    expect(
      partRow.compareDocumentPosition(groupsSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Item 9 (pill): Long group pill has title and truncated label
    const pills = screen.getAllByTestId('split-group-pill');
    const longPill = pills[1]!;
    expect(longPill).toHaveAttribute('title', longGroupName);
    const pillSpan = longPill.querySelector('span')!;
    expect(pillSpan.className).toContain('max-w-full');
    expect(pillSpan.className).toContain('truncate');

    // Item 8: Group counts agree (4 of 4 incl. you when switch on, 3 of 3 when switch off)
    await user.click(pills[0]!);
    const membersSection = await screen.findByTestId('split-group-members');
    expect(within(membersSection).getByText("Who's in · 4 of 4 incl. you")).toBeInTheDocument();

    await user.click(switchEl);
    expect(within(membersSection).getByText("Who's in · 3 of 3")).toBeInTheDocument();
    await user.click(switchEl);
    expect(within(membersSection).getByText("Who's in · 4 of 4 incl. you")).toBeInTheDocument();

    // Item 9 (failed group): Picking g-long whose view fails shows danger retry message instead of 0/0
    await user.click(longPill);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    const peopleSection = screen.getByTestId('entry-people');
    await waitFor(() => {
      expect(
        within(peopleSection).getByText("Couldn't load this group · tap to retry"),
      ).toBeInTheDocument();
    });
    expect(within(peopleSection).getByTestId('entry-outcome')).toHaveTextContent(longGroupName);
    expect(within(peopleSection).queryByText(/0\/0|0 of 0/)).not.toBeInTheDocument();
  });

  // Item 10: SplitBetween accessible name stays short
  it('uses heading + summary.primary as accessible name when summary exists, and caps at 3 names + "and N more" otherwise', () => {
    const fivePeople: PersonView[] = [
      { id: 'p1', name: 'An', status: 'active', isMember: true, bank: 'none' },
      { id: 'p2', name: 'Minh', status: 'active', isMember: false, bank: 'none' },
      { id: 'p3', name: 'Lan', status: 'active', isMember: false, bank: 'none' },
      { id: 'p4', name: 'Hoa', status: 'active', isMember: false, bank: 'none' },
      { id: 'p5', name: 'Nam', status: 'active', isMember: false, bank: 'none' },
    ];
    const allChosen = new Set(fivePeople.map((p) => p.id));

    const { rerender } = render(
      <SplitBetween
        people={fivePeople}
        chosen={allChosen}
        me="p1"
        onOpen={() => {}}
        headingLabel="Split with? (optional)"
        summary={{ primary: 'Minh owes you 45.000₫' }}
        useIconAction
      />,
    );
    expect(screen.getByRole('button')).toHaveAttribute(
      'aria-label',
      'Split with? (optional): Minh owes you 45.000₫',
    );

    rerender(
      <SplitBetween
        people={fivePeople}
        chosen={allChosen}
        me="p1"
        onOpen={() => {}}
      />,
    );
    expect(screen.getByRole('button')).toHaveAttribute(
      'aria-label',
      'Split between · Everyone (5). You, Minh, Lan and 2 more. Change',
    );
  });

  // Item 12: showBudgetSaved drops Close when secondaryAction is provided and no undo
  it('makes secondaryAction the sole snackbar action when no undo and no budget impact', () => {
    const onAddAnother = vi.fn();
    render(<UndoSnackbarHost />);
    act(() => {
      showBudgetSaved({
        impact: null,
        currency: 'VND',
        fallbackMessage: 'Saved · Minh owes you 45.000₫',
        t: ((key: string) => (key === 'common.close' ? 'Close' : key)) as never,
        navigate: () => {},
        secondaryAction: { label: 'Add another', onAction: onAddAnother },
      });
    });

    expect(screen.getByText('Saved · Minh owes you 45.000₫')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add another' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });

  // Item 13: Category grid semantics, aria-pressed in sheet, orphan sub label, Leisure & Gadgets in en
  it('sets role=group + aria-label on category grid, aria-pressed in All categories sheet, translates orphan subs, and uses Leisure/Gadgets in English', async () => {
    const user = userEvent.setup();
    render(
      <CategoryPicker
        type="expense"
        categories={[foodCat, entertainmentCat, electronicsCat]}
        recentIds={[]}
        value="cat-ent"
        onChange={() => {}}
      />,
    );

    const grid = screen.getByTestId('category-grid');
    expect(grid).toHaveAttribute('role', 'group');
    expect(grid).toHaveAttribute('aria-label', 'Category');
    expect(within(grid).getByTestId('category-tile-cat-ent')).toHaveTextContent('Leisure');
    expect(within(grid).getByTestId('category-tile-cat-elec')).toHaveTextContent('Gadgets');

    await user.click(screen.getByTestId('category-more'));
    const sheetList = await screen.findByTestId('category-sheet-list');
    expect(within(sheetList).getByTestId('category-option-cat-ent')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(sheetList).getByTestId('category-option-cat-food')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // Orphan sub-category uses categoryLabel -> "Gadgets" (not raw Vietnamese name "Đồ điện tử")
    const orphanOption = within(sheetList).getByTestId('category-option-cat-elec');
    expect(orphanOption).toHaveTextContent('Gadgets');
    expect(orphanOption).toHaveAttribute('aria-pressed', 'false');
  });

  // Item 14: Recent row on Income with no history fills from visible top-level categories
  it('fills the recent categories row on Income with top-level categories when there is no Income history', async () => {
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new?type=income' });

    const recentRow = await screen.findByTestId('entry-recent-categories');
    const buttons = within(recentRow).getAllByRole('button');
    expect(buttons).toHaveLength(4);
    expect(buttons[0]).toHaveTextContent('Lương');
    expect(buttons[1]).toHaveTextContent('Thưởng');
    expect(buttons[2]).toHaveTextContent('Hoàn tiền');
    expect(buttons[3]).toHaveTextContent('Thu khác');
  });

  // Item 15: Draft banner stacks with preview, secondary Continue, ghost Start over, and stays visible while typing
  it('stacks the draft banner with amount · category preview, uses secondary Continue and ghost Start over, and keeps the banner while typing', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      'entry-draft:expense',
      JSON.stringify({
        savedAt: Date.now(),
        primaryExpr: '99000',
        categoryId: 'cat-food',
        note: 'Bún bò',
        dateTime: '2026-11-17T12:00',
        walletId: 'w-bank',
        chosenPeopleIds: [],
        iAmPartOfThis: true,
        pickedGroupId: null,
      }),
    );
    mockMedia({ wide: true, mouse: true });
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    const banner = await screen.findByTestId('entry-draft-banner');
    expect(banner.className).toContain('flex-col');
    expect(within(banner).getByTestId('entry-draft-preview')).toHaveTextContent('99.000₫ · Food');

    const continueBtn = within(banner).getByTestId('entry-draft-continue');
    const discardBtn = within(banner).getByTestId('entry-draft-discard');
    expect(continueBtn.className).toContain('fsl-button--secondary');
    expect(discardBtn.className).toContain('fsl-button--ghost');

    // Typing into the form while banner is visible does NOT silently drop the draft
    await user.type(screen.getByTestId('amount-input'), '50000');
    expect(screen.getByTestId('entry-draft-banner')).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem('entry-draft:expense')!);
    expect(stored.primaryExpr).toBe('99000');

    // Clicking Continue restores the saved draft and dismisses the banner
    await user.click(continueBtn);
    expect(screen.queryByTestId('entry-draft-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('amount-input')).toHaveValue('99000');
  });

  // Item 16: Amount error text linked with aria-describedby
  it('shows inline amount error text linked with aria-describedby when amount is invalid', async () => {
    const user = userEvent.setup();
    mockMedia({ wide: true, mouse: true });
    mockApi(baseRoutes());
    renderAt(<App />, { route: '/entries/new' });

    const input = await screen.findByTestId('amount-input');
    await user.type(input, '100+');

    expect(input).toHaveAttribute('aria-invalid', 'true');
    const describedBy = input.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const errEl = document.getElementById(describedBy!)!;
    expect(errEl).toHaveTextContent('Check the amount');
    expect(errEl.className).toContain('fsl-field-error');
    expect(errEl.className).toContain('text-sm');
    expect(errEl.className).toContain('text-danger');
  });
});
