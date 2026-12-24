import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  CategoryView,
  DupCandidate,
  InboxItemView,
  InboxResponse,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { InboxScreen } from '../../../screens/InboxScreen';
import { InboxRow } from '../InboxRow';
import { canQuickConfirm } from '../quickConfirm';

vi.mock('@cc/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/core')>();
  return {
    ...actual,
    vnDate: () => '2026-11-29',
  };
});

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const vndWallet: WalletDetailView = {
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

const usdWallet: WalletDetailView = {
  ...vndWallet,
  id: 'w-usd',
  name: 'USD Card',
  currency: 'USD',
  isDefault: false,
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

function makeWalletsMap(...wallets: WalletDetailView[]): Map<string, WalletDetailView> {
  return new Map(wallets.map((w) => [w.id, w]));
}

function makeCaptureItem(
  id: string,
  opts: {
    amount?: number | null;
    currency?: string | null;
    walletId?: string | null;
    categoryId?: string | null;
    merchant?: string;
    flags?: { kind: DupCandidate['kind']; id: string }[];
    notPayment?: boolean;
    looksFine?: boolean;
  } = {},
): InboxItemView {
  const amount = opts.amount === undefined ? 85_000 : opts.amount;
  const currency = opts.currency === undefined ? 'VND' : opts.currency;
  const walletId = opts.walletId === undefined ? 'w-vcb' : opts.walletId;
  const categoryId = opts.categoryId === undefined ? 'cat-food' : opts.categoryId;
  const flags = opts.flags ?? [];
  const notPayment = opts.notPayment ?? false;
  const looksFine = opts.looksFine ?? false;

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
        amount,
        currency,
        walletId,
        categoryId,
        merchant: opts.merchant ?? `Merchant ${id}`,
        occurredAt: '2026-11-29T12:00:00.000Z',
        note: null,
        tags: [],
      },
      meta: {
        source: 'VCB',
        templateId: 'tpl-1',
        trusted: true,
        explicitFields: false,
        notPayment,
        accountLast4: '1234',
        balance: null,
        merchantKey: 'MERCHANT',
        clue: null,
        needsAmount: amount === null,
      },
      hasRaw: true,
      flags,
      looksFine,
    },
  };
}

function makeRecurringItem(id: string, amount: number | null): InboxItemView {
  return {
    id,
    kind: 'recurring_occurrence',
    ruleId: 'rule-1',
    dueOn: '2026-11-29',
    draft:
      amount !== null
        ? {
            type: 'expense',
            walletId: 'w-vcb',
            categoryId: 'cat-food',
            amount,
            tags: [],
            note: 'Tiền mạng',
          }
        : null,
    status: 'waiting',
    meta: null,
    createdOn: '2026-11-29',
    waitingDays: 0,
    capture: null,
  };
}

function stubWideViewport() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(min-width: 1024px)',
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

describe('canQuickConfirm', () => {
  const wallets = makeWalletsMap(vndWallet, usdWallet);

  it('returns true for a complete capture item matching its wallet currency', () => {
    expect(canQuickConfirm(makeCaptureItem('c-ok'), wallets)).toBe(true);
  });

  it('returns true when draft.currency is null (falls back to wallet currency)', () => {
    expect(canQuickConfirm(makeCaptureItem('c-null-cur', { currency: null }), wallets)).toBe(true);
  });

  it('returns false when draft.amount is null, zero, or negative', () => {
    expect(canQuickConfirm(makeCaptureItem('c-null', { amount: null }), wallets)).toBe(false);
    expect(canQuickConfirm(makeCaptureItem('c-zero', { amount: 0 }), wallets)).toBe(false);
    expect(canQuickConfirm(makeCaptureItem('c-neg', { amount: -100 }), wallets)).toBe(false);
  });

  it('returns false when walletId or categoryId is missing', () => {
    expect(canQuickConfirm(makeCaptureItem('c-no-w', { walletId: null }), wallets)).toBe(false);
    expect(canQuickConfirm(makeCaptureItem('c-no-c', { categoryId: null }), wallets)).toBe(false);
  });

  it('returns false when the wallet does not exist in walletsById', () => {
    expect(canQuickConfirm(makeCaptureItem('c-ghost-w', { walletId: 'w-missing' }), wallets)).toBe(
      false,
    );
  });

  it('returns false when draft.currency differs from the wallet currency', () => {
    expect(
      canQuickConfirm(makeCaptureItem('c-usd-on-vnd', { currency: 'USD', walletId: 'w-vcb' }), wallets),
    ).toBe(false);
    expect(
      canQuickConfirm(makeCaptureItem('c-usd-on-usd', { currency: 'USD', walletId: 'w-usd' }), wallets),
    ).toBe(true);
  });

  it('returns false when capture.flags is non-empty', () => {
    expect(
      canQuickConfirm(
        makeCaptureItem('c-flagged', { flags: [{ kind: 'transaction', id: 'tx-1' }] }),
        wallets,
      ),
    ).toBe(false);
  });

  it('returns false when meta.notPayment is true', () => {
    expect(canQuickConfirm(makeCaptureItem('c-not-pay', { notPayment: true }), wallets)).toBe(
      false,
    );
  });

  it('uses amount > 0 for non-capture planned items', () => {
    expect(canQuickConfirm(makeRecurringItem('r-ok', 200_000), wallets)).toBe(true);
    expect(canQuickConfirm(makeRecurringItem('r-zero', 0), wallets)).toBe(false);
    expect(canQuickConfirm(makeRecurringItem('r-null', null), wallets)).toBe(false);
  });
});

describe('InboxRow quick-confirm action visibility', () => {
  const wallets = makeWalletsMap(vndWallet);
  const categories = new Map([[foodCategory.id, foodCategory]]);
  const assets = new Map();

  function renderRow(item: InboxItemView) {
    const utils = renderAt(
      <InboxRow
        item={item}
        walletsById={wallets}
        categoriesById={categories}
        assetsById={assets}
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
    return utils;
  }

  it('shows row confirm button for a valid VND capture item', () => {
    renderRow(makeCaptureItem('c-ok'));
    expect(screen.getByTestId('inbox-row-confirm-c-ok')).toBeInTheDocument();
  });

  it('hides row confirm button for a USD item on a VND wallet', () => {
    renderRow(makeCaptureItem('c-usd', { amount: 1250, currency: 'USD', walletId: 'w-vcb' }));
    expect(screen.queryByTestId('inbox-row-confirm-c-usd')).not.toBeInTheDocument();
  });

  it('hides row confirm button for a flagged item', () => {
    renderRow(
      makeCaptureItem('c-dup', { flags: [{ kind: 'transaction', id: 'tx-1' }] }),
    );
    expect(screen.queryByTestId('inbox-row-confirm-c-dup')).not.toBeInTheDocument();
  });

  it('hides row confirm button for an item with a missing category', () => {
    renderRow(makeCaptureItem('c-nocat', { categoryId: null }));
    expect(screen.queryByTestId('inbox-row-confirm-c-nocat')).not.toBeInTheDocument();
  });
});

describe('InboxScreen keyboard and focus safety (>=1024px)', () => {
  it('does not confirm when pressing Enter on a focused "Bỏ qua" button', async () => {
    stubWideViewport();
    const item = makeCaptureItem('c-1', { merchant: 'Highlands Coffee', looksFine: true });
    const inbox: InboxResponse = {
      days: [{ date: '2026-11-29', items: [item], fineCount: 1 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };

    const api = mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vndWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/planned/c-1/confirm': { ok: true, transactionId: 'tx-1' },
    });

    renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
    act(() => {
      setLang('vi', false);
    });

    const dismissBtn = await screen.findByTestId('inbox-row-dismiss-c-1');
    expect(dismissBtn).toHaveAccessibleName('Bỏ qua');
    dismissBtn.focus();
    fireEvent.keyDown(dismissBtn, { key: 'Enter' });

    await waitFor(() => {
      const confirmCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path.endsWith('/confirm'),
      );
      expect(confirmCalls).toHaveLength(0);
    });
  });

  it('selects a row when it receives focus so focus and the side panel stay in sync', async () => {
    stubWideViewport();
    const first = makeCaptureItem('c-1', { merchant: 'Highlands Coffee', looksFine: true });
    const second = makeCaptureItem('c-2', { merchant: 'Phúc Long', looksFine: true });
    const inbox: InboxResponse = {
      days: [{ date: '2026-11-29', items: [first, second], fineCount: 2 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };

    mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vndWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
    act(() => {
      setLang('vi', false);
    });

    const row1 = await screen.findByTestId('inbox-row-c-1');
    const row2 = await screen.findByTestId('inbox-row-c-2');
    expect(row1.className).toContain('fsl-inbox-row--selected');
    expect(row2.className).not.toContain('fsl-inbox-row--selected');

    const row2OpenBtn = within(row2).getByTestId('inbox-row-open-c-2');
    fireEvent.focus(row2OpenBtn);

    await waitFor(() => {
      expect(row2.className).toContain('fsl-inbox-row--selected');
      expect(row1.className).not.toContain('fsl-inbox-row--selected');
    });
  });

  it('skips unconfirmable items in select-mode batch confirm and shows the skipped snackbar', async () => {
    const okItem = makeCaptureItem('c-ok', { merchant: 'Highlands Coffee', looksFine: true });
    const usdItem = makeCaptureItem('c-usd', {
      merchant: 'Netflix',
      amount: 1250,
      currency: 'USD',
      walletId: 'w-vcb',
    });
    const inbox: InboxResponse = {
      days: [{ date: '2026-11-29', items: [okItem, usdItem], fineCount: 1 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };

    const api = mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vndWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/confirm-batch': {
        results: [{ id: 'c-ok', ok: true }],
      },
    });

    renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
    act(() => {
      setLang('vi', false);
    });

    fireEvent.click(await screen.findByTestId('inbox-select-toggle'));
    fireEvent.click(await screen.findByTestId('inbox-select-all'));
    fireEvent.click(screen.getByTestId('inbox-select-confirm'));

    await waitFor(() => {
      const batchCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/inbox/confirm-batch',
      );
      expect(batchCalls).toHaveLength(1);
      expect(batchCalls[0]?.body).toEqual({ ids: ['c-ok'] });
    });

    expect(
      await screen.findByText('Đã xác nhận 1 khoản · 1 khoản cần xem riêng'),
    ).toBeInTheDocument();
  });
});
