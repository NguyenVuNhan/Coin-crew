import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  EntriesResponse,
  EntryView,
  ListResponse,
  PersonalSummary,
  SyncResponse,
  TripView,
  WalletDetailsResponse,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { forgetTxCopy } from '@cc/web-data-access/txCopy/hooks';
import { forgetGroupCopy } from '@cc/web-data-access/txCopy/groupCopy';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { mockApi } from '../../test/render';
import { mockMedia } from '../../test/media';
import { tripView } from '../../test/fixtures';
import { clickCategoryTile, finishAmount } from '../../test/entry';
import { EntryPage } from '../EntryPage';
import { SpendingBook } from '../SpendingBook';

const USER_ID = 'screen-fast-save-user';

vi.mock('@cc/web-util/localDate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-util/localDate')>();
  return {
    ...actual,
    todayLocal: () => '2026-12-20',
    currentMonthLocal: () => '2026-12',
  };
});

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const meOn = {
  user: {
    id: USER_ID,
    email: 'nhan@example.com',
    name: 'Nhan',
    consentAt: '2026-10-12T00:00:00.000Z',
    providers: ['google'],
  },
  signIn: { zalo: false },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

const cashWallet: WalletDetailView = {
  id: 'w-cash',
  name: 'Cash',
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
  excludeFromReports: false,
  entryCount: 0,
};

const foodCat: CategoryView = {
  id: 'cat-food',
  parentId: null,
  type: 'expense',
  name: 'Food',
  icon: 'utensils',
  hidden: false,
  sortOrder: 0,
};

const salaryCat: CategoryView = {
  id: 'cat-salary',
  parentId: null,
  type: 'income',
  name: 'Salary',
  icon: 'wallet',
  hidden: false,
  sortOrder: 1,
};

function ledgerView(): TripView {
  return tripView({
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
    me: { kind: 'member', participantId: 'p-me', participantPending: false, isOrganiser: true },
    people: [{ id: 'p-me', name: 'Nhan', status: 'active', isMember: true, bank: 'approved' }],
    expenses: [],
    payments: [],
  });
}

function renderBookAndEntry() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/trips']}>
          <NavHistoryProvider>
            <Link to="/entries/new?type=expense" data-testid="test-open-expense">Add expense</Link>
            <Link to="/entries/new?type=income" data-testid="test-open-income">Add income</Link>
            <Routes>
              <Route path="/trips" element={<SpendingBook />} />
              <Route path="/entries/new" element={<EntryPage />} />
            </Routes>
            <UndoSnackbarHost />
          </NavHistoryProvider>
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  hideUndo();
  setLang('en');
  mockMedia({ mouse: false, wide: false });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  hideUndo();
  localStorage.clear();
  await forgetTxCopy(USER_ID);
  await forgetGroupCopy(USER_ID);
});

describe('EntryPage -> SpendingBook fast save', () => {
  it('closes EntryPage while refresh GETs are pending and renders updated overview immediately, then Undo restores overview during refresh', async () => {
    const delayedWallets = deferred<Response>();
    const delayedSummary = deferred<Response>();
    const delayedRecent = deferred<Response>();
    const delayedSync = deferred<Response>();
    let walletsCalls = 0;
    let summaryCalls = 0;
    let listCalls = 0;
    let syncCalls = 0;
    let deleted = false;

    const createdEntry: EntryView = {
      id: 'e-coffee-2',
      walletId: 'w-cash',
      type: 'expense',
      amount: 55_000,
      currency: 'VND',
      categoryId: 'cat-food',
      assetId: null,
      quantity: null,
      transferId: null,
      counterpartWalletId: null,
      date: '2026-12-20',
      time: '10:00',
      note: 'Morning coffee',
      tags: [],
      excludeFromReports: false,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-12-20T03:00:00.000Z',
    };

    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/trips': [],
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/me/people/summary': { people: [], incomplete: false },
      'GET /api/me/people/candidates': { people: [] },
      'GET /api/me/personal/wallets': () => {
        walletsCalls += 1;
        if (walletsCalls === 1) return Response.json({ wallets: [cashWallet] } satisfies WalletDetailsResponse);
        if (!deleted && walletsCalls === 2) return delayedWallets.promise;
        return Response.json({
          wallets: [{ ...cashWallet, balance: deleted ? 1_000_000 : 945_000, vndValue: deleted ? 1_000_000 : 945_000 }],
        } satisfies WalletDetailsResponse);
      },
      'GET /api/me/personal/summary': () => {
        summaryCalls += 1;
        if (summaryCalls === 1) {
          return Response.json({
            totalVnd: 1_000_000,
            approximate: false,
            perCurrency: [{ currency: 'VND', balance: 1_000_000 }],
            unratedWalletIds: [],
            month: '2026-12',
            spent: [],
            income: [],
          } satisfies PersonalSummary);
        }
        if (!deleted && summaryCalls === 2) return delayedSummary.promise;
        return Response.json({
          totalVnd: deleted ? 1_000_000 : 945_000,
          approximate: false,
          perCurrency: [{ currency: 'VND', balance: deleted ? 1_000_000 : 945_000 }],
          unratedWalletIds: [],
          month: '2026-12',
          spent: deleted ? [] : [{ currency: 'VND', amount: 55_000 }],
          income: [],
        } satisfies PersonalSummary);
      },
      'GET /api/me/personal/transactions': () => {
        listCalls += 1;
        if (listCalls === 1) return Response.json({ rows: [], totals: [], groupRows: [] } satisfies ListResponse);
        if (!deleted && listCalls === 2) return delayedRecent.promise;
        return Response.json({
          rows: deleted ? [] : [{ kind: 'entry', entry: createdEntry }],
          totals: [],
          groupRows: [],
        } satisfies ListResponse);
      },
      'GET /api/me/personal/sync': () => {
        syncCalls += 1;
        if (syncCalls === 1) {
          return Response.json({
            status: 'reset',
            epoch: 'ep-1',
            version: 1,
            entries: [],
            removedIds: [],
            cursor: null,
            ledger: { version: 1, rows: [] },
          } satisfies SyncResponse);
        }
        if (!deleted && syncCalls === 2) return delayedSync.promise;
        return Response.json({
          status: 'delta',
          epoch: 'ep-1',
          version: 3,
          entries: [],
          removedIds: ['e-coffee-2'],
          cursor: null,
          ledger: null,
        } satisfies SyncResponse);
      },
      'GET /api/me/personal/group-rows': { status: 'rows', key: 'g-1', rows: [] },
      'GET /api/me/personal/categories': { categories: [foodCat, salaryCat], recentIds: ['cat-food'] } satisfies CategoriesResponse,
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/events': { events: [] },
      'GET /api/me/personal/planned': { items: [] },
      'GET /api/me/personal/recurring': { rules: [] },
      'GET /api/me/personal/loans': { loans: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'POST /api/me/personal/transactions': () =>
        Response.json({ entries: [createdEntry] } satisfies EntriesResponse, { status: 201 }),
      'DELETE /api/me/personal/transactions/e-coffee-2': () => {
        deleted = true;
        return Response.json({ entries: [createdEntry] } satisfies EntriesResponse);
      },
    });

    const user = userEvent.setup();
    renderBookAndEntry();

    expect(await screen.findByTestId('book-total')).toHaveTextContent('1.000.000₫');
    expect(await screen.findByTestId('book-month-totals')).toHaveTextContent('0₫');

    await user.click(screen.getByTestId('test-open-expense'));
    await screen.findByTestId('entry-tab-expense');
    await finishAmount(user, '55000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    await user.type(screen.getByTestId('entry-note-input'), 'Morning coffee');
    await user.click(screen.getByTestId('entry-save-btn'));

    // Overview must appear with updated total, month spent, and new row BEFORE delayed refresh resolves!
    const totalCard = await screen.findByTestId('book-total');
    expect(totalCard).toHaveTextContent('945.000₫');
    expect(within(totalCard).getByTestId('book-month-totals')).toHaveTextContent('55.000₫');
    expect(within(screen.getByTestId('book-recent')).getByTestId('tx-row-e-coffee-2')).toHaveTextContent('Morning coffee');

    // Click Undo while the refresh requests are STILL pending!
    const undoBtn = await screen.findByRole('button', { name: /undo/i });
    await user.click(undoBtn);

    // Release delayed pre-delete responses late to prove they do not re-apply the deleted expense.
    delayedWallets.resolve(
      Response.json({ wallets: [{ ...cashWallet, balance: 945_000, vndValue: 945_000 }] }),
    );
    delayedSummary.resolve(
      Response.json({
        totalVnd: 945_000,
        approximate: false,
        perCurrency: [{ currency: 'VND', balance: 945_000 }],
        unratedWalletIds: [],
        month: '2026-12',
        spent: [{ currency: 'VND', amount: 55_000 }],
        income: [],
      } satisfies PersonalSummary),
    );
    delayedRecent.resolve(
      Response.json({ rows: [{ kind: 'entry', entry: createdEntry }], totals: [], groupRows: [] }),
    );
    delayedSync.resolve(
      Response.json({
        status: 'delta',
        epoch: 'ep-1',
        version: 2,
        entries: [{
          id: createdEntry.id,
          walletId: createdEntry.walletId,
          type: 'expense',
          amount: 55_000,
          categoryId: 'cat-food',
          assetId: null,
          quantity: null,
          transferId: null,
          counterpartWalletId: null,
          date: '2026-12-20',
          time: '10:00',
          note: 'Morning coffee',
          tagIds: [],
          excludeFromReports: false,
          createdAt: createdEntry.createdAt,
          syncVersion: 2,
        }],
        removedIds: [],
        cursor: null,
        ledger: null,
      } satisfies SyncResponse),
    );

    await waitFor(() => {
      expect(screen.getByTestId('book-total')).toHaveTextContent('1.000.000₫');
      expect(within(screen.getByTestId('book-total')).getByTestId('book-month-totals')).not.toHaveTextContent('55.000₫');
      expect(within(screen.getByTestId('book-recent')).queryByTestId('tx-row-e-coffee-2')).not.toBeInTheDocument();
    });
  });

  it('closes EntryPage on plain income while refresh is pending and shows updated total, month income and recent row', async () => {
    const delayedWallets = deferred<Response>();
    const delayedSummary = deferred<Response>();
    const delayedRecent = deferred<Response>();
    const delayedSync = deferred<Response>();
    let walletsCalls = 0;
    let summaryCalls = 0;
    let listCalls = 0;
    let syncCalls = 0;

    const createdIncome: EntryView = {
      id: 'e-inc-1',
      walletId: 'w-cash',
      type: 'income',
      amount: 250_000,
      currency: 'VND',
      categoryId: 'cat-salary',
      assetId: null,
      quantity: null,
      transferId: null,
      counterpartWalletId: null,
      date: '2026-12-20',
      time: '11:00',
      note: 'Side gig',
      tags: [],
      excludeFromReports: false,
      source: 'manual',
      beforeStart: false,
      createdAt: '2026-12-20T04:00:00.000Z',
    };

    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/trips': [],
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/me/people/summary': { people: [], incomplete: false },
      'GET /api/me/people/candidates': { people: [] },
      'GET /api/me/personal/wallets': () => {
        walletsCalls += 1;
        if (walletsCalls === 1) return Response.json({ wallets: [cashWallet] });
        return delayedWallets.promise;
      },
      'GET /api/me/personal/summary': () => {
        summaryCalls += 1;
        if (summaryCalls === 1) {
          return Response.json({
            totalVnd: 1_000_000,
            approximate: false,
            perCurrency: [{ currency: 'VND', balance: 1_000_000 }],
            unratedWalletIds: [],
            month: '2026-12',
            spent: [],
            income: [],
          } satisfies PersonalSummary);
        }
        return delayedSummary.promise;
      },
      'GET /api/me/personal/transactions': () => {
        listCalls += 1;
        if (listCalls === 1) return Response.json({ rows: [], totals: [], groupRows: [] });
        return delayedRecent.promise;
      },
      'GET /api/me/personal/sync': () => {
        syncCalls += 1;
        if (syncCalls === 1) {
          return Response.json({
            status: 'reset',
            epoch: 'ep-1',
            version: 1,
            entries: [],
            removedIds: [],
            cursor: null,
            ledger: { version: 1, rows: [] },
          } satisfies SyncResponse);
        }
        return delayedSync.promise;
      },
      'GET /api/me/personal/group-rows': { status: 'rows', key: 'g-1', rows: [] },
      'GET /api/me/personal/categories': { categories: [foodCat, salaryCat], recentIds: ['cat-salary'] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/events': { events: [] },
      'GET /api/me/personal/planned': { items: [] },
      'GET /api/me/personal/recurring': { rules: [] },
      'GET /api/me/personal/loans': { loans: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'POST /api/me/personal/transactions': () =>
        Response.json({ entries: [createdIncome] } satisfies EntriesResponse, { status: 201 }),
    });

    const user = userEvent.setup();
    renderBookAndEntry();

    expect(await screen.findByTestId('book-total')).toHaveTextContent('1.000.000₫');
    expect(await screen.findByTestId('book-month-totals')).toHaveTextContent('0₫');

    await user.click(screen.getByTestId('test-open-income'));
    await screen.findByTestId('entry-tab-income');
    await finishAmount(user, '250000');
    await clickCategoryTile(user, 'category-tile-cat-salary');
    await user.type(screen.getByTestId('entry-note-input'), 'Side gig');
    await user.click(screen.getByTestId('entry-save-btn'));

    const totalCard = await screen.findByTestId('book-total');
    expect(totalCard).toHaveTextContent('1.250.000₫');
    expect(within(totalCard).getByTestId('book-month-totals')).toHaveTextContent('250.000₫');
    expect(within(screen.getByTestId('book-recent')).getByTestId('tx-row-e-inc-1')).toHaveTextContent('Side gig');

    delayedWallets.resolve(Response.json({ wallets: [{ ...cashWallet, balance: 1_250_000, vndValue: 1_250_000 }] }));
    delayedSummary.resolve(Response.json({
      totalVnd: 1_250_000,
      approximate: false,
      perCurrency: [{ currency: 'VND', balance: 1_250_000 }],
      unratedWalletIds: [],
      month: '2026-12',
      spent: [],
      income: [{ currency: 'VND', amount: 250_000 }],
    } satisfies PersonalSummary));
    delayedRecent.resolve(Response.json({ rows: [{ kind: 'entry', entry: createdIncome }], totals: [], groupRows: [] }));
    delayedSync.resolve(Response.json({ status: 'current', epoch: 'ep-1', version: 1, entries: [], removedIds: [], cursor: null, ledger: null }));
  });

  it('on failing save keeps EntryPage open, shows error, and leaves overview unchanged', async () => {
    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
      'GET /api/trips': [],
      'GET /api/trips/t-led': ledgerView(),
      'GET /api/me/people/summary': { people: [], incomplete: false },
      'GET /api/me/people/candidates': { people: [] },
      'GET /api/me/personal/wallets': { wallets: [cashWallet] },
      'GET /api/me/personal/summary': {
        totalVnd: 1_000_000,
        approximate: false,
        perCurrency: [{ currency: 'VND', balance: 1_000_000 }],
        unratedWalletIds: [],
        month: '2026-12',
        spent: [],
        income: [],
      } satisfies PersonalSummary,
      'GET /api/me/personal/transactions': { rows: [], totals: [], groupRows: [] },
      'GET /api/me/personal/sync': {
        status: 'reset',
        epoch: 'ep-1',
        version: 1,
        entries: [],
        removedIds: [],
        cursor: null,
        ledger: { version: 1, rows: [] },
      } satisfies SyncResponse,
      'GET /api/me/personal/group-rows': { status: 'rows', key: 'g-1', rows: [] },
      'GET /api/me/personal/categories': { categories: [foodCat, salaryCat], recentIds: ['cat-food'] },
      'GET /api/me/personal/tags': { tags: [] },
      'GET /api/me/personal/group-settings': { settings: { defaultGroupCategoryId: null, countLoans: false } },
      'GET /api/me/personal/budgets': { budgets: [] },
      'GET /api/me/personal/events': { events: [] },
      'GET /api/me/personal/planned': { items: [] },
      'GET /api/me/personal/recurring': { rules: [] },
      'GET /api/me/personal/loans': { loans: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/holdings': { holdings: [] },
      'POST /api/me/personal/transactions': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'Save failed' } }, { status: 500 }),
    });

    const user = userEvent.setup();
    renderBookAndEntry();

    expect(await screen.findByTestId('book-total')).toHaveTextContent('1.000.000₫');
    await user.click(screen.getByTestId('test-open-expense'));
    await screen.findByTestId('entry-tab-expense');
    await finishAmount(user, '55000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    await user.type(screen.getByTestId('entry-note-input'), 'Keep this draft');
    await user.click(screen.getByTestId('entry-save-btn'));

    // Form stays open with error and note intact.
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByTestId('entry-save-btn')).toBeInTheDocument();
    expect(screen.getByTestId('entry-note-input')).toHaveValue('Keep this draft');
  });
});
