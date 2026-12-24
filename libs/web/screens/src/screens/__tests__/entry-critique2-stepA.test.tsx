import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CategoriesResponse, CategoryView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { readLastWallet, writeLastWallet } from '@cc/web-data-access/personalMoney';
import { mockApi } from '../../test/render';
import { finishAmount, openDetails, clickCategoryTile } from '../../test/entry';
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
const bank: WalletDetailView = { ...vndCash, id: 'w-bank', name: 'Ngân hàng', isDefault: false, sortOrder: 1 };
const binance: WalletDetailView = {
  ...vndCash,
  id: 'w-bin',
  name: 'Binance',
  currency: 'USDT',
  isDefault: false,
  // These tests are about currency; an investment wallet would open on Mua instead.
  kind: 'everyday',
  sortOrder: 2,
  balance: 100_000,
  startAmount: 100_000,
  vndValue: 2_500_000,
};
const binance2: WalletDetailView = { ...binance, id: 'w-bin2', name: 'Binance 2', sortOrder: 3 };
const foodCat: CategoryView = {
  id: 'cat-food',
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  parentId: null,
  sortOrder: 0,
  hidden: false,
  // Shown on the Binance wallets on purpose: these tests are about currency, not visibility (#130).
  walletOverrides: [
    { walletId: 'w-bin', visible: true },
    { walletId: 'w-bin2', visible: true },
  ],
};
const categoriesResp: CategoriesResponse = { categories: [foodCat], recentIds: ['cat-food'] };

function renderEntryPage(route: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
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

function setup(posts: unknown[], failFirst = false) {
  let n = 0;
  mockApi({
    'GET /api/me/ledger': { tripId: 't-led', ownerPid: 'p-me' },
    'GET /api/me/personal/wallets': { wallets: [vndCash, bank, binance, binance2] },
    'GET /api/me/personal/categories': categoriesResp,
    'POST /api/me/personal/transactions': (init?: RequestInit) => {
      posts.push(JSON.parse(String(init?.body ?? '{}')));
      n += 1;
      return failFirst && n === 1
        ? Response.json({ error: { code: 'x', message: 'boom' } }, { status: 500 })
        : Response.json({ entries: [] }, { status: 201 });
    },
  });
}

async function openKeypad() {
  if (!screen.queryByTestId('amount-keypad')) {
    const fold = screen.queryByTestId('amount-display');
    fireEvent.click(fold ?? screen.getByTestId('amount-display'));
  }
  await screen.findByTestId('amount-keypad');
}

function typeAmountAndCategory() {
  fireEvent.click(screen.getByTestId('key-3'));
  fireEvent.click(screen.getByTestId('key-5'));
  fireEvent.click(screen.getByTestId('key-done'));
  // B9: the category grid lives in a sheet opened from the "Danh mục" row.
  fireEvent.click(screen.getByTestId('entry-category-row'));
  fireEvent.click(screen.getByTestId('category-tile-cat-food'));
}

describe('EntryPage critique 2 step A — never the wrong wallet or currency', () => {
  it('saving a transfer does not change the remembered wallet; a Chi does', async () => {
    const user = userEvent.setup();
    writeLastWallet('w-bank');
    const posts: unknown[] = [];
    setup(posts);
    const first = renderEntryPage('/entries/new?type=transfer');
    await finishAmount(user, '5000');
    fireEvent.click(screen.getByTestId('entry-wallet-row'));
    fireEvent.click(await screen.findByTestId('wallet-option-w-bin'));
    fireEvent.click(screen.getByTestId('entry-to-wallet-row'));
    fireEvent.click(await screen.findByTestId('wallet-option-w-bin2'));
    fireEvent.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(posts.length).toBeGreaterThan(0));
    expect(readLastWallet()).toBe('w-bank');
    first.unmount();

    posts.length = 0;
    renderEntryPage('/entries/new?type=expense');
    await finishAmount(user, '5000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    await openDetails(user);
    fireEvent.click(screen.getByTestId('entry-wallet-row'));
    fireEvent.click(await screen.findByTestId('wallet-option-w-vnd'));
    fireEvent.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(readLastWallet()).toBe('w-vnd');
  });

  it('shows one top wallet row above the amount with icon and title, keeps keypad open on pick, and remembers on save', async () => {
    const user = userEvent.setup();
    writeLastWallet('w-bin');
    const posts: unknown[] = [];
    setup(posts);

    const a = renderEntryPage('/entries/new?type=expense');
    await screen.findByTestId('amount-keypad');
    const binRow = await screen.findByTestId('entry-wallet-row');
    const amountBox = screen.getByTestId('amount-display');
    expect(binRow).toHaveAccessibleName('Ví: Binance, USDT');
    expect(binRow).toHaveTextContent('Binance');
    expect(screen.getByTestId('entry-wallet-currency')).toHaveTextContent('USDT');
    expect(amountBox).toHaveAccessibleName('Số tiền: chưa nhập');
    expect(
      binRow.compareDocumentPosition(amountBox) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByTestId('entry-wallet-chips')).toBeNull();
    expect(screen.queryByTestId('amount-wallet-chip')).toBeNull();

    // Tapping the top wallet row opens the picker without closing the docked keypad
    await user.click(binRow);
    expect(await screen.findByTestId('wallet-picker-list')).toBeInTheDocument();
    expect(screen.getByTestId('amount-keypad')).toBeInTheDocument();

    // Picking Ngân hàng updates the top row (without VND pill) and keeps the keypad open
    await user.click(screen.getByTestId('wallet-option-w-bank'));
    await waitFor(() => {
      expect(screen.queryByTestId('wallet-picker-list')).toBeNull();
    });
    const bankRow = screen.getByTestId('entry-wallet-row');
    expect(bankRow).toHaveAccessibleName('Ví: Ngân hàng, VND');
    expect(bankRow).toHaveTextContent('Ngân hàng');
    expect(screen.queryByTestId('entry-wallet-currency')).toBeNull();
    expect(screen.getByTestId('amount-keypad')).toBeInTheDocument();

    // Folding amount keeps the top wallet row visible and avoids repeating the wallet on the folded line
    await finishAmount(user, '35000');
    await clickCategoryTile(user, 'category-tile-cat-food');
    const folded = await screen.findByTestId('amount-display');
    expect(folded).toHaveTextContent('35.000');
    expect(folded).not.toHaveTextContent('Ngân hàng');
    expect(screen.getByTestId('entry-wallet-row')).toHaveTextContent('Ngân hàng');

    // Saving remembers the picked wallet for the next entry
    await user.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(readLastWallet()).toBe('w-bank');
    a.unmount();

    renderEntryPage('/entries/new?type=expense');
    const nextRow = await screen.findByTestId('entry-wallet-row');
    expect(nextRow).toHaveAccessibleName('Ví: Ngân hàng, VND');
    expect(nextRow).toHaveTextContent('Ngân hàng');
    expect(screen.queryByTestId('entry-wallet-currency')).toBeNull();
  });

  it('non-VND first save asks; Đổi ví opens the picker and posts nothing; Lưu posts once', async () => {
    writeLastWallet('w-bin');
    const posts: unknown[] = [];
    setup(posts);
    renderEntryPage('/entries/new?type=expense');
    await screen.findByTestId('amount-keypad');
    typeAmountAndCategory();
    fireEvent.click(screen.getByTestId('entry-save-btn'));
    await screen.findByText('Lưu bằng USDT?');
    await waitFor(() =>
      expect(screen.getByTestId('entry-live-region').textContent).toContain('Lưu bằng USDT?'),
    );
    fireEvent.click(screen.getByTestId('foreign-change-wallet'));
    expect(await screen.findByTestId('wallet-picker-list')).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    fireEvent.click(screen.getByTestId('wallet-option-w-bin'));
    await openKeypad();
    fireEvent.click(screen.getByTestId('key-done'));
    fireEvent.click(screen.getByTestId('entry-save-btn'));
    fireEvent.click(await screen.findByTestId('foreign-save'));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ walletId: 'w-bin', amount: 3500 });
  });

  it('second save on the same visit does not ask again', async () => {
    writeLastWallet('w-bin');
    const posts: unknown[] = [];
    setup(posts, true);
    renderEntryPage('/entries/new?type=expense');
    await screen.findByTestId('amount-keypad');
    typeAmountAndCategory();
    fireEvent.click(screen.getByTestId('entry-save-btn'));
    fireEvent.click(await screen.findByTestId('foreign-save'));
    await waitFor(() => expect(posts).toHaveLength(1));
    await openKeypad();
    await waitFor(() => expect(screen.getByTestId('key-done')).not.toBeDisabled());
    fireEvent.click(screen.getByTestId('key-done'));
    fireEvent.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(screen.queryByTestId('foreign-save')).toBeNull();
  });

  it('transfers never ask', async () => {
    const user = userEvent.setup();
    writeLastWallet('w-bin');
    const posts: unknown[] = [];
    setup(posts);
    renderEntryPage('/entries/new?type=transfer');
    await finishAmount(user, '5000');
    await user.click(await screen.findByTestId('amount-received-box'));
    await finishAmount(user, '5000');
    fireEvent.click(screen.getByTestId('entry-to-wallet-row'));
    fireEvent.click(await screen.findByTestId('wallet-option-w-bin2'));
    fireEvent.click(screen.getByTestId('entry-save-btn'));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(screen.queryByTestId('foreign-save')).toBeNull();
  });
});
