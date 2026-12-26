import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  TERM_DEPOSIT_CATEGORY_KEY,
  type AssetView,
  type CategoryView,
  type EntryView,
  type TermDepositView,
  type WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';
import { TransactionDetailContent } from '../TransactionDetail';
import { UndoSnackbarHost } from '@cc/web-shared/components/UndoSnackbarHost';

beforeEach(() => {
  localStorage.clear();
  act(() => setLang('vi'));
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const meOn = {
  user: { id: 'u-me', email: 'me@example.com', name: 'Me', consentAt: '2026-10-12T00:00:00.000Z' },
  signIn: { zalo: true },
  mergeRequests: { incoming: [], outgoing: [] },
  personalArea: true,
};

const wallets: WalletDetailView[] = [
  {
    id: 'w-tcb',
    name: 'Techcombank',
    currency: 'VND',
    balance: 27_500_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 42_500_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 27_500_000,
    icon: 'bank',
    sortOrder: 0,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
  {
    id: 'w-gold',
    name: 'Vàng',
    currency: 'VND',
    balance: 0,
    isDefault: false,
    kind: 'investment',
    startAmount: 0,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 0,
    icon: 'gem',
    sortOrder: 1,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
  {
    id: 'w-sav',
    name: 'Tiết kiệm',
    currency: 'VND',
    balance: 0,
    isDefault: false,
    kind: 'saving',
    startAmount: 0,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 0,
    icon: 'piggy-bank',
    sortOrder: 2,
    archived: false,
    entryCount: 1,
    excludeFromReports: false,
  },
];

const assets: AssetView[] = [
  {
    id: 'a-gold',
    name: 'Vàng nhẫn',
    unit: 'chỉ',
    groupName: 'Vàng',
    decimals: 0,
    icon: null,
    hidden: false,
    sortOrder: 0,
    entryCount: 1,
  },
];

const categories: CategoryView[] = [
  {
    id: 'cat-dep',
    parentId: null,
    type: 'expense',
    name: 'Gửi tiết kiệm',
    icon: 'piggy-bank',
    hidden: true,
    sortOrder: 99,
    systemKey: TERM_DEPOSIT_CATEGORY_KEY,
  },
];

const parentBuy: EntryView = {
  id: 'buy-1',
  walletId: 'w-gold',
  cashWalletId: 'w-tcb',
  type: 'buy',
  amount: 15_000_000,
  currency: 'VND',
  categoryId: null,
  assetId: 'a-gold',
  quantity: 1,
  transferId: null,
  counterpartWalletId: null,
  date: '2026-12-20',
  time: '09:00',
  note: null,
  tags: [],
  excludeFromReports: false,
  source: 'manual',
  ruleId: null,
  beforeStart: false,
  createdAt: '2026-12-20T09:00:00.000Z',
};

const parentSell: EntryView = {
  ...parentBuy,
  id: 'sell-1',
  type: 'sell',
};

const legOutBuy: EntryView = {
  id: 'leg-out-1',
  walletId: 'w-tcb',
  type: 'transfer_out',
  amount: 15_000_000,
  currency: 'VND',
  categoryId: null,
  assetId: null,
  quantity: null,
  transferId: 'tr-1',
  counterpartWalletId: 'w-gold',
  date: '2026-12-20',
  time: '09:00',
  note: null,
  tags: [],
  excludeFromReports: true,
  source: 'manual',
  ruleId: null,
  beforeStart: false,
  createdAt: '2026-12-20T09:00:00.000Z',
  linkedEntry: { id: 'buy-1', walletId: 'w-gold', type: 'buy', assetId: 'a-gold' },
};

const legInBuy: EntryView = {
  ...legOutBuy,
  id: 'leg-in-1',
  walletId: 'w-gold',
  type: 'transfer_in',
  counterpartWalletId: 'w-tcb',
};

const parentDeposit: EntryView = {
  id: 'dep-tx-1',
  walletId: 'w-sav',
  cashWalletId: 'w-tcb',
  type: 'expense',
  amount: 20_000_000,
  currency: 'VND',
  categoryId: 'cat-dep',
  assetId: null,
  quantity: null,
  transferId: null,
  counterpartWalletId: null,
  date: '2026-12-20',
  time: null,
  note: null,
  tags: [],
  excludeFromReports: true,
  source: 'manual',
  ruleId: null,
  beforeStart: false,
  createdAt: '2026-12-20T08:00:00.000Z',
};

const legOutDeposit: EntryView = {
  ...legOutBuy,
  id: 'leg-dep-1',
  counterpartWalletId: 'w-sav',
  amount: 20_000_000,
  linkedEntry: { id: 'dep-tx-1', walletId: 'w-sav', type: 'deposit', assetId: null },
};

const depositRecord: TermDepositView = {
  id: 'd-1',
  walletId: 'w-sav',
  cashWalletId: 'w-tcb',
  amount: 20_000_000,
  rateBps: 500,
  startDate: '2026-12-20',
  endDate: '2027-06-20',
  status: 'active',
  interest: 500_000,
  returnAmount: 20_500_000,
  closedAt: null,
  depositTxId: 'dep-tx-1',
  principalTxId: null,
  interestTxId: null,
  note: null,
  reservationId: null,
};

describe('TransactionDetail linked moves', () => {
  it('shows skeleton while loading parent of a leg, then renders parent buy', async () => {
    let resolveParent!: () => void;
    const gate = new Promise<void>((r) => {
      resolveParent = r;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/me/personal/transactions/buy-1')) {
          await gate;
          return new Response(JSON.stringify({ entry: parentBuy }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderAt(
      <TransactionDetailContent
        entry={legOutBuy}
        wallets={wallets}
        categories={categories}
        assets={assets}
        onDone={() => undefined}
      />,
      { route: '/transactions' },
    );

    expect(screen.queryByTestId('tx-detail-edit')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tx-detail-delete')).not.toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"], .animate-pulse')).not.toBeNull();

    resolveParent();

    await waitFor(() => {
      expect(screen.getByTestId('tx-detail-asset')).toHaveTextContent('Vàng nhẫn');
    });
    expect(screen.getByText('Techcombank → Vàng')).toBeInTheDocument();
    expect(screen.getByTestId('tx-detail-edit')).toBeInTheDocument();
  });

  it('shows InlineError with retry on parent load error, never Edit/Delete on the leg', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/me/personal/transactions/buy-1')) {
          attempts++;
          // usePersonalEntry retries non-404 errors once, so fail the first two attempts.
          if (attempts <= 2) {
            return new Response(JSON.stringify({ error: { code: 'SERVER_ERROR', message: 'Boom' } }), {
              status: 500,
              headers: { 'content-type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({ entry: parentBuy }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    renderAt(
      <TransactionDetailContent
        entry={legOutBuy}
        wallets={wallets}
        categories={categories}
        assets={assets}
        onDone={() => undefined}
      />,
      { route: '/transactions' },
    );

    const retryBtn = await screen.findByRole(
      'button',
      { name: /Thử lại|Try again|Retry/i },
      { timeout: 3000 },
    );
    expect(screen.queryByTestId('tx-detail-edit')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tx-detail-delete')).not.toBeInTheDocument();

    await user.click(retryBtn);
    await waitFor(() => {
      expect(screen.getByTestId('tx-detail-asset')).toHaveTextContent('Vàng nhẫn');
    });
  });

  it('routes a deposit leg through the existing linked-deposit handling', async () => {
    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/transactions/dep-tx-1': { entry: parentDeposit },
      'GET /api/me/personal/deposits': { deposits: [depositRecord] },
      'GET /api/me/notifications/settings': { depositReminderDays: 3 },
    });

    renderAt(
      <TransactionDetailContent
        entry={legOutDeposit}
        wallets={wallets}
        categories={categories}
        assets={assets}
        onDone={() => undefined}
      />,
      { route: '/transactions' },
    );
    act(() => setLang('vi'));

    await screen.findByTestId('tx-detail-deposit', undefined, { timeout: 3000 });
    expect(screen.queryByTestId('tx-detail-edit')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tx-detail-delete')).not.toBeInTheDocument();
  });

  it('resolves a leg on the full /entries/:id page', async () => {
    mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': { categories, recentIds: [] },
      'GET /api/me/personal/assets': { assets },
      'GET /api/me/personal/transactions': {
        rows: [{ kind: 'entry', entry: legOutBuy }],
        totals: [],
      },
      'GET /api/me/personal/transactions/buy-1': { entry: parentBuy },
    });

    renderAt(<App />, { route: '/entries/leg-out-1' });
    await waitFor(() => {
      expect(screen.getByTestId('tx-detail-asset')).toHaveTextContent('Vàng nhẫn');
    });
    expect(screen.getByText('Techcombank → Vàng')).toBeInTheDocument();
  });

  it('uses arrow wallet line for parent buy and parent sell', () => {
    const { unmount } = renderAt(
      <TransactionDetailContent
        entry={parentBuy}
        wallets={wallets}
        categories={categories}
        assets={assets}
        onDone={() => undefined}
      />,
      { route: '/transactions' },
    );
    expect(screen.getByText('Techcombank → Vàng')).toBeInTheDocument();
    unmount();

    renderAt(
      <TransactionDetailContent
        entry={parentSell}
        wallets={wallets}
        categories={categories}
        assets={assets}
        onDone={() => undefined}
      />,
      { route: '/transactions' },
    );
    expect(screen.getByText('Vàng → Techcombank')).toBeInTheDocument();
  });

  it('deletes a direct buy and undo posts all three returned entries to /restore', async () => {
    const user = userEvent.setup();
    let restoreBody: { entries: EntryView[] } | null = null;
    mockApi({
      'DELETE /api/me/personal/transactions/buy-1': {
        entries: [parentBuy, legOutBuy, legInBuy],
      },
      'POST /api/me/personal/transactions/restore': (init: RequestInit | undefined) => {
        restoreBody = JSON.parse(String(init?.body)) as { entries: EntryView[] };
        return Response.json({ entries: [parentBuy, legOutBuy, legInBuy] });
      },
    });

    renderAt(
      <>
        <TransactionDetailContent
          entry={parentBuy}
          wallets={wallets}
          categories={categories}
          assets={assets}
          onDone={() => undefined}
        />
        <UndoSnackbarHost />
      </>,
      { route: '/transactions' },
    );
    act(() => setLang('vi'));

    await user.click(screen.getByTestId('tx-detail-delete'));
    await user.click(await screen.findByTestId('tx-delete-confirm'));

    const undoBtn = await screen.findByRole('button', { name: 'Hoàn tác' });
    await user.click(undoBtn);

    await waitFor(() => {
      expect(restoreBody).not.toBeNull();
      expect(restoreBody!.entries.map((e) => e.id)).toEqual(['buy-1', 'leg-out-1', 'leg-in-1']);
    });
  });

  it('sends no cashWalletId on a date change in the detail', async () => {
    const user = userEvent.setup();
    let patchedBody: Record<string, unknown> | null = null;
    mockApi({
      'PATCH /api/me/personal/transactions/buy-1': (init: RequestInit | undefined) => {
        patchedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json({
          entries: [{ ...parentBuy, date: '2026-12-19' }],
        });
      },
    });

    renderAt(
      <TransactionDetailContent
        entry={parentBuy}
        wallets={wallets}
        categories={categories}
        assets={assets}
        onDone={() => undefined}
      />,
      { route: '/transactions' },
    );
    act(() => setLang('vi'));

    await user.click(screen.getByTestId('entry-row-field-datetime'));
    fireEvent.click(screen.getByText('19', { selector: '[role="gridcell"]' }));
    fireEvent.click(screen.getByRole('button', { name: /^Xong/ }));

    await waitFor(() => {
      expect(patchedBody).not.toBeNull();
      expect(patchedBody!.date).toBe('2026-12-19');
      expect(patchedBody!).not.toHaveProperty('cashWalletId');
    });
  });
});
