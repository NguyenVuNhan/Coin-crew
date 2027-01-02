import { chooseDepositTerm } from './chooseDepositTerm';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, CategoryView, TripView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '../../test/render';
import { finishAmount, openCategorySheet, closeSheet } from '../../test/entry';
import { NavHistoryProvider } from '@cc/web-shared/lib/navHistory';
import { EntryPage } from '../EntryPage';
import { UndoSnackbarHost, hideUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { parseRateBps } from '@cc/web-loans/components/DepositFields';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 11, 10, 0, 0));
  localStorage.clear();
  hideUndo();
  setLang('vi');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  hideUndo();
});

const everydayWallet: WalletDetailView = {
  id: 'w-vnd',
  name: 'Tiền mặt',
  currency: 'VND',
  balance: 200_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 200_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 200_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

const savingWallet: WalletDetailView = {
  id: 'w-sav',
  name: 'Tiết kiệm',
  currency: 'VND',
  balance: 80_000_000,
  isDefault: false,
  kind: 'saving',
  startAmount: 80_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 80_000_000,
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
  systemKey: 'food',
};

const depositCat: CategoryView = {
  id: 'cat-term-deposit',
  type: 'expense',
  name: 'Gửi tiết kiệm có kỳ hạn',
  icon: 'piggy-bank',
  parentId: null,
  sortOrder: 1,
  hidden: false,
  systemKey: 'term-deposit',
};

const depositReturnCat: CategoryView = {
  id: 'cat-term-deposit-return',
  type: 'income',
  name: 'Tiết kiệm đáo hạn',
  icon: 'piggy-bank',
  parentId: null,
  sortOrder: 1,
  hidden: false,
  systemKey: 'term-deposit-return',
};

const categoriesResp: CategoriesResponse = {
  categories: [foodCat, depositCat, depositReturnCat],
  recentIds: ['cat-food', 'cat-term-deposit', 'cat-term-deposit-return'],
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
    me: { kind: 'member', participantId: 'led-o', participantPending: false, isOrganiser: true },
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

function baseRoutes(extra: Record<string, unknown> = {}) {
  return mockApi({
    'GET /api/me': { user: { id: 'owner', consentAt: '2026-12-11' } },
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'led-o' },
    'GET /api/me/personal/wallets': { wallets: [everydayWallet, savingWallet] },
    'GET /api/me/personal/categories': categoriesResp,
    'GET /api/trips/t-led': directTripView(),
    'GET /api/me/people/candidates': [],
    ...extra,
  } as Parameters<typeof mockApi>[0]);
}

function renderEntryPage(route: string, options?: { mutationRetryDelay?: number }) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: {
        retry: false,
        ...(options?.mutationRetryDelay !== undefined
          ? { retryDelay: options.mutationRetryDelay }
          : {}),
      },
    },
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

function depositPosts(calls: { method: string; path: string; body?: unknown }[]) {
  return calls.filter((c) => c.method === 'POST' && c.path.endsWith('/api/me/personal/deposits'));
}

describe('parseRateBps', () => {
  it('reads comma and dot decimals as basis points', () => {
    expect(parseRateBps('5,2')).toBe(520);
    expect(parseRateBps('5.2')).toBe(520);
    expect(parseRateBps('6')).toBe(600);
    expect(parseRateBps('')).toBeNull();
    expect(parseRateBps('abc')).toBeNull();
  });
});

describe('EntryPage — deposit mode in a saving wallet', () => {
  it('loads all wallets and statuses only in deposit mode without moving focus', async () => {
    const user = userEvent.setup();
    let resolveHistory!: (response: Response) => void;
    const history = new Promise<Response>(resolve => { resolveHistory = resolve; });
    const { fetchMock } = baseRoutes({ 'GET /api/me/personal/deposits': () => history });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');
    const rate = await screen.findByTestId('deposit-rate');
    await user.click(rate);
    expect(screen.queryAllByTestId(/^deposit-term-\d+$/)).toHaveLength(0);
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/deposits?status=all'))).toBe(true);
    resolveHistory(Response.json({ deposits: [
      { startDate: '2025-01-01', endDate: '2025-10-01', status: 'closed' },
      { startDate: '2025-02-01', endDate: '2025-11-01', status: 'active' },
      { startDate: '2026-01-01', endDate: '2026-04-01', status: 'active' },
    ] }));
    await screen.findByTestId('deposit-term-9');
    expect(screen.getAllByTestId(/^deposit-term-\d+$/).map(el => el.textContent)).toEqual(['9 tháng', '3 tháng']);
    expect(rate).toHaveFocus();
  });

  it('skips history in an ordinary wallet', async () => {
    const { calls } = baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-vnd');
    await finishAmount(userEvent.setup(), '50000');
    expect(calls.some(c => c.path.endsWith('/deposits'))).toBe(false);
  });

  it('labels tab 1 "Gửi tiết kiệm", keeps three tabs and hides the category grid', async () => {
    const user = userEvent.setup();
    baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');

    await waitFor(() =>
      expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Gửi tiết kiệm'),
    );
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(
      screen.getByText('Trong ví tiết kiệm, tiền ra chỉ ghi là khoản gửi có kỳ hạn.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('category-picker')).toBeNull();
    expect(screen.queryByTestId('entry-category-row')).toBeNull();
    // Missing deposit history returns 404 and leaves the form usable.
    expect(screen.queryAllByTestId(/^deposit-term-\d+$/)).toHaveLength(0);
    expect(screen.getByTestId('deposit-rate')).toHaveAttribute('inputmode', 'decimal');
    expect(screen.getByTestId('entry-save-btn')).toHaveTextContent('Gửi tiết kiệm · 50.000.000₫');
  });

  it('fills the end date from the term dropdown and shows the summary, then saves the deposit', async () => {
    const user = userEvent.setup();
    const { calls } = baseRoutes({
      'POST /api/me/personal/deposits': { deposit: { id: 'd1' } },
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');

    await user.type(await screen.findByTestId('deposit-rate'), '5,2');
    await chooseDepositTerm(user, 6);
    expect(screen.getByTestId('deposit-term-select')).toHaveTextContent('6 tháng');
    expect(screen.getByTestId('deposit-end-date')).toHaveTextContent('11/06/2027');
    expect(screen.getByTestId('deposit-summary')).toHaveTextContent('1.296.438₫');
    expect(screen.getByTestId('deposit-summary')).toHaveTextContent('50.000.000₫');

    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]!.body).toMatchObject({
      walletId: 'w-sav',
      amount: 50_000_000,
      rateBps: 520,
      startDate: '2026-12-11',
      endDate: '2027-06-11',
    });
    expect(await screen.findByTestId('trips-route')).toBeInTheDocument();
  });

  it('starts the next deposit with the settings of the last one, but not its amount', async () => {
    const user = userEvent.setup();
    const { calls } = baseRoutes({
      'POST /api/me/personal/deposits': { deposit: { id: 'd1' } },
    });
    const first = renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '20000000');
    const rate = await screen.findByTestId('deposit-rate');
    expect(rate).toHaveValue('');
    await user.type(rate, '5,2');
    await chooseDepositTerm(user, 6);
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(await screen.findByTestId('trips-route')).toBeInTheDocument();
    first.unmount();

    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '30000000');
    expect(await screen.findByTestId('deposit-rate')).toHaveValue('5,2');
    expect(screen.getByTestId('deposit-term-select')).toHaveTextContent('6 tháng');
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(2));
    expect(depositPosts(calls)[1]!.body).toMatchObject({
      amount: 30_000_000,
      rateBps: 520,
      startDate: '2026-12-11',
      endDate: '2027-06-11',
    });
  });

  it('remembers nothing from a deposit that was not saved', async () => {
    const user = userEvent.setup();
    baseRoutes();
    const first = renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '20000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5,2');
    first.unmount();

    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '30000000');
    expect(await screen.findByTestId('deposit-rate')).toHaveValue('');
  });

  it('blocks a deposit above the wallet balance without a request', async () => {
    const user = userEvent.setup();
    const { calls } = baseRoutes({
      'POST /api/me/personal/deposits': { deposit: { id: 'd1' } },
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '90000000');
    // The everyday wallet could cover it, so pay from the savings wallet by hand.
    await user.click(await screen.findByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-own'));

    await user.type(await screen.findByTestId('deposit-rate'), '5');
    await chooseDepositTerm(user, 3);
    expect(screen.getByTestId('deposit-disabled-reason')).toHaveTextContent('Ví chỉ còn 80.000.000₫.');
    await user.click(screen.getByTestId('entry-save-btn'));
    expect(depositPosts(calls)).toHaveLength(0);
  });

  it('shows the server "exceeds" error from a 422', async () => {
    const user = userEvent.setup();
    baseRoutes({
      'POST /api/me/personal/deposits': () =>
        Response.json(
          {
            error: {
              code: 'VALIDATION',
              message: 'Deposit exceeds wallet balance',
              reason: 'depositExceedsBalance',
            },
          },
          { status: 422 },
        ),
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5');
    await chooseDepositTerm(user, 1);
    await user.click(screen.getByTestId('entry-save-btn'));
    // Under the amount it was about, not below the deposit fields.
    expect(await screen.findByTestId('deposit-balance-error')).toHaveTextContent(
      'Ví chỉ còn 80.000.000₫.',
    );
  });

  it('switching to an everyday wallet brings back Chi and the category grid, keeping the amount', async () => {
    const user = userEvent.setup();
    baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');
    await screen.findByTestId('deposit-rate');

    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-vnd'));

    await waitFor(() => expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Chi'));
    expect(screen.queryByTestId('deposit-rate')).toBeNull();
    expect(screen.getByTestId('amount-display')).toHaveTextContent('50.000.000');
    // The category step is open again (or one tap away behind its fold line).
    const foldLine = screen.queryByTestId('entry-category-row');
    if (foldLine) await user.click(foldLine);
    expect(await screen.findByTestId('category-picker')).toBeInTheDocument();
  });

  it('switching from an everyday wallet to a saving wallet hides the recent categories', async () => {
    const user = userEvent.setup();
    baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-vnd');
    // The recent row shows once there is an amount (B9).
    await user.click(await screen.findByTestId('key-5'));
    expect(await screen.findByTestId('entry-recent-categories')).toBeInTheDocument();

    await user.click(screen.getByTestId('entry-wallet-row'));
    await user.click(await screen.findByTestId('wallet-option-w-sav'));

    await waitFor(() =>
      expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Gửi tiết kiệm'),
    );
    expect(screen.queryByTestId('entry-recent-categories')).toBeNull();
  });

  it("an everyday wallet's category grid has no term-deposit tiles", async () => {
    const user = userEvent.setup();
    baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-vnd');
    await finishAmount(user, '100000');
    await openCategorySheet(user);
    await screen.findByTestId('category-picker');
    expect(screen.getByTestId('category-tile-cat-food')).toBeInTheDocument();
    expect(screen.queryByTestId('category-tile-cat-term-deposit')).toBeNull();
    await closeSheet(user);

    await user.click(screen.getByTestId('entry-tab-income'));
    await openCategorySheet(user);
    await screen.findByTestId('category-picker');
    expect(screen.queryByTestId('category-tile-cat-term-deposit-return')).toBeNull();
  });

  it('after saving shows the snackbar with Undo, which deletes the new deposit', async () => {
    const user = userEvent.setup();
    const { calls } = baseRoutes({
      'POST /api/me/personal/deposits': { deposit: { id: 'd1' } },
      'DELETE /api/me/personal/deposits/d1': null,
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5,2');
    await chooseDepositTerm(user, 6);
    await user.click(screen.getByTestId('entry-save-btn'));

    expect(
      await screen.findByText('Đã gửi tiết kiệm 50.000.000₫ · đáo hạn 11/06/2027'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hoàn tác' }));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.method === 'DELETE' && c.path === '/api/me/personal/deposits/d1'),
      ).toHaveLength(1),
    );
  });

  it('says why Save is off: rate first, then end date, then the balance', async () => {
    const user = userEvent.setup();
    baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '90000000');
    // The everyday wallet could cover it, so pay from the savings wallet by hand.
    await user.click(await screen.findByTestId('entry-cash-wallet-row'));
    await user.click(await screen.findByTestId('cash-wallet-option-own'));

    const reason = await screen.findByTestId('deposit-disabled-reason');
    expect(reason).toHaveTextContent('Nhập lãi suất');
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();

    await user.type(screen.getByTestId('deposit-rate'), '5');
    expect(screen.getByTestId('deposit-disabled-reason')).toHaveTextContent('Chọn ngày đáo hạn');

    await chooseDepositTerm(user, 1);
    expect(screen.getByTestId('deposit-disabled-reason')).toHaveTextContent(
      'Ví chỉ còn 80.000.000₫.',
    );
  });

  it('flags a rate it cannot read, linked to the field', async () => {
    const user = userEvent.setup();
    baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '1000000');
    const rate = await screen.findByTestId('deposit-rate');
    expect(rate).toHaveAttribute('placeholder', '5,2');
    await user.type(rate, 'abc');
    const err = screen.getByTestId('deposit-rate-error');
    expect(err).toHaveTextContent('Nhập lãi suất dạng 5,2');
    expect(rate).toHaveAttribute('aria-describedby', err.id);
  });

  it('names the date buttons with their field', async () => {
    const user = userEvent.setup();
    baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '1000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5');
    await chooseDepositTerm(user, 6);
    expect(screen.getByRole('button', { name: 'Ngày gửi: Hôm nay' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ngày đáo hạn: 11/06/2027' })).toBeInTheDocument();
  });

  it('a non-VND saving wallet keeps the tab label and explains instead of showing the fields', async () => {
    const user = userEvent.setup();
    const usdSaving: WalletDetailView = {
      ...savingWallet,
      id: 'w-usd-sav',
      name: 'USD saving',
      currency: 'USD',
      balance: 100_000,
      startAmount: 100_000,
    };
    baseRoutes({
      'GET /api/me/personal/wallets': { wallets: [everydayWallet, savingWallet, usdSaving] },
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-usd-sav');
    await finishAmount(user, '100');

    await waitFor(() =>
      expect(screen.getByTestId('entry-tab-expense')).toHaveTextContent('Gửi tiết kiệm'),
    );
    expect(screen.getByTestId('deposit-needs-vnd')).toHaveTextContent(
      'Khoản gửi có kỳ hạn hiện chỉ dùng cho ví tiết kiệm VND.',
    );
    expect(screen.getByTestId('deposit-only-hint')).toBeInTheDocument();
    expect(screen.queryByTestId('deposit-rate')).toBeNull();
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();
  });

  it('does not remember the saving wallet for the next "+"', async () => {
    const user = userEvent.setup();
    const { calls } = baseRoutes({
      'POST /api/me/personal/deposits': { deposit: { id: 'd1' } },
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5');
    await chooseDepositTerm(user, 1);
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(await screen.findByTestId('trips-route')).toBeInTheDocument();
    expect(localStorage.getItem('cc.personal.lastWallet')).toBeNull();
  });

  it('an already-ended deposit is not held to today\'s balance and says it comes straight back', async () => {
    const user = userEvent.setup();
    const { calls } = baseRoutes({
      'POST /api/me/personal/deposits': { deposit: { id: 'd1' } },
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    // More than the 80.000.000₫ balance.
    await finishAmount(user, '90000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5,2');
    fireEvent.change(screen.getByTestId('deposit-start-date-input'), {
      target: { value: '2026-06-11' },
    });
    fireEvent.change(screen.getByTestId('deposit-end-date-input'), {
      target: { value: '2026-12-11' },
    });

    expect(screen.queryByTestId('deposit-disabled-reason')).toBeNull();
    expect(screen.getByTestId('deposit-summary-title')).toHaveTextContent(
      'Đã đáo hạn: lưu xong, gốc + lãi về ví ngay (ghi ngày 11/12/2026).',
    );
    expect(screen.getByTestId('deposit-summary')).not.toHaveTextContent('chưa tính vào số dư');
    expect(screen.getByTestId('entry-save-btn')).toBeEnabled();

    await user.click(screen.getByTestId('entry-save-btn'));
    expect(depositPosts(calls)).toHaveLength(0);
    await user.click(await screen.findByTestId('deposit-save-anyway'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]!.body).toMatchObject({
      amount: 90_000_000,
      startDate: '2026-06-11',
      endDate: '2026-12-11',
    });
    // 90.000.000 × 5,2% × 183 days / 365.
    expect(
      await screen.findByText('Đã ghi khoản gửi đã đáo hạn · +2.346.411₫ lãi'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hoàn tác' })).toBeInTheDocument();
  });

  it('says so when Undo cannot delete the new deposit', async () => {
    const user = userEvent.setup();
    baseRoutes({
      'POST /api/me/personal/deposits': { deposit: { id: 'd1' } },
      'DELETE /api/me/personal/deposits/d1': () =>
        Response.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 }),
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav', { mutationRetryDelay: 0 });
    await finishAmount(user, '50000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5');
    await chooseDepositTerm(user, 1);
    await user.click(screen.getByTestId('entry-save-btn'));
    await user.click(await screen.findByRole('button', { name: 'Hoàn tác' }));
    expect(
      await screen.findByText('Không hoàn tác được. Hãy xóa khoản gửi trong ví.'),
    ).toBeInTheDocument();
  });

  it('an end date not after the start says so, and the picker starts the day after', async () => {
    const user = userEvent.setup();
    baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '1000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5');
    expect(screen.getByTestId('deposit-end-date-input')).toHaveAttribute('min', '2026-12-12');
    fireEvent.change(screen.getByTestId('deposit-end-date-input'), {
      target: { value: '2026-12-11' },
    });
    expect(screen.getByTestId('deposit-disabled-reason')).toHaveTextContent(
      'Ngày đáo hạn phải sau ngày gửi',
    );
    expect(screen.getByTestId('entry-save-btn')).toBeDisabled();
  });

  it('links the reason to Save', async () => {
    const user = userEvent.setup();
    baseRoutes();
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '1000000');
    const reason = await screen.findByTestId('deposit-disabled-reason');
    expect(reason.id).not.toBe('');
    expect(screen.getByTestId('entry-save-btn')).toHaveAttribute('aria-describedby', reason.id);
  });

  it('changing the end date with a term selected moves the start, updates interest and already-ended state', async () => {
    const user = userEvent.setup();
    const { calls } = baseRoutes({
      'POST /api/me/personal/deposits': { deposit: { id: 'd1' } },
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '90000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5,2');
    await chooseDepositTerm(user, 3);

    // Picking today as end with 3 months moves start back to 2026-09-11 (91 days).
    fireEvent.change(screen.getByTestId('deposit-end-date-input'), {
      target: { value: '2026-12-11' },
    });

    expect(screen.getByTestId('deposit-start-date-input')).toHaveValue('2026-09-11');
    expect(screen.getByTestId('deposit-term-select')).toHaveTextContent('3 tháng');
    expect(screen.getByTestId('deposit-summary-title')).toHaveTextContent(
      'Đã đáo hạn: lưu xong, gốc + lãi về ví ngay (ghi ngày 11/12/2026).',
    );
    expect(screen.getByTestId('entry-save-btn')).toBeEnabled();

    await user.click(screen.getByTestId('entry-save-btn'));
    expect(depositPosts(calls)).toHaveLength(0);
    await user.click(await screen.findByTestId('deposit-save-anyway'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]!.body).toMatchObject({
      amount: 90_000_000,
      startDate: '2026-09-11',
      endDate: '2026-12-11',
    });
    // 90.000.000 × 5,2% × 91 days / 365 = 1.166.795₫.
    expect(
      await screen.findByText('Đã ghi khoản gửi đã đáo hạn · +1.166.795₫ lãi'),
    ).toBeInTheDocument();
  });
});

describe('EntryPage — tags on a deposit', () => {
  it('shows the tags row with the note and sends a new tag', async () => {
    const user = userEvent.setup();
    const { calls } = baseRoutes({
      'GET /api/me/personal/tags': { tags: [] },
      'POST /api/me/personal/deposits': { deposit: { id: 'd1' } },
    });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');

    const row = await screen.findByTestId('entry-row-field-tags');
    expect(screen.getByTestId('entry-essentials')).toContainElement(row);
    await user.click(row);
    await user.type(screen.getByTestId('tag-input-field'), 'Mua xe{Enter}');
    expect(row).toHaveTextContent('#Mua xe');

    await user.type(screen.getByTestId('deposit-rate'), '5');
    await chooseDepositTerm(user, 6);
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]!.body).toMatchObject({ tags: ['Mua xe'] });
  });

  it('leaves tags out of the request when none are added', async () => {
    const user = userEvent.setup();
    const { calls } = baseRoutes({ 'POST /api/me/personal/deposits': { deposit: { id: 'd1' } } });
    renderEntryPage('/entries/new?type=expense&wallet=w-sav');
    await finishAmount(user, '50000000');
    await user.type(await screen.findByTestId('deposit-rate'), '5');
    await chooseDepositTerm(user, 6);
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
    expect(depositPosts(calls)[0]!.body).not.toHaveProperty('tags');
  });
});

it('warns before the rate is filled and returns to the date without posting', async () => {
  const user = userEvent.setup();
  const { calls } = baseRoutes({ 'POST /api/me/personal/deposits': { deposit: { id: 'd' } } });
  renderEntryPage('/entries/new?type=expense&wallet=w-sav');
  await finishAmount(user, '3650000');
  fireEvent.change(await screen.findByTestId('deposit-start-date-input'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2026-12-10' } });
  expect(screen.getByTestId('deposit-date-warning')).toHaveTextContent('10/12/2026');
  await user.type(screen.getByTestId('deposit-rate'), '10');
  await user.click(screen.getByTestId('entry-save-btn'));
  const body = await screen.findByTestId('deposit-confirm-body');
  for (const value of ['10/12/2026', '3.650.000₫', '9.000₫', 'Tiết kiệm']) expect(body).toHaveTextContent(value);
  await user.click(screen.getByTestId('deposit-change-date'));
  await waitFor(() => expect(screen.getByTestId('deposit-end-date')).toHaveFocus());
  expect(depositPosts(calls)).toHaveLength(0);
  fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2026-12-12' } });
  expect(screen.queryByTestId('deposit-date-warning')).toBeNull();
  await user.click(screen.getByTestId('entry-save-btn'));
  await waitFor(() => expect(depositPosts(calls)).toHaveLength(1));
});

it('does not call the interest of an ended deposit an estimate', async () => {
  const user = userEvent.setup();
  baseRoutes();
  renderEntryPage('/entries/new?type=expense&wallet=w-sav');
  await finishAmount(user, '3650000');
  fireEvent.change(await screen.findByTestId('deposit-start-date-input'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2027-03-01' } });
  await user.type(screen.getByTestId('deposit-rate'), '10');
  expect(screen.getByTestId('entry-deposit-summary')).toHaveTextContent('lãi ước tính');
  fireEvent.change(screen.getByTestId('deposit-end-date-input'), { target: { value: '2026-12-10' } });
  expect(screen.getByTestId('entry-deposit-summary')).toHaveTextContent('lãi +91.000₫');
  expect(screen.getByTestId('entry-deposit-summary')).not.toHaveTextContent('ước tính');
});
