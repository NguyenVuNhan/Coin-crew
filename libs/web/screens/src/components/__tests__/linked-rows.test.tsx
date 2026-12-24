import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { AssetView, CategoryView, EntryView, WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { TransactionRow } from '../TransactionRow';

beforeEach(() => {
  act(() => setLang('vi'));
});

const wallets: WalletDetailView[] = [
  {
    id: 'w-tcb',
    name: 'Techcombank',
    currency: 'VND',
    balance: 42_500_000,
    isDefault: true,
    kind: 'everyday',
    startAmount: 42_500_000,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: 42_500_000,
    icon: 'bank',
    sortOrder: 0,
    archived: false,
    entryCount: 3,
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
    entryCount: 2,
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
    systemKey: 'deposit-out',
  },
];

function makeEntry(overrides: Partial<EntryView> = {}): EntryView {
  return {
    id: 'e-1',
    walletId: 'w-gold',
    type: 'buy',
    amount: 15_000_000,
    currency: 'VND',
    categoryId: null,
    assetId: 'a-gold',
    quantity: 1,
    transferId: null,
    counterpartWalletId: null,
    date: '2026-12-20',
    time: null,
    note: null,
    tags: [],
    excludeFromReports: false,
    source: 'manual',
    ruleId: null,
    beforeStart: false,
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function renderRow(
  entry: EntryView,
  opts: { wallets?: WalletDetailView[]; assets?: AssetView[]; hideWalletName?: boolean } = {},
) {
  return render(
    <MemoryRouter>
      <TransactionRow
        row={{ kind: 'entry', entry }}
        wallets={opts.wallets ?? wallets}
        assets={opts.assets ?? assets}
        categories={categories}
        hideWalletName={opts.hideWalletName}
      />
    </MemoryRouter>,
  );
}

describe('TransactionRow linked moves', () => {
  it('shows "Techcombank → Vàng" in the meta line for a direct buy', () => {
    renderRow(makeEntry({ id: 'buy-1', type: 'buy', walletId: 'w-gold', cashWalletId: 'w-tcb' }));
    const row = screen.getByTestId('tx-row-buy-1');
    expect(row).toHaveTextContent('Mua Vàng nhẫn');
    expect(row).toHaveTextContent('Techcombank → Vàng');
  });

  it('shows "Vàng → Techcombank" in the meta line for a direct sale', () => {
    renderRow(makeEntry({ id: 'sell-1', type: 'sell', walletId: 'w-gold', cashWalletId: 'w-tcb' }));
    const row = screen.getByTestId('tx-row-sell-1');
    expect(row).toHaveTextContent('Bán Vàng nhẫn');
    expect(row).toHaveTextContent('Vàng → Techcombank');
  });

  it('shows "Techcombank → Tiết kiệm" in the meta line for a direct deposit parent', () => {
    renderRow(
      makeEntry({
        id: 'dep-1',
        type: 'expense',
        walletId: 'w-sav',
        cashWalletId: 'w-tcb',
        categoryId: 'cat-dep',
        assetId: null,
        quantity: null,
        amount: 20_000_000,
        excludeFromReports: true,
      }),
    );
    const row = screen.getByTestId('tx-row-dep-1');
    expect(row).toHaveTextContent('Techcombank → Tiết kiệm');
  });

  it('shows the payer arrow even when only one active wallet exists', () => {
    const oneActive: WalletDetailView[] = [
      { ...wallets[0]!, archived: true },
      wallets[1]!,
    ];
    renderRow(
      makeEntry({ id: 'buy-solo', type: 'buy', walletId: 'w-gold', cashWalletId: 'w-tcb' }),
      { wallets: oneActive },
    );
    expect(screen.getByTestId('tx-row-buy-solo')).toHaveTextContent('Techcombank → Vàng');
  });

  it('titles a buy leg "Mua Vàng nhẫn" with minus in neutral tone and matching aria-label', () => {
    renderRow(
      makeEntry({
        id: 'leg-out-buy',
        type: 'transfer_out',
        walletId: 'w-tcb',
        counterpartWalletId: 'w-gold',
        transferId: 'tr-1',
        assetId: null,
        quantity: null,
        amount: 15_000_000,
        excludeFromReports: true,
        linkedEntry: { id: 'buy-1', walletId: 'w-gold', type: 'buy', assetId: 'a-gold' },
      }),
    );
    const row = screen.getByTestId('tx-row-leg-out-buy');
    expect(row).toHaveTextContent('Mua Vàng nhẫn');
    expect(row).not.toHaveTextContent('Chuyển tiền');
    const amountEl = row.querySelector('.fsl-tx-row__amount');
    expect(amountEl).toHaveTextContent('−15.000.000');
    expect(amountEl?.className).toContain('text-foreground');
    expect(amountEl?.className).not.toContain('text-danger');
    expect(row.getAttribute('aria-label')).toContain('Mua Vàng nhẫn');
    expect(row.getAttribute('aria-label')).toContain('−15.000.000');
  });

  it('titles a sell leg "Bán Vàng nhẫn" with plus in neutral tone and matching aria-label', () => {
    renderRow(
      makeEntry({
        id: 'leg-in-sell',
        type: 'transfer_in',
        walletId: 'w-tcb',
        counterpartWalletId: 'w-gold',
        transferId: 'tr-2',
        assetId: null,
        quantity: null,
        amount: 15_000_000,
        excludeFromReports: true,
        linkedEntry: { id: 'sell-1', walletId: 'w-gold', type: 'sell', assetId: 'a-gold' },
      }),
    );
    const row = screen.getByTestId('tx-row-leg-in-sell');
    expect(row).toHaveTextContent('Bán Vàng nhẫn');
    expect(row).not.toHaveTextContent('Chuyển tiền');
    const amountEl = row.querySelector('.fsl-tx-row__amount');
    expect(amountEl).toHaveTextContent('+15.000.000');
    expect(amountEl?.className).toContain('text-foreground');
    expect(amountEl?.className).not.toContain('text-success');
    expect(row.getAttribute('aria-label')).toContain('Bán Vàng nhẫn');
    expect(row.getAttribute('aria-label')).toContain('+15.000.000');
  });

  it('titles a deposit leg "Gửi tiết kiệm" with minus in neutral tone and piggy-bank icon', () => {
    renderRow(
      makeEntry({
        id: 'leg-out-dep',
        type: 'transfer_out',
        walletId: 'w-tcb',
        counterpartWalletId: 'w-sav',
        transferId: 'tr-3',
        assetId: null,
        quantity: null,
        amount: 20_000_000,
        excludeFromReports: true,
        linkedEntry: { id: 'dep-1', walletId: 'w-sav', type: 'deposit', assetId: null },
      }),
    );
    const row = screen.getByTestId('tx-row-leg-out-dep');
    expect(row).toHaveTextContent('Gửi tiết kiệm');
    expect(row).not.toHaveTextContent('Chuyển tiền');
    const amountEl = row.querySelector('.fsl-tx-row__amount');
    expect(amountEl).toHaveTextContent('−20.000.000');
    expect(amountEl?.className).toContain('text-foreground');
    expect(row.querySelector('.lucide-piggy-bank')).not.toBeNull();
    expect(row.querySelector('.lucide-arrow-left-right')).toBeNull();
  });

  it('keeps an ordinary transfer row unchanged', () => {
    renderRow(
      makeEntry({
        id: 'tr-plain',
        type: 'transfer_out',
        walletId: 'w-tcb',
        counterpartWalletId: 'w-gold',
        transferId: 'tr-9',
        assetId: null,
        quantity: null,
        amount: 5_000_000,
        excludeFromReports: true,
      }),
    );
    const row = screen.getByTestId('tx-row-tr-plain');
    expect(row).toHaveTextContent('Chuyển tiền');
    const amountEl = row.querySelector('.fsl-tx-row__amount');
    expect(amountEl?.textContent?.trim()).not.toMatch(/^[−+]/);
    expect(row.querySelector('.lucide-arrow-left-right')).not.toBeNull();
  });

  it('handles missing asset on a buy leg without crashing', () => {
    renderRow(
      makeEntry({
        id: 'leg-no-asset',
        type: 'transfer_out',
        walletId: 'w-tcb',
        counterpartWalletId: 'w-gold',
        transferId: 'tr-10',
        assetId: null,
        quantity: null,
        amount: 15_000_000,
        excludeFromReports: true,
        linkedEntry: { id: 'buy-1', walletId: 'w-gold', type: 'buy', assetId: 'a-missing' },
      }),
      { assets: [] },
    );
    const row = screen.getByTestId('tx-row-leg-no-asset');
    expect(within(row).getByText(/Mua/)).toBeInTheDocument();
  });

  it('does not repeat an automatic deposit note that equals the title', () => {
    renderRow(
      makeEntry({
        id: 'dep-note',
        type: 'expense',
        walletId: 'w-sav',
        cashWalletId: 'w-tcb',
        categoryId: 'cat-dep',
        assetId: null,
        quantity: null,
        note: 'Gửi tiết kiệm',
      }),
    );
    const row = screen.getByTestId('tx-row-dep-note');
    expect(within(row).getAllByText(/Gửi tiết kiệm/)).toHaveLength(1);
    expect(row).toHaveTextContent('Techcombank → Tiết kiệm');
  });
});
