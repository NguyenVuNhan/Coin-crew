import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import type { CategoryView, InboxItemView, InboxResponse, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { InboxScreen } from '../../screens/InboxScreen';
import { InboxRow } from '../inbox/InboxRow';

vi.mock('@cc/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/core')>();
  return { ...actual, vnDate: () => '2026-11-29' };
});

beforeEach(() => {
  localStorage.clear();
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

const foodCategory: CategoryView = {
  id: 'cat-food',
  parentId: null,
  type: 'expense',
  name: 'Ăn uống',
  icon: 'utensils',
  hidden: false,
  sortOrder: 0,
};

/** A complete, otherwise quick-confirmable capture item; `test` marks a MacroDroid test arrival. */
function captureItem(id: string, test: boolean): InboxItemView {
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
        amount: 50_000,
        currency: 'VND',
        walletId: 'w-vcb',
        categoryId: 'cat-food',
        merchant: 'CoinCrew test',
        occurredAt: '2026-11-29T01:40:00.000Z',
        note: null,
        tags: [],
      },
      meta: {
        source: 'android:com.VCB',
        templateId: 'tpl-1',
        trusted: true,
        explicitFields: false,
        notPayment: false,
        accountLast4: null,
        balance: null,
        merchantKey: null,
        clue: null,
        needsAmount: false,
        ...(test ? { test: true as const } : {}),
      },
      hasRaw: true,
      flags: [],
      looksFine: false,
    },
  };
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

describe('inbox test items (meta.test)', () => {
  it('a test item shows the "Thử" pill and only the dismiss action', () => {
    renderRow(captureItem('c-test', true));

    expect(screen.getByTestId('inbox-test-pill')).toHaveTextContent('Thử');
    expect(screen.queryByTestId('inbox-row-confirm-c-test')).not.toBeInTheDocument();
    expect(screen.getByTestId('inbox-row-dismiss-c-test')).toBeInTheDocument();
  });

  it('the same item without meta.test keeps its confirm action and has no pill', () => {
    renderRow(captureItem('c-real', false));

    expect(screen.queryByTestId('inbox-test-pill')).not.toBeInTheDocument();
    expect(screen.getByTestId('inbox-row-confirm-c-real')).toBeInTheDocument();
  });

  it('the review card for a test item has no confirm or edit button, only dismiss', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
    localStorage.setItem('cc.inbox.view', 'card');

    const inbox: InboxResponse = {
      days: [{ date: '2026-11-29', items: [captureItem('c-test', true)], fineCount: 0 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };
    mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
    act(() => {
      setLang('vi', false);
    });

    expect(await screen.findByTestId('inbox-card-c-test')).toBeInTheDocument();
    expect(screen.queryByTestId('inbox-panel-confirm')).not.toBeInTheDocument();
    expect(screen.queryByTestId('inbox-panel-edit')).not.toBeInTheDocument();
    expect(screen.getByTestId('inbox-panel-dismiss')).toBeInTheDocument();
  });

  it('a day holding only test items shows no "confirm 3 times" learning hint', async () => {
    localStorage.setItem('cc.inbox.view', 'list');
    const untrustedTest = captureItem('c-test', true);
    untrustedTest.capture!.meta.trusted = false;

    mockApi({
      'GET /api/me/personal/inbox': {
        days: [{ date: '2026-11-29', items: [untrustedTest], fineCount: 0 }],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
      } satisfies InboxResponse,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
    act(() => {
      setLang('vi', false);
    });

    expect(await screen.findByTestId('inbox-day-2026-11-29')).toBeInTheDocument();
    expect(screen.queryByTestId('inbox-day-trust-hint-2026-11-29')).not.toBeInTheDocument();
  });
});
