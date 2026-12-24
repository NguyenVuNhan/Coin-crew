import type { ReactElement } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CategoriesResponse, CategoryView, InboxItemView, InboxResponse, WalletDetailView } from '@cc/core';
import type { CreditCheckView } from '@cc/core-capture';
import { setLang } from '@cc/web-i18n';
import { mockApi, renderAt } from '../../../test/render';
import { InboxScreen } from '@cc/web-capture/screens/InboxScreen';
import { WalletForm } from '../../WalletForm';
import { CreditCheckPrompt } from '@cc/web-capture/components/inbox/CreditCheckPrompt';
import { InboxItemPanel } from '@cc/web-capture/components/inbox/InboxItemPanel';
import { InboxItemSheet } from '@cc/web-capture/components/inbox/InboxItemSheet';

vi.mock('@cc/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/core')>();
  return {
    ...actual,
    vnDate: () => '2026-11-29',
  };
});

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
  icon: 'bank:vcb',
  sortOrder: 0,
  archived: false,
  entryCount: 5,
  linkedBankCode: 'VCB',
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
    dueOn?: string;
    createdOn?: string;
    waitingDays?: number;
    draft?: Partial<NonNullable<InboxItemView['capture']>['draft']>;
    looksFine?: boolean;
  } = {},
): InboxItemView {
  const dueOn = overrides.dueOn ?? '2026-11-29';
  return {
    id: overrides.id ?? 'cap-1',
    kind: 'capture',
    ruleId: null,
    dueOn,
    draft: null,
    status: 'waiting',
    meta: null,
    createdOn: overrides.createdOn ?? dueOn,
    waitingDays: overrides.waitingDays ?? 0,
    capture: {
      draft: {
        type: 'expense',
        amount: 55_000,
        currency: 'VND',
        walletId: 'w-vcb',
        categoryId: 'cat-food',
        merchant: 'Highlands Coffee',
        occurredAt: `${dueOn}T08:30:00.000Z`,
        note: null,
        tags: [],
        ...overrides.draft,
      },
      meta: {
        source: 'VCB',
        templateId: 'tpl-1',
        trusted: true,
        explicitFields: false,
        notPayment: false,
        accountLast4: '1234',
        balance: 9_945_000,
        merchantKey: 'HIGHLANDS',
        clue: null,
        needsAmount: false,
      },
      hasRaw: false,
      flags: [],
      looksFine: overrides.looksFine ?? true,
    },
  };
}

function renderVi(ui: ReactElement) {
  const utils = renderAt(ui);
  act(() => {
    setLang('vi', false);
  });
  return utils;
}

describe('Inbox polish pass (#118)', () => {
  it('1. does not silently pick default wallet when capture draft has no walletId, shows warning chip and confirm blocker', async () => {
    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': categoriesResp,
    });

    const item = makeCaptureItem({
      draft: { walletId: null },
      looksFine: false,
    });

    renderVi(<InboxItemPanel item={item} />);

    const walletChip = await screen.findByTestId('inbox-panel-wallet-chip');
    expect(walletChip).toHaveTextContent('Chọn ví');
    expect(walletChip.className).toContain('bg-warning-soft');
    expect(walletChip.className).toContain('text-warning-foreground');

    expect(screen.getByTestId('inbox-panel-confirm-reason')).toHaveTextContent(
      'Chọn ví để xác nhận',
    );
    expect(screen.getByTestId('inbox-panel-confirm')).toBeDisabled();
  });

  it('2. formats VND amount with thousands grouping in tabular-nums, and shows "Nhập số VND" placeholder for empty foreign item', async () => {
    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/transactions': { rows: [], totals: [] },
    });

    const vndItem = makeCaptureItem({ draft: { amount: 55_000 } });
    const { unmount } = renderVi(<InboxItemPanel item={vndItem} />);

    const display = await screen.findByTestId('inbox-panel-amount-display');
    expect(display).toHaveTextContent('55.000₫');
    expect(display.className).toContain('tabular-nums');

    unmount();

    const usdItem = makeCaptureItem({
      id: 'cap-fx',
      draft: { amount: 1250, currency: 'USD', walletId: 'w-vcb' },
      looksFine: false,
    });
    renderVi(<InboxItemPanel item={usdItem} />);

    const input = await screen.findByTestId('inbox-panel-amount-input');
    await waitFor(() => {
      expect(input).toHaveValue('');
      expect(input).toHaveAttribute('placeholder', 'Nhập số VND');
    });
    expect(screen.getByTestId('inbox-panel-amount')).not.toHaveTextContent('0 ₫');
  });

  it('3. CreditCheckPrompt displays bank shortName from BANKS instead of raw linkedBankCode', async () => {
    const check: CreditCheckView = {
      show: true,
      reported: 18_500_000,
      computed: 18_000_000,
      reportedAt: '2026-11-29T10:00:00.000Z',
    };

    mockApi({
      'GET /api/me/personal/wallets/w-vcb/credit-check': () => Response.json(check),
    });

    renderAt(<CreditCheckPrompt wallet={vcbWallet} />);

    const prompt = await screen.findByTestId('credit-check-prompt');
    expect(prompt).toHaveTextContent('Vietcombank');
    expect(prompt).not.toHaveTextContent(/\bVCB\b/);
  });

  it('4. dismiss menu plain "Bỏ qua" is not styled destructive', async () => {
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

    const item = makeCaptureItem();
    const inbox: InboxResponse = {
      days: [{ date: '2026-11-29', items: [item], fineCount: 1 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };

    mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
    act(() => {
      setLang('vi', false);
    });

    fireEvent.click(await screen.findByTestId('inbox-panel-dismiss'));

    const plainBtn = await screen.findByTestId('inbox-dismiss-plain');
    expect(plainBtn).toHaveTextContent('Bỏ qua');
    expect(plainBtn.className).not.toContain('text-danger');
    expect(plainBtn.className).not.toContain('fsl-action-sheet__row--danger');
  });

  it('7. WalletForm hides credit-limit field for cash wallets and shows it for bank/card icons', async () => {
    const user = userEvent.setup();
    const cashWallet: WalletDetailView = {
      ...vcbWallet,
      id: 'w-cash',
      name: 'Tiền mặt',
      icon: 'basic:cash:4',
      linkedBankCode: null,
    };

    const cashView = renderVi(
      <WalletForm open onClose={() => {}} wallet={cashWallet} />,
    );
    expect(screen.queryByTestId('wallet-form-credit-limit')).not.toBeInTheDocument();
    cashView.unmount();

    const vcbView = renderVi(
      <WalletForm open onClose={() => {}} wallet={vcbWallet} />,
    );
    expect(screen.getByTestId('wallet-form-credit-limit')).toBeInTheDocument();
    vcbView.unmount();

    // Switching icon to cash on a new wallet hides credit-limit
    renderVi(<WalletForm open onClose={() => {}} />);
    await user.click(screen.getByTestId('wallet-form-credit-limit-add'));
    expect(screen.getByTestId('wallet-form-credit-limit')).toBeInTheDocument();
    await user.click(screen.getByTestId('wallet-form-icon-trigger'));
    await user.click(await screen.findByTestId(/^wallet-icon-option-basic:cash/));
    expect(screen.queryByTestId('wallet-form-credit-limit')).not.toBeInTheDocument();
  });

  it('8. InboxItemSheet uses merchant title instead of "Xem nhanh khoản chờ" and keeps "2/20" progress', async () => {
    mockApi({
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [] },
    });

    const item = makeCaptureItem({ draft: { merchant: 'Phở Thìn' } });
    renderAt(
      <InboxItemSheet
        item={item}
        progress={{ current: 2, total: 20 }}
        onClose={() => {}}
      />,
    );

    expect(await screen.findByText('Phở Thìn · 2/20')).toBeInTheDocument();
    expect(screen.queryByText(/Xem nhanh/)).not.toBeInTheDocument();
  });

  it('9. waiting age pill and header oldest count from transaction date (occurredAt / dueOn), not arrival', async () => {
    localStorage.setItem('cc.inbox.view', 'list');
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

    // Arrived today (waitingDays: 0, createdOn: 2026-11-29), but occurred 5 days ago (2026-11-24).
    const oldTxItem = makeCaptureItem({
      id: 'cap-old-tx',
      dueOn: '2026-11-24',
      createdOn: '2026-11-29',
      waitingDays: 0,
      draft: { occurredAt: '2026-11-24T10:00:00.000Z' },
    });

    const inbox: InboxResponse = {
      days: [{ date: '2026-11-24', items: [oldTxItem], fineCount: 1 }],
      dismissed: [],
      notPayment: [],
      oldestWaitingDays: 0,
    };

    mockApi({
      'GET /api/me/personal/inbox': inbox,
      'GET /api/me/personal/wallets': { wallets: [vcbWallet] },
      'GET /api/me/personal/categories': categoriesResp,
      'GET /api/me/personal/assets': { assets: [] },
    });

    renderAt(<InboxScreen />, { route: '/inbox', path: '/inbox' });
    act(() => {
      setLang('vi', false);
    });

    expect(await screen.findByTestId('inbox-row-age-cap-old-tx')).toHaveTextContent(
      'chờ 5 ngày',
    );
    expect(screen.getByTestId('inbox-summary')).toHaveTextContent(
      '1 khoản · cũ nhất 5 ngày',
    );
  });
});
