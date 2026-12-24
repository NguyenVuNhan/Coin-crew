import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  CategoryView,
  InboxFlagView,
  InboxImportGroup,
  InboxItemView,
  InboxResponse,
  WalletDetailView,
} from '@cc/core';
import type { ImportDetailView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '@cc/web-shared/test/render';
import { InboxScreen } from '../InboxScreen';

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

const vcbWallet: WalletDetailView = {
  id: 'w-vcb',
  name: 'Thẻ VCB',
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

const tikopWallet: WalletDetailView = {
  ...vcbWallet,
  id: 'w-tikop',
  name: 'Tikop',
  isDefault: false,
  sortOrder: 1,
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

function makeSheetItem(
  id: string,
  opts: {
    importId?: string;
    dueOn?: string;
    merchant?: string;
    amount?: number;
    type?: 'expense' | 'income' | 'transfer' | 'buy' | 'sell';
    walletId?: string | null;
    toWalletId?: string | null;
    categoryId?: string | null;
    looksFine?: boolean;
    flags?: InboxFlagView[];
    tags?: string[];
  } = {},
): InboxItemView {
  const dueOn = opts.dueOn ?? '2026-11-19';
  const flags = opts.flags ?? [];
  const type = opts.type ?? 'expense';
  const looksFine = opts.looksFine ?? flags.length === 0;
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
        type,
        amount: opts.amount ?? 120_000,
        currency: 'VND',
        walletId: opts.walletId !== undefined ? opts.walletId : 'w-vcb',
        toWalletId: opts.toWalletId ?? null,
        categoryId:
          opts.categoryId !== undefined
            ? opts.categoryId
            : type === 'expense' || type === 'income'
              ? 'cat-food'
              : null,
        merchant: opts.merchant ?? `Merchant ${id}`,
        occurredAt: `${dueOn}T01:13:00.000Z`,
        note: null,
        tags: opts.tags ?? ['import', 'gemini'],
      },
      meta: {
        source: 'sheet',
        templateId: null,
        trusted: true,
        explicitFields: true,
        notPayment: false,
        accountLast4: null,
        balance: null,
        merchantKey: null,
        clue: null,
        needsAmount: false,
        importId: opts.importId ?? 'imp-1',
      },
      hasRaw: false,
      flags,
      looksFine,
    },
  };
}

function renderInboxVi(route = '/inbox') {
  const utils = renderAt(<InboxScreen />, { route, path: '/inbox' });
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

function stubPhoneMatchMedia() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

describe('InboxScreen — spreadsheet import integration', () => {
  it('shows import group header with fine/duplicate actions and confirms exactly the 48 fine ids of that import', async () => {
    const fineItems = Array.from({ length: 48 }, (_, i) =>
      makeSheetItem(`imp1-fine-${i + 1}`, { importId: 'imp-1', looksFine: true }),
    );
    const dupItems = Array.from({ length: 7 }, (_, i) =>
      makeSheetItem(`imp1-dup-${i + 1}`, {
        importId: 'imp-1',
        looksFine: false,
        flags: [{ kind: 'transaction', id: `tx-${i + 1}` }],
      }),
    );
    const unrelatedItem = makeSheetItem('other-fine', {
      importId: 'imp-other',
      looksFine: true,
    });

    const importGroup: InboxImportGroup = {
      id: 'imp-1',
      provider: 'gemini',
      firstDate: '2026-11-16',
      lastDate: '2026-11-29',
      waiting: 55,
      fineCount: 48,
      duplicateCount: 7,
      tags: ['import', 'gemini'],
    };

    const inbox: InboxResponse = {
      days: [
        {
          date: '2026-11-19',
          items: [...fineItems, ...dupItems, unrelatedItem],
          fineCount: 49,
        },
      ],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 10,
      imports: [importGroup],
    };

    const api = mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet, tikopWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/confirm-batch': (init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { ids: string[] };
        return Response.json({
          results: body.ids.map((id) => ({ id, ok: true })),
        });
      },
    });

    renderInboxVi();

    const header = await screen.findByTestId('inbox-import-header');
    const confirmBtn = within(header).getByTestId('inbox-import-confirm-fine');
    const skipBtn = within(header).getByTestId('inbox-import-skip-dupes');

    expect(confirmBtn).toHaveTextContent('Xác nhận 48 khoản ổn');
    expect(skipBtn).toHaveTextContent('Bỏ qua 7 khoản trùng');

    fireEvent.click(confirmBtn);

    await waitFor(() => {
      const batchCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/inbox/confirm-batch',
      );
      const sentIds = batchCalls.flatMap((c) => (c.body as { ids: string[] }).ids);
      expect(sentIds).toHaveLength(48);
      expect(sentIds).toEqual(fineItems.map((it) => it.id));
    });
  });

  it('dismisses duplicate items with reason duplicate when tapping skip duplicates', async () => {
    const dup1 = makeSheetItem('imp1-dup-1', {
      importId: 'imp-1',
      looksFine: false,
      flags: [{ kind: 'transaction', id: 'tx-1' }],
    });
    const dup2 = makeSheetItem('imp1-dup-2', {
      importId: 'imp-1',
      looksFine: false,
      flags: [{ kind: 'transaction', id: 'tx-2' }],
    });

    const importGroup: InboxImportGroup = {
      id: 'imp-1',
      provider: 'sheet',
      firstDate: '2026-11-16',
      lastDate: '2026-11-29',
      waiting: 2,
      fineCount: 0,
      duplicateCount: 2,
      tags: ['import'],
    };

    const inbox: InboxResponse = {
      days: [{ date: '2026-11-19', items: [dup1, dup2], fineCount: 0 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
      imports: [importGroup],
    };

    const api = mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/dismiss-batch': { dismissed: ['imp1-dup-1', 'imp1-dup-2'], failed: [] },
    });

    renderInboxVi();

    const skipBtn = await screen.findByTestId('inbox-import-skip-dupes');
    fireEvent.click(skipBtn);

    await waitFor(() => {
      const dismissCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path.includes('/dismiss'),
      );
      expect(dismissCalls).toHaveLength(1);
      expect(dismissCalls[0]?.path).toBe('/api/me/personal/inbox/dismiss-batch');
      expect(dismissCalls[0]?.body).toEqual({ ids: ['imp1-dup-1', 'imp1-dup-2'], reason: 'duplicate' });
    });
  });

  it('card mode with ?import= fetches filtered inbox and shows import header and items', async () => {
    stubPhoneMatchMedia();

    const item1 = makeSheetItem('imp1-1', {
      importId: 'imp-1',
      merchant: 'Phở Thìn',
      looksFine: true,
    });
    const item2 = makeSheetItem('imp1-2', {
      importId: 'imp-1',
      merchant: 'Highlands Coffee',
      looksFine: true,
    });

    const importGroup: InboxImportGroup = {
      id: 'imp-1',
      provider: 'gemini',
      firstDate: '2026-11-16',
      lastDate: '2026-11-29',
      waiting: 2,
      fineCount: 2,
      duplicateCount: 0,
      tags: ['import', 'gemini'],
    };

    const requestedUrls: string[] = [];
    mockApi({
      'GET /api/me/personal/inbox': (_init: RequestInit | undefined, url: string) => {
        requestedUrls.push(url);
        const payload: InboxResponse = {
          days: [{ date: '2026-11-19', items: [item1, item2], fineCount: 2 }],
          dismissed: [],
          notPayment: [],
          oldestWaitingDays: 0,
          imports: [importGroup],
        };
        return Response.json(payload);
      },
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderInboxVi('/inbox?import=imp-1');

    await screen.findByTestId('inbox-card-review');
    expect(requestedUrls.some((u) => u.includes('/api/me/personal/inbox?import=imp-1'))).toBe(
      true,
    );
    expect(screen.getByTestId('inbox-card-fine-banner')).toHaveTextContent(
      '2 khoản ổn · Xác nhận hết',
    );
    expect(screen.getByTestId('inbox-card-import-header')).toHaveTextContent('Gemini');
    expect(screen.getByTestId('inbox-card-import-header')).not.toHaveTextContent('1/2');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('1/2');
  });

  it('renders conflict flag with three choices and calls resolve with { same: true, replace: true, matchId }', async () => {
    const conflictItem = makeSheetItem('imp1-conflict', {
      importId: 'imp-1',
      type: 'transfer',
      amount: 2_000_000,
      walletId: 'w-vcb',
      toWalletId: 'w-tikop',
      merchant: 'Chuyển VCB → Tikop',
      looksFine: false,
      flags: [
        {
          kind: 'transaction',
          id: 'tx-old-1',
          conflict: true,
          summary: {
            amount: 2_000_000,
            currency: 'VND',
            title: 'Chi tiêu VCB',
            at: '2026-11-19T01:13:00.000Z',
            walletName: 'Thẻ VCB',
            groupName: null,
          },
        },
      ],
    });

    const inbox: InboxResponse = {
      days: [{ date: '2026-11-19', items: [conflictItem], fineCount: 0 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
      imports: [
        {
          id: 'imp-1',
          provider: 'gemini',
          firstDate: '2026-11-16',
          lastDate: '2026-11-29',
          waiting: 1,
          fineCount: 0,
          duplicateCount: 1,
          tags: ['import', 'gemini'],
        },
      ],
    };

    const api = mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet, tikopWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/imp1-conflict/resolve': { ok: true },
    });

    renderInboxVi();

    const flagBtn = await screen.findByTestId('inbox-flag-imp1-conflict');
    expect(flagBtn).toHaveTextContent('Khác loại · cần xem');
    fireEvent.click(flagBtn);

    const useSheetBtn = await screen.findByTestId('dup-use-sheet');
    const keepOldBtn = screen.getByTestId('dup-keep-old');
    const keepBothBtn = screen.getByTestId('dup-keep-both');

    expect(useSheetBtn).toHaveTextContent('Dùng bản trong sheet');
    expect(keepOldBtn).toHaveTextContent('Giữ bản cũ');
    expect(keepBothBtn).toHaveTextContent('Khác, giữ cả hai');

    fireEvent.click(useSheetBtn);

    await waitFor(() => {
      const resolveCalls = api.calls.filter(
        (c) =>
          c.method === 'POST' &&
          c.path === '/api/me/personal/inbox/imp1-conflict/resolve',
      );
      expect(resolveCalls).toHaveLength(1);
      expect(resolveCalls[0]?.body).toMatchObject({
        same: true,
        replace: true,
        matchId: 'tx-old-1',
      });
    });
  });

  it('opens undo sheet with preview counts and loops undo until done', async () => {
    const item = makeSheetItem('imp1-1', { importId: 'imp-1', looksFine: true });
    const importGroup: InboxImportGroup = {
      id: 'imp-1',
      provider: 'gemini',
      firstDate: '2026-11-16',
      lastDate: '2026-11-29',
      waiting: 6,
      fineCount: 6,
      duplicateCount: 0,
      tags: ['import', 'gemini'],
    };
    const detail: ImportDetailView = {
      id: 'imp-1',
      provider: 'gemini',
      firstDate: '2026-11-16',
      lastDate: '2026-11-29',
      rowCount: 66,
      sentCount: 66,
      unreadableCount: 0,
      status: 'done',
      createdAt: '2026-11-29T00:00:00.000Z',
      waiting: 6,
      confirmed: 60,
      undoPreview: {
        confirmed: 60,
        waiting: 6,
        replaced: 1,
        oversellWarnings: [],
      },
    };

    let undoStep = 0;
    const api = mockApi({
      'GET /api/me/personal/inbox': {
        days: [{ date: '2026-11-19', items: [item], fineCount: 1 }],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
        imports: [importGroup],
      } satisfies InboxResponse,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/imports/imp-1': detail,
      'POST /api/me/personal/imports/imp-1/undo': () => {
        undoStep += 1;
        return Response.json({
          done: undoStep >= 2,
          removed: undoStep === 1 ? 15 : 51,
          import: { ...detail, status: undoStep >= 2 ? 'undone' : 'undoing' },
        });
      },
    });

    renderInboxVi();

    const undoTrigger = await screen.findByTestId('inbox-import-undo');
    fireEvent.click(undoTrigger);

    const confirmBtn = await screen.findByTestId('undo-import-confirm');
    const sheetBody = screen.getByTestId('undo-import-sheet');

    expect(sheetBody.textContent).toMatch(/X[oó][aá] 60 giao dịch đã xác nhận/);
    expect(sheetBody).toHaveTextContent('6 khoản đang chờ');

    fireEvent.click(confirmBtn);

    await waitFor(() => {
      const undoCalls = api.calls.filter(
        (c) => c.method === 'POST' && c.path === '/api/me/personal/imports/imp-1/undo',
      );
      expect(undoCalls).toHaveLength(2);
    });
  });

  it('shows Gemini/Sheet source label and neutral transfer amount with swap icon in InboxRow', async () => {
    const transferItem = makeSheetItem('imp1-tx', {
      importId: 'imp-1',
      type: 'transfer',
      amount: 15_000_000,
      walletId: 'w-vcb',
      toWalletId: 'w-tikop',
      merchant: 'Chuyển VCB → Tikop',
      looksFine: true,
      tags: ['import', 'gemini'],
    });
    const plainSheetItem = makeSheetItem('imp2-exp', {
      importId: 'imp-2',
      type: 'expense',
      amount: 50_000,
      merchant: 'Cà phê',
      looksFine: true,
      tags: ['import'],
    });

    mockApi({
      'GET /api/me/personal/inbox': {
        days: [
          {
            date: '2026-11-19',
            items: [transferItem, plainSheetItem],
            fineCount: 2,
          },
        ],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
        imports: [],
      } satisfies InboxResponse,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet, tikopWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderInboxVi();

    const transferRow = await screen.findByTestId('inbox-row-imp1-tx');
    expect(transferRow).toHaveTextContent('Gemini');
    expect(transferRow).toHaveTextContent('15.000.000₫');
    expect(transferRow.textContent).not.toContain('−15.000.000₫');
    expect(transferRow.textContent).not.toContain('+15.000.000₫');

    const sheetRow = screen.getByTestId('inbox-row-imp2-exp');
    expect(sheetRow).toHaveTextContent('Sheet');
  });

  it('renders conflict card inline in phone card mode with all three choices and Later', async () => {
    stubPhoneMatchMedia();

    const conflictItem = makeSheetItem('imp1-card-conflict', {
      importId: 'imp-1',
      type: 'transfer',
      amount: 2_000_000,
      walletId: 'w-vcb',
      toWalletId: 'w-tikop',
      merchant: 'Chuyển VCB → Tikop',
      looksFine: false,
      flags: [
        {
          kind: 'transaction',
          id: 'tx-old-card',
          conflict: true,
          summary: {
            amount: 2_000_000,
            currency: 'VND',
            title: 'Chi tiêu VCB',
            at: '2026-11-19T01:13:00.000Z',
            walletName: 'Thẻ VCB',
            groupName: null,
          },
        },
      ],
    });

    const api = mockApi({
      'GET /api/me/personal/inbox': {
        days: [{ date: '2026-11-19', items: [conflictItem], fineCount: 0 }],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
        imports: [
          {
            id: 'imp-1',
            provider: 'gemini',
            firstDate: '2026-11-16',
            lastDate: '2026-11-29',
            waiting: 1,
            fineCount: 0,
            duplicateCount: 1,
            tags: ['import', 'gemini'],
          },
        ],
      } satisfies InboxResponse,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet, tikopWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/inbox/imp1-card-conflict/resolve': { ok: true },
    });

    renderInboxVi('/inbox?import=imp-1');

    const conflictCard = await screen.findByTestId('inbox-conflict-compare');
    expect(conflictCard).toHaveTextContent('Khác loại · cần xem');
    expect(screen.getByTestId('dup-use-sheet')).toBeInTheDocument();
    expect(screen.getByTestId('dup-keep-old')).toBeInTheDocument();
    expect(screen.getByTestId('dup-keep-both')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-card-later')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('dup-use-sheet'));

    await waitFor(() => {
      const resolveCalls = api.calls.filter(
        (c) =>
          c.method === 'POST' &&
          c.path === '/api/me/personal/inbox/imp1-card-conflict/resolve',
      );
      expect(resolveCalls).toHaveLength(1);
      expect(resolveCalls[0]?.body).toMatchObject({
        same: true,
        replace: true,
        matchId: 'tx-old-card',
      });
    });
  });

  it('counts waiting age from createdOn (not dueOn) for imported rows and applies content-visibility', async () => {
    const todayYmd = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const oldSheetItem: InboxItemView = {
      ...makeSheetItem('imp-old-tx', {
        importId: 'imp-1',
        type: 'expense',
        amount: 80_000,
        merchant: 'Cơm trưa cũ',
        looksFine: true,
        dueOn: '2026-01-10',
      }),
      createdOn: todayYmd,
      waitingDays: 0,
    };

    mockApi({
      'GET /api/me/personal/inbox': {
        days: [{ date: '2026-01-10', items: [oldSheetItem], fineCount: 1 }],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
        imports: [],
      } satisfies InboxResponse,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderInboxVi();

    const row = await screen.findByTestId('inbox-row-imp-old-tx');
    expect(screen.queryByTestId('inbox-row-age-imp-old-tx')).not.toBeInTheDocument();
    expect(row.querySelector('.bg-warning-soft')).toBeNull();
    expect(row.className).toContain('[content-visibility:auto]');
    expect(row.className).toContain('[contain-intrinsic-size:auto_72px]');
  });

  it('hides confirmed and balance lines in UndoImportSheet when confirmed is 0', async () => {
    const item = makeSheetItem('imp-zero-1', { importId: 'imp-zero', looksFine: true });
    const importGroup: InboxImportGroup = {
      id: 'imp-zero',
      provider: 'sheet',
      firstDate: '2026-11-16',
      lastDate: '2026-11-29',
      waiting: 4,
      fineCount: 4,
      duplicateCount: 0,
      tags: ['import'],
    };
    const detail: ImportDetailView = {
      id: 'imp-zero',
      provider: 'sheet',
      firstDate: '2026-11-16',
      lastDate: '2026-11-29',
      rowCount: 4,
      sentCount: 4,
      unreadableCount: 0,
      status: 'done',
      createdAt: '2026-11-29T00:00:00.000Z',
      waiting: 4,
      confirmed: 0,
      undoPreview: {
        confirmed: 0,
        waiting: 4,
        replaced: 0,
        oversellWarnings: [],
      },
    };

    mockApi({
      'GET /api/me/personal/inbox': {
        days: [{ date: '2026-11-19', items: [item], fineCount: 1 }],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
        imports: [importGroup],
      } satisfies InboxResponse,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'GET /api/me/personal/imports/imp-zero': detail,
    });

    renderInboxVi();

    fireEvent.click(await screen.findByTestId('inbox-import-undo'));
    const sheetBody = await screen.findByTestId('undo-import-sheet');

    await waitFor(() => {
      expect(sheetBody).toHaveTextContent('4 khoản đang chờ');
    });
    expect(sheetBody.textContent).not.toContain('giao dịch đã xác nhận');
    expect(sheetBody.textContent).not.toContain('Số dư các ví trở lại');
  });

  it('shows sheet wallet hint on card and calls assign endpoint when applying to other items', async () => {
    stubPhoneMatchMedia();

    const makeSheetWalletItem = (id: string): InboxItemView => {
      const base = makeSheetItem(id, {
        importId: 'imp-assign',
        walletId: null,
        looksFine: false,
      });
      return {
        ...base,
        capture: {
          ...base.capture!,
          meta: {
            ...base.capture!.meta,
            sheet: {
              wallet: 'VCB 1111',
              toWallet: null,
              category: null,
              asset: null,
            },
          },
        },
      };
    };

    const item1 = makeSheetWalletItem('imp-a-1');
    const item2 = makeSheetWalletItem('imp-a-2');
    const item3 = makeSheetWalletItem('imp-a-3');

    const api = mockApi({
      'GET /api/me/personal/inbox': {
        days: [{ date: '2026-11-19', items: [item1, item2, item3], fineCount: 0 }],
        dismissed: [],
        notPayment: [],
        oldestWaitingDays: 0,
        imports: [
          {
            id: 'imp-assign',
            provider: 'gemini',
            firstDate: '2026-11-16',
            lastDate: '2026-11-29',
            waiting: 3,
            fineCount: 0,
            duplicateCount: 0,
            tags: ['import', 'gemini'],
          },
        ],
      } satisfies InboxResponse,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet, tikopWallet] },
      'GET /api/me/personal/categories': { categories: [foodCategory], recentIds: [] },
      'GET /api/me/personal/assets': { assets: [] },
      'POST /api/me/personal/imports/imp-assign/assign': { updated: 2 },
    });

    renderInboxVi('/inbox?import=imp-assign');

    const sheetHint = await screen.findByTestId('inbox-sheet-wallet-hint');
    expect(sheetHint).toHaveTextContent('Trong bảng tính: VCB 1111');

    // Open wallet picker sheet and pick Thẻ VCB
    fireEvent.click(screen.getByTestId('inbox-panel-wallet-chip'));
    const walletOption = await screen.findByRole('button', { name: /Thẻ VCB/i });
    fireEvent.click(walletOption);

    const assignPrompt = await screen.findByTestId('inbox-assign-prompt');
    expect(assignPrompt).toHaveTextContent('Dùng Thẻ VCB cho 2 khoản “VCB 1111” khác?');

    fireEvent.click(screen.getByTestId('inbox-assign-apply'));

    await waitFor(() => {
      const assignCalls = api.calls.filter(
        (c) =>
          c.method === 'POST' &&
          c.path === '/api/me/personal/imports/imp-assign/assign',
      );
      expect(assignCalls).toHaveLength(1);
      expect(assignCalls[0]?.body).toEqual({
        kind: 'wallet',
        nameKey: 'VCB 1111',
        targetId: 'w-vcb',
      });
    });
  });
});
