import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  InboxItemView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '@cc/web-shared/test/render';
import { InboxItemPanel } from '../InboxItemPanel';

beforeEach(() => {
  localStorage.clear();
  setLang('vi', false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const vcbWallet: WalletDetailView = {
  id: 'w-vcb',
  name: 'VCB',
  currency: 'VND',
  balance: 10_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 10_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 10_000_000,
  icon: 'bank',
  sortOrder: 0,
  archived: false,
  entryCount: 5,
  excludeFromReports: false,
};

const categoriesResp: CategoriesResponse = {
  categories: [
    { id: 'cat-food', type: 'expense', name: 'Ăn uống', icon: 'utensils', parentId: null, sortOrder: 0, hidden: false },
    { id: 'cat-move', type: 'expense', name: 'Di chuyển', icon: 'bus', parentId: null, sortOrder: 1, hidden: false },
    { id: 'cat-shop', type: 'expense', name: 'Mua sắm', icon: 'bag', parentId: null, sortOrder: 2, hidden: false },
    { id: 'cat-bill', type: 'expense', name: 'Hóa đơn', icon: 'receipt', parentId: null, sortOrder: 3, hidden: false },
    { id: 'cat-extra', type: 'expense', name: 'Khác', icon: 'tag', parentId: null, sortOrder: 4, hidden: false },
    { id: 'cat-salary', type: 'income', name: 'Lương', icon: 'wallet', parentId: null, sortOrder: 0, hidden: false },
  ] satisfies CategoryView[],
  recentIds: ['cat-salary', 'cat-food', 'cat-move', 'cat-shop', 'cat-bill', 'cat-extra'],
};

function makeUncategorizedItem(): InboxItemView {
  return {
    id: 'cap-nocat',
    kind: 'capture',
    ruleId: null,
    dueOn: '2026-11-29',
    draft: null,
    status: 'waiting',
    meta: null,
    createdOn: '2026-11-29',
    waitingDays: 0,
    capture: {
      draft: {
        type: 'expense',
        amount: 65_000,
        currency: 'VND',
        walletId: 'w-vcb',
        categoryId: null,
        merchant: 'HIGHLANDS COFFEE',
        occurredAt: '2026-11-29T12:40:00.000Z',
        note: null,
        tags: [],
      },
      meta: {
        source: 'VCB',
        templateId: null,
        trusted: false,
        explicitFields: false,
        notPayment: false,
        accountLast4: '1234',
        balance: 9_935_000,
        merchantKey: 'HIGHLANDS COFFEE',
        clue: null,
        needsAmount: false,
      },
      hasRaw: true,
      flags: [],
      looksFine: false,
    },
  };
}

function renderPanel(item: InboxItemView) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const utils = render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <InboxItemPanel item={item} />
        </MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('InboxItemPanel recent category chips', () => {
  it('shows up to 4 recent categories of the right type and tapping one enables Xác nhận', async () => {
    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': categoriesResp,
    });

    renderPanel(makeUncategorizedItem());

    const recentRow = await screen.findByTestId('inbox-recent-categories');
    expect(recentRow.querySelectorAll('button')).toHaveLength(4);
    expect(screen.queryByTestId('inbox-recent-cat-cat-salary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('inbox-recent-cat-cat-extra')).not.toBeInTheDocument();

    const confirmBtn = screen.getByTestId('inbox-panel-confirm');
    expect(confirmBtn).toBeDisabled();
    expect(screen.getByTestId('inbox-panel-confirm-reason')).toHaveTextContent(
      'Chọn danh mục để xác nhận',
    );

    fireEvent.click(screen.getByTestId('inbox-recent-cat-cat-food'));

    await waitFor(() => {
      expect(confirmBtn).not.toBeDisabled();
    });
    expect(screen.queryByTestId('inbox-panel-confirm-reason')).not.toBeInTheDocument();
    expect(screen.getByTestId('inbox-recent-cat-cat-food')).toHaveAttribute('aria-pressed', 'true');
  });
});
