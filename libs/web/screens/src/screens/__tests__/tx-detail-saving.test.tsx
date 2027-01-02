import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  type EntryView,
  type TermDepositView,
  type WalletDetailView,
} from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { renderAt, mockApi } from '../../test/render';
import { TransactionDetailContent } from '../TransactionDetail';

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



const base: EntryView = {
  id: 'pr', walletId: 'w-sav', type: 'income', amount: 20_000_000, currency: 'VND', categoryId: null, transferId: null,
  counterpartWalletId: null, date: '2026-12-09', time: null, note: 'Tiết kiệm đáo hạn · tiền gốc', tags: [],
  excludeFromReports: true, source: 'manual', beforeStart: false, createdAt: '2026-12-09T00:00:00.000Z',
  deposit: { part: 'principal', id: 'd-1' },
};
const interest: EntryView = {
  ...base, id: 'int', amount: 561_534, note: 'Lãi tiết kiệm', excludeFromReports: false,
  deposit: { part: 'interest', id: 'd-1' },
};
const record: TermDepositView = {
  id: 'd-1', walletId: 'w-sav', amount: 20_000_000, rateBps: 560, startDate: '2026-06-09', endDate: '2026-12-09',
  status: 'matured', interest: 561_534, returnAmount: 20_561_534, closedAt: null, depositTxId: 'open',
  principalTxId: 'pr', interestTxId: 'int', note: null,
};

function show(entry: EntryView, over: { failed?: boolean; principal?: EntryView; interest?: EntryView; deposit?: TermDepositView } = {}) {
  mockApi({
    'GET /api/me': meOn,
    'GET /api/me/personal/deposits': { deposits: [over.deposit ?? record] },
    'GET /api/me/personal/transactions/pr': { entry: over.principal ?? base },
    'GET /api/me/personal/transactions/int': over.failed ? () => new Response(null, { status: 503 }) : { entry: over.interest ?? interest },
  });
  renderAt(
    <TransactionDetailContent entry={entry} wallets={wallets} categories={[]} onDone={() => undefined} />,
    { route: '/transactions' },
  );
  act(() => setLang('vi'));
}

describe('TransactionDetail of a returned saving', () => {
  it.each([['principal', base], ['interest', interest]])('shows both parts from the %s row', async (_name, entry) => {
    show(entry);
    const parts = await screen.findByTestId('saving-return');
    expect(screen.getByTestId('tx-detail-amount')).toHaveTextContent('+20.561.534₫');
    expect(parts).toHaveTextContent('Không tính vào thu');
    expect(screen.getByTestId('saving-return-interest')).toHaveTextContent('+561.534₫');
    const saving = screen.getByTestId('tx-detail-deposit');
    // A way to the saving, not the amounts a second time.
    expect(saving).not.toHaveTextContent('₫');
    expect(screen.queryByTestId('tx-detail-edit')).toBeNull();
    expect(screen.queryByTestId('tx-detail-delete')).toBeNull();
  });

  it('opens the interest entry from its line, with Edit and no Delete or Repeat', async () => {
    show(base);
    await userEvent.setup().click(await screen.findByTestId('saving-return-interest'));
    expect(screen.getByTestId('tx-detail-edit')).toBeEnabled();
    expect(screen.queryByTestId('tx-detail-delete')).toBeNull();
    expect(screen.queryByTestId('tx-detail-repeat')).toBeNull();
  });

  it('shows an interest moved by hand on its own, still without Delete', async () => {
    const moved = { ...interest, date: '2026-12-08' };
    show(moved, { interest: moved });
    expect(await screen.findByTestId('tx-detail-edit')).toBeEnabled();
    expect(screen.queryByTestId('saving-return')).toBeNull();
    expect(screen.queryByTestId('tx-detail-delete')).toBeNull();
  });

  it('offers retry when interest cannot load', async () => {
    show(base, { failed: true });
    expect(await screen.findByText(/Thử lại/i, {}, { timeout: 3500 })).toBeInTheDocument();
    expect(screen.queryByTestId('saving-return')).toBeNull();
  });

  it('has no interest line when the saving earned none', async () => {
    show(base, { deposit: { ...record, interest: 0, returnAmount: 20_000_000, interestTxId: null } });
    expect(await screen.findByTestId('saving-return')).toBeInTheDocument();
    expect(screen.queryByTestId('saving-return-interest')).toBeNull();
    expect(screen.getByTestId('tx-detail-amount')).toHaveTextContent('+20.000.000₫');
  });
});
