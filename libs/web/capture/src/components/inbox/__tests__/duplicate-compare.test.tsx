import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type {
  CategoriesResponse,
  CategoryView,
  InboxFlagView,
  InboxItemView,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { browserPlatform, PlatformProvider } from '@cc/web-platform';
import { mockApi } from '@cc/web-shared/test/render';
import { DuplicateCompare } from '../DuplicateCompare';
import { DuplicateSheet } from '../DuplicateSheet';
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

const categoriesResp: CategoriesResponse = {
  categories: [foodCat],
  recentIds: ['cat-food'],
};

function makeCaptureItem(
  overrides: {
    id?: string;
    amount?: number;
    merchant?: string;
    source?: string;
    type?: 'expense' | 'income';
    flags?: InboxFlagView[];
  } = {},
): InboxItemView {
  return {
    id: overrides.id ?? 'cap-1',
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
        type: overrides.type ?? 'expense',
        amount: overrides.amount ?? 85_000,
        currency: 'VND',
        walletId: 'w-vcb',
        categoryId: 'cat-food',
        merchant: overrides.merchant ?? 'GRAB FOOD',
        occurredAt: '2026-11-29T12:40:00.000Z',
        note: null,
        tags: [],
      },
      meta: {
        source: overrides.source ?? 'android:com.VCB',
        templateId: 'tpl-1',
        trusted: true,
        explicitFields: false,
        notPayment: false,
        accountLast4: '1234',
        balance: null,
        merchantKey: 'GRAB FOOD',
        clue: null,
        needsAmount: false,
      },
      hasRaw: false,
      flags: overrides.flags ?? [],
      looksFine: false,
    },
  };
}

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const utils = render(
    <PlatformProvider platform={browserPlatform}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </PlatformProvider>,
  );
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('DuplicateCompare', () => {
  const walletsById = new Map<string, WalletDetailView>([[vcbWallet.id, vcbWallet]]);

  it('renders each match kind with its own amount, labels, button descriptions, and never raw "android:"', () => {
    const cases: {
      flag: InboxFlagView;
      expectedLabel: string;
      expectedAmountText: string;
      expectedPlace: string;
      itemType?: 'expense' | 'income';
    }[] = [
      {
        flag: {
          kind: 'transaction',
          id: 'tx-1',
          summary: {
            amount: 90_000,
            currency: 'VND',
            title: 'Ăn trưa văn phòng',
            at: '2026-11-29T12:15:00+07:00',
            walletName: 'Tiền mặt',
            groupName: null,
          },
        },
        expectedLabel: 'Đã ghi trong sổ',
        expectedAmountText: '90.000',
        expectedPlace: 'Tiền mặt',
      },
      {
        flag: {
          kind: 'item',
          id: 'cap-2',
          summary: {
            amount: 85_000,
            currency: 'VND',
            title: 'Highlands Coffee',
            at: '2026-11-29T12:35:00.000Z',
            walletName: 'VCB',
            groupName: null,
          },
        },
        expectedLabel: 'Khoản chờ khác',
        expectedAmountText: '85.000',
        expectedPlace: 'VCB',
      },
      {
        flag: {
          kind: 'group_expense',
          id: 'gx-1',
          summary: {
            amount: 300_000,
            currency: 'VND',
            title: 'Cầu lông tối thứ 7',
            at: '2026-11-29',
            walletName: null,
            groupName: 'Hội cầu lông',
          },
        },
        expectedLabel: 'Đã có trong nhóm Hội cầu lông',
        expectedAmountText: '300.000',
        expectedPlace: 'Hội cầu lông',
      },
      {
        flag: {
          kind: 'group_payment',
          id: 'gp-1',
          summary: {
            amount: 150_000,
            currency: 'VND',
            title: 'Minh chuyển khoản',
            at: '2026-11-29',
            walletName: null,
            groupName: 'Chuyến Đà Lạt',
          },
        },
        expectedLabel: 'Khoản nhận trong nhóm Chuyến Đà Lạt',
        expectedAmountText: '150.000',
        expectedPlace: 'Chuyến Đà Lạt',
        itemType: 'income',
      },
    ];

    for (const tc of cases) {
      const item = makeCaptureItem({
        amount: 85_000,
        source: 'android:com.VCB',
        type: tc.itemType ?? 'expense',
        flags: [tc.flag],
      });

      const { unmount } = wrap(
        <DuplicateCompare
          item={item}
          flag={tc.flag}
          walletsById={walletsById}
          onResolve={vi.fn()}
        />,
      );

      const newCard = screen.getByTestId('duplicate-card-new');
      const matchedCard = screen.getByTestId('duplicate-card-matched');

      expect(newCard).toHaveTextContent('Khoản mới');
      expect(newCard).toHaveTextContent('85.000');
      expect(newCard).toHaveTextContent('Vietcombank');

      expect(matchedCard).toHaveTextContent(tc.expectedLabel);
      expect(matchedCard).toHaveTextContent(tc.expectedAmountText);
      expect(matchedCard).toHaveTextContent(tc.expectedPlace);

      expect(screen.getByText('Giữ khoản đã có, bỏ khoản mới')).toBeInTheDocument();
      expect(screen.getByText('Cả hai được ghi riêng')).toBeInTheDocument();
      expect(document.body.textContent).not.toContain('android:');

      unmount();
    }
  });

  it('InboxItemPanel renders DuplicateCompare with no raw "android:" text', async () => {
    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': categoriesResp,
    });

    const flag: InboxFlagView = {
      kind: 'group_expense',
      id: 'gx-9',
      summary: {
        amount: 220_000,
        currency: 'VND',
        title: 'Lẩu gà lá é',
        at: '2026-11-29',
        walletName: null,
        groupName: 'Nhóm ăn trưa',
      },
    };
    const item = makeCaptureItem({
      amount: 220_000,
      source: 'android:com.VCB',
      flags: [flag],
    });

    wrap(<InboxItemPanel item={item} />);

    const compare = await screen.findByTestId('inbox-panel-duplicate-cards');
    expect(compare).toHaveAttribute('data-duplicate-compare', 'true');
    expect(within(compare).getByTestId('duplicate-card-matched')).toHaveTextContent(
      'Đã có trong nhóm Nhóm ăn trưa',
    );
    expect(document.body.textContent).not.toContain('android:');
  });

  it('DuplicateSheet renders DuplicateCompare with no raw "android:" text', async () => {
    const flag: InboxFlagView = {
      kind: 'transaction',
      id: 'tx-9',
      summary: {
        amount: 85_000,
        currency: 'VND',
        title: 'Bún bò Huế',
        at: '2026-11-29T19:30:00+07:00',
        walletName: 'VCB',
        groupName: null,
      },
    };
    const item = makeCaptureItem({
      amount: 85_000,
      source: 'android:com.VCB',
      flags: [flag],
    });

    wrap(
      <DuplicateSheet
        item={item}
        flag={flag}
        walletsById={walletsById}
        allItemsById={new Map([[item.id, item]])}
        onClose={vi.fn()}
        onResolved={vi.fn()}
      />,
    );

    const compare = await screen.findByTestId('inbox-duplicate-sheet');
    expect(compare).toHaveAttribute('data-duplicate-compare', 'true');
    expect(within(compare).getByTestId('duplicate-card-matched')).toHaveTextContent(
      'Đã ghi trong sổ',
    );
    expect(within(compare).getByTestId('duplicate-card-matched')).toHaveTextContent(
      'Bún bò Huế',
    );
    expect(document.body.textContent).not.toContain('android:');
  });
});
