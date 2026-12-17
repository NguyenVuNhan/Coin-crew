import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import type {
  CategoryView,
  EntryView,
  RecurringRuleView,
  SyncEntryRow,
  WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import type { TxCopyStatus } from '@cc/web-data-access/txCopy/hooks';
import type { TxCopySnapshot } from '@cc/web-data-access/txCopy/store';
import { renderAt, mockApi } from '../../test/render';
import { App } from '../../App';

const mockTxCopyState: { status: TxCopyStatus; snapshot: TxCopySnapshot | null } = {
  status: 'unavailable',
  snapshot: null,
};

vi.mock('@cc/web-data-access/txCopy/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@cc/web-data-access/txCopy/hooks')>();
  return {
    ...actual,
    useTxCopy: () => mockTxCopyState,
  };
});

function renderVi(route: string) {
  renderAt(<App />, { route });
  act(() => setLang('vi'));
}

beforeEach(() => {
  localStorage.clear();
  mockTxCopyState.status = 'unavailable';
  mockTxCopyState.snapshot = null;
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
    id: 'w-bank',
    name: 'Ví ngân hàng',
    currency: 'VND',
    balance: 20_000_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 20_000_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 20_000_000,
    icon: 'bank',
    sortOrder: 0,
    archived: false,
    entryCount: 5,
    excludeFromReports: false,
  },
];

const categories: CategoryView[] = [
  { id: 'cat-rent', parentId: null, type: 'expense', name: 'Tiền nhà', icon: 'home', hidden: false, sortOrder: 0 },
];

const rentRule: RecurringRuleView = {
  id: 'r-rent',
  draft: {
    type: 'expense',
    walletId: 'w-bank',
    categoryId: 'cat-rent',
    amount: 6_000_000,
    tags: [],
    note: null,
  },
  schedule: {
    unit: 'month',
    every: 1,
    monthDay: 5,
    startDate: '2026-01-05',
    end: { kind: 'never' },
  },
  askMe: false,
  status: 'active',
  pausedReason: null,
  nextDueOn: '2027-01-05',
  lastConfirmedOn: '2026-02-05',
};

const priorMonthEntry: EntryView = {
  id: 'tx-old-feb',
  walletId: 'w-bank',
  type: 'expense',
  amount: 6_000_000,
  currency: 'VND',
  categoryId: 'cat-rent',
  assetId: null,
  quantity: null,
  transferId: null,
  counterpartWalletId: null,
  date: '2026-02-05',
  time: '09:00',
  note: 'Tiền nhà tháng 2',
  tags: ['fixed'],
  excludeFromReports: false,
  source: 'recurring',
  ruleId: 'r-rent',
  beforeStart: false,
  createdAt: '2026-02-05T02:00:00.000Z',
};

const priorMonthSyncRow: SyncEntryRow = {
  id: 'tx-old-feb',
  walletId: 'w-bank',
  type: 'expense',
  amount: 6_000_000,
  categoryId: 'cat-rent',
  assetId: null,
  quantity: null,
  transferId: null,
  counterpartWalletId: null,
  date: '2026-02-05',
  time: '09:00',
  note: 'Tiền nhà tháng 2',
  tagIds: ['tag-1'],
  excludeFromReports: false,
  createdAt: '2026-02-05T02:00:00.000Z',
  syncVersion: 1,
  ruleId: 'r-rent',
};

describe('TransactionDetail deep-link fallback (PM-4)', () => {
  it('hydrates a prior-month entry from local txCopy without fetching transaction endpoints', async () => {
    mockTxCopyState.status = 'ready';
    mockTxCopyState.snapshot = {
      state: { format: 1, epoch: '1.0', version: 1, ledgerVersion: 0, ready: true },
      entries: [priorMonthSyncRow],
      ledger: [],
    };

    const api = mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': { categories, recentIds: [] },
      'GET /api/me/personal/tags': { tags: [{ id: 'tag-1', name: 'fixed', entryCount: 1 }] },
      'GET /api/me/personal/recurring/rules': { rules: [rentRule] },
    });

    renderVi('/entries/tx-old-feb');

    await screen.findByTestId('tx-detail-amount');
    // Also confirms PM-5: recurring rule link is shown and Repeat button is hidden
    const ruleRow = await screen.findByTestId('tx-detail-rule');
    expect(ruleRow).toHaveAttribute('href', '/recurring/r-rent');
    expect(screen.queryByTestId('tx-detail-repeat')).not.toBeInTheDocument();

    expect(api.calls.some((c) => c.path.startsWith('/api/me/personal/transactions'))).toBe(false);
  });

  it('falls back to GET /api/me/personal/transactions/:id when absent from txCopy and current-month list', async () => {
    const api = mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/transactions': { rows: [], totals: [] },
      'GET /api/me/personal/transactions/tx-old-feb': { entry: priorMonthEntry },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': { categories, recentIds: [] },
      'GET /api/me/personal/recurring/rules': { rules: [rentRule] },
    });

    renderVi('/entries/tx-old-feb');

    await screen.findByTestId('tx-detail-amount');
    expect(screen.getByText('Tiền nhà tháng 2')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        api.calls.some(
          (c) => c.method === 'GET' && c.path === '/api/me/personal/transactions/tx-old-feb',
        ),
      ).toBe(true);
    });
  });

  it('shows Not Found only after both txCopy and single-entry GET fail with 404', async () => {
    const api = mockApi({
      'GET /api/me': meOn,
      'GET /api/me/personal/transactions': { rows: [], totals: [] },
      'GET /api/me/personal/wallets': { wallets },
      'GET /api/me/personal/categories': { categories, recentIds: [] },
    });

    renderVi('/entries/tx-missing');

    await screen.findByText('Không tìm thấy giao dịch');
    expect(
      api.calls.some(
        (c) => c.method === 'GET' && c.path === '/api/me/personal/transactions/tx-missing',
      ),
    ).toBe(true);
  });
});
