import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import type { CategoryView, InboxItemView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { InboxItemPanel } from '../inbox/InboxItemPanel';
import { InboxRow, formatInboxAppSource } from '../inbox/InboxRow';

afterEach(() => {
  vi.unstubAllGlobals();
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

const foodCategory: CategoryView = {
  id: 'cat-food',
  parentId: null,
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  hidden: false,
  sortOrder: 0,
};

function captureItem(id: string, test: boolean, source: string): InboxItemView {
  return {
    id,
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
        amount: null,
        currency: 'VND',
        walletId: null,
        categoryId: null,
        merchant: 'CoinCrew',
        occurredAt: '2026-11-29T01:40:00.000Z',
        note: null,
        tags: [],
      },
      meta: {
        source,
        templateId: null,
        trusted: false,
        explicitFields: false,
        notPayment: false,
        accountLast4: null,
        balance: null,
        merchantKey: null,
        clue: null,
        needsAmount: true,
        ...(test ? { test: true as const } : {}),
      },
      hasRaw: true,
      flags: [],
      looksFine: false,
    },
  };
}

function mockInboxApi() {
  mockApi({
    'GET /api/me/personal/inbox': { days: [], dismissed: [], notPayment: [], oldestWaitingDays: 0 },
    'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
    'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
    'GET /api/me/personal/assets': { assets: [] },
  });
}

function renderRow(item: InboxItemView) {
  renderAt(
    <InboxRow
      item={item}
      walletsById={new Map([[vcbWallet.id, vcbWallet]])}
      categoriesById={new Map([[foodCategory.id, foodCategory]])}
      assetsById={new Map()}
      onOpen={() => {}}
      onConfirm={() => {}}
      onDismiss={() => {}}
      onOpenFlag={() => {}}
    />,
    { route: '/inbox', path: '/inbox' },
  );
  act(() => {
    setLang('vi', false);
  });
}

describe('inbox test item panel (F3, F9)', () => {
  it.each(['panel', 'card'] as const)(
    'the %s view shows the note, the Thử pill, a primary dismiss and no pickers',
    async (variant) => {
      mockInboxApi();
      const item = captureItem('c-test', true, 'cc.test');
      renderAt(<InboxItemPanel item={item} variant={variant} onLater={() => {}} />, {
        route: '/inbox',
        path: '/inbox',
      });
      act(() => {
        setLang('vi', false);
      });

      const panel = await screen.findByTestId('inbox-panel-c-test');
      expect(screen.getByTestId('inbox-panel-test-note')).toHaveTextContent(
        'Tin thử từ MacroDroid: chỉ để kiểm tra, không thành giao dịch.',
      );
      expect(screen.getByTestId('inbox-panel-test-pill')).toHaveTextContent('Thử');
      const dismiss = within(panel).getAllByTestId('inbox-panel-dismiss');
      expect(dismiss).toHaveLength(1);
      expect(dismiss[0]).toHaveClass('fsl-button--primary');
      expect(screen.queryByTestId('inbox-panel-wallet-chip')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inbox-panel-category-chip')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inbox-panel-confirm-reason')).not.toBeInTheDocument();
      expect(screen.queryByTestId('inbox-card-later')).not.toBeInTheDocument();
      expect(panel).toHaveTextContent('MacroDroid · thử');
    },
  );

  it('a test row keeps the Thử pill but drops the needs-amount and unfamiliar flags', () => {
    renderRow(captureItem('c-test', true, 'cc.test'));

    const row = screen.getByTestId('inbox-row-c-test');
    expect(within(row).getByTestId('inbox-test-pill')).toHaveTextContent('Thử');
    expect(row).not.toHaveTextContent('Mẫu tin mới');
    expect(row.querySelector('.bg-warning-soft')).toBeNull();
  });

  it('a com.VCB row shows the app name "VCB Digibank"', () => {
    renderRow(captureItem('c-vcb', false, 'android:com.VCB'));

    expect(screen.getByTestId('inbox-row-c-vcb')).toHaveTextContent('VCB Digibank');
  });

  it('formatInboxAppSource maps packages to app names and keeps the old fallback', () => {
    expect(formatInboxAppSource('android:com.mservice.momotransfer', 'Lặp lại')).toBe('MoMo');
    expect(formatInboxAppSource('android:cc.test', 'Lặp lại', null, 'Sheet', 'MacroDroid · thử')).toBe(
      'MacroDroid · thử',
    );
    expect(formatInboxAppSource('apple_pay', 'Lặp lại')).toBe('Apple Pay');
    expect(formatInboxAppSource(null, 'Lặp lại')).toBe('Lặp lại');
  });
});
