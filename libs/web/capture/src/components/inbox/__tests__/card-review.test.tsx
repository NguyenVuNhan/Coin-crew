import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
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

vi.mock('@cc/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/core')>();
  return {
    ...actual,
    vnDate: () => '2026-11-29',
  };
});

function stubPhoneViewport() {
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
}

beforeEach(() => {
  localStorage.clear();
  stubPhoneViewport();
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

function makeItem(
  id: string,
  opts: {
    dueOn?: string;
    merchant?: string;
    amount?: number | null;
    categoryId?: string | null;
    looksFine?: boolean;
    trusted?: boolean;
    flags?: { kind: DupCandidate['kind']; id: string }[];
  } = {},
): InboxItemView {
  const dueOn = opts.dueOn ?? '2026-11-29';
  const amount = opts.amount === undefined ? 85_000 : opts.amount;
  const categoryId = opts.categoryId === undefined ? 'cat-food' : opts.categoryId;
  const flags = opts.flags ?? [];
  const looksFine = opts.looksFine ?? (flags.length === 0 && amount !== null && categoryId !== null);
  const trusted = opts.trusted ?? looksFine;

  return {
    id,
    kind: 'capture',
    ruleId: null,
    dueOn,
    draft: null,
    status: 'waiting',
    meta: null,
    createdOn: dueOn,
    waitingDays: 0,
    capture: {
      draft: {
        type: 'expense',
        amount,
        currency: 'VND',
        walletId: 'w-vcb',
        categoryId,
        merchant: opts.merchant ?? `Merchant ${id}`,
        occurredAt: `${dueOn}T12:40:00.000Z`,
        note: null,
        tags: [],
      },
      meta: {
        source: 'VCB',
        templateId: trusted ? 'tpl-1' : null,
        trusted,
        explicitFields: false,
        notPayment: false,
        accountLast4: '1234',
        balance: 9_915_000,
        merchantKey: 'GRAB FOOD',
        clue: null,
        needsAmount: amount === null,
      },
      hasRaw: true,
      flags,
      looksFine,
    },
  };
}

function renderInboxVi() {
  const utils = renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('InboxCardReview (phone <1024px)', () => {
  it('opens in card mode by default at 375px and shows items oldest first', async () => {
    const newest = makeItem('c-new', { dueOn: '2026-11-29', merchant: 'Highlands Mới' });
    const oldest = makeItem('c-old', { dueOn: '2026-11-28', merchant: 'Phở Cũ' });

    const inbox: InboxResponse = {
      days: [
        { date: '2026-11-29', items: [newest], fineCount: 1 },
        { date: '2026-11-28', items: [oldest], fineCount: 1 },
      ],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 1,
    };

    mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: ['cat-food'] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderInboxVi();

    expect(await screen.findByTestId('inbox-card-review')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-card-c-old')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-card-title')).toHaveTextContent('Phở Cũ');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Chờ xác nhận · 1/2');
  });

  it('"Để sau" advances to the next item without making an API request, and Xác nhận posts confirm and advances', async () => {
    const item1 = makeItem('c-1', { dueOn: '2026-11-28', merchant: 'Cũ nhất' });
    const item2 = makeItem('c-2', { dueOn: '2026-11-29', merchant: 'Mới hơn' });

    let remaining = [item2, item1];

    const api = mockApi({
      'GET /api/me/personal/inbox': () =>
        Response.json({
          days: remaining.length > 0 ? [{ date: '2026-11-29', items: remaining, fineCount: remaining.length }] : [],
          dismissed: [],
          notPayment: [],
          oldestWaitingDays: 1,
        } satisfies InboxResponse),
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: ['cat-food'] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/planned/c-2/confirm': () => {
        remaining = remaining.filter((it) => it.id !== 'c-2');
        return Response.json({ ok: true, transactionId: 'tx-2' });
      },
    });

    renderInboxVi();

    // Starts on oldest (c-1)
    expect(await screen.findByTestId('inbox-card-c-1')).toBeInTheDocument();
    const callsBeforeLater = api.calls.length;

    // Tap "Để sau" -> advances to c-2 without any POST
    fireEvent.click(screen.getByTestId('inbox-card-later'));
    expect(await screen.findByTestId('inbox-card-c-2')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Chờ xác nhận · 2/2');
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(api.calls.length).toBe(callsBeforeLater);

    // Tap "Xác nhận" -> posts confirm for c-2 and reaches end screen
    await waitFor(() => {
      expect(screen.getByTestId('inbox-panel-confirm')).not.toBeDisabled();
    });
    fireEvent.click(screen.getByTestId('inbox-panel-confirm'));

    await waitFor(() => {
      expect(
        api.calls.some(
          (c) => c.method === 'POST' && c.path === '/api/me/personal/planned/c-2/confirm',
        ),
      ).toBe(true);
    });

    // End screen shows confirmed count and skipped count with review button
    expect(await screen.findByTestId('inbox-card-done')).toBeInTheDocument();
    expect(screen.getByText('Xong hết!')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-card-done-summary')).toHaveTextContent('Đã xác nhận 1 khoản');
    const reviewSkippedBtn = screen.getByTestId('inbox-card-review-skipped');
    expect(reviewSkippedBtn).toHaveTextContent('1 khoản để sau · Xem lại');
    expect(screen.getByTestId('inbox-done-home')).toHaveAttribute('href', '/');

    // Tapping "1 khoản để sau · Xem lại" restarts on c-1
    fireEvent.click(reviewSkippedBtn);
    expect(await screen.findByTestId('inbox-card-c-1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Chờ xác nhận · 1/1');
  });

  it('shows the reason line when no category is set', async () => {
    const noCat = makeItem('c-nocat', { categoryId: null, looksFine: false });

    mockApi({
      'GET /api/me/personal/inbox': {
        days: [{ date: '2026-11-29', items: [noCat], fineCount: 0 }],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
      } satisfies InboxResponse,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: ['cat-food'] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderInboxVi();

    expect(await screen.findByTestId('inbox-card-c-nocat')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-panel-confirm')).toBeDisabled();
    expect(screen.getByTestId('inbox-panel-confirm-reason')).toHaveTextContent(
      'Chọn danh mục để xác nhận',
    );
  });

  it('banner confirms only fine items via confirm-batch', async () => {
    const fine1 = makeItem('c-fine-1', { looksFine: true, merchant: 'Fine 1' });
    const fine2 = makeItem('c-fine-2', { looksFine: true, merchant: 'Fine 2' });
    const needsCat = makeItem('c-nocat', { categoryId: null, looksFine: false, merchant: 'No Cat' });
    const untrusted = makeItem('c-untrusted', { looksFine: false, trusted: false, merchant: 'Untrusted' });

    const api = mockApi({
      'GET /api/me/personal/inbox': {
        days: [{ date: '2026-11-29', items: [untrusted, needsCat, fine2, fine1], fineCount: 2 }],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
      } satisfies InboxResponse,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: ['cat-food'] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/confirm-batch': {
        results: [
          { id: 'c-fine-1', ok: true },
          { id: 'c-fine-2', ok: true },
        ],
      },
    });

    renderInboxVi();

    const banner = await screen.findByTestId('inbox-card-fine-banner');
    expect(banner).toHaveTextContent('2 khoản ổn · Xác nhận hết');
    fireEvent.click(banner);

    await waitFor(() => {
      const batchCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/inbox/confirm-batch',
      );
      expect(batchCalls).toHaveLength(1);
      expect(batchCalls[0]?.body).toEqual({ ids: ['c-fine-1', 'c-fine-2'] });
    });
  });

  it('"Xem danh sách" toggles to list mode, remembers the choice in localStorage, and switches back with "Xem từng khoản"', async () => {
    const untrusted = makeItem('c-1', { looksFine: false, trusted: false, merchant: 'Grab' });

    const inbox: InboxResponse = {
      days: [{ date: '2026-11-29', items: [untrusted], fineCount: 0 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };

    mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: ['cat-food'] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    const first = renderInboxVi();

    const toListBtn = await screen.findByTestId('inbox-view-toggle');
    expect(toListBtn).toHaveAccessibleName('Xem danh sách');
    fireEvent.click(toListBtn);

    expect(await screen.findByTestId('inbox-day-2026-11-29')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-day-trust-hint-2026-11-29')).toHaveTextContent(
      'Xác nhận 3 lần để CoinCrew nhớ mẫu này',
    );
    expect(localStorage.getItem('cc.inbox.view')).toBe('list');

    // Re-mounting respects stored 'list' preference
    first.unmount();
    renderInboxVi();
    expect(await screen.findByTestId('inbox-day-2026-11-29')).toBeInTheDocument();
    expect(screen.queryByTestId('inbox-card-review')).not.toBeInTheDocument();

    // Toggle back to card mode
    const toCardBtn = screen.getByTestId('inbox-view-toggle');
    expect(toCardBtn).toHaveAccessibleName('Xem từng khoản');
    fireEvent.click(toCardBtn);
    expect(await screen.findByTestId('inbox-card-review')).toBeInTheDocument();
    expect(localStorage.getItem('cc.inbox.view')).toBe('card');
  });

  it('in phone list mode, InboxItemSheet advances to the next waiting item after confirm with "2/2" in the title', async () => {
    localStorage.setItem('cc.inbox.view', 'list');

    const item1 = makeItem('c-1', { merchant: 'First Item' });
    const item2 = makeItem('c-2', { merchant: 'Second Item' });
    let items = [item1, item2];

    mockApi({
      'GET /api/me/personal/inbox': () =>
        Response.json({
          days: items.length > 0 ? [{ date: '2026-11-29', items, fineCount: items.length }] : [],
          dismissed: [],
          notPayment: [],
          oldestWaitingDays: 0,
        } satisfies InboxResponse),
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: ['cat-food'] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/planned/c-1/confirm': () => {
        items = items.filter((it) => it.id !== 'c-1');
        return Response.json({ ok: true, transactionId: 'tx-1' });
      },
    });

    renderInboxVi();

    fireEvent.click(await screen.findByTestId('inbox-row-open-c-1'));
    expect(await screen.findByTestId('inbox-panel-c-1')).toBeInTheDocument();
    expect(screen.getByText('First Item · 1/2')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('inbox-panel-confirm')).not.toBeDisabled();
    });
    fireEvent.click(screen.getByTestId('inbox-panel-confirm'));

    expect(await screen.findByTestId('inbox-panel-c-2')).toBeInTheDocument();
    expect(screen.getByText('Second Item · 2/2')).toBeInTheDocument();
  });
});
