import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WalletDetailView } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { mockMedia } from '../../test/media';
import { WalletPickerSheet } from '../WalletPickerSheet';

const wallet: WalletDetailView = {
  id: 'w-bank',
  name: 'Techcombank',
  currency: 'VND',
  balance: 10_000_000,
  isDefault: true,
  kind: 'everyday',
  startAmount: 10_000_000,
  startDate: '2026-01-01',
  startCostVnd: null,
  vndValue: 10_000_000,
  icon: null,
  sortOrder: 0,
  archived: false,
  entryCount: 0,
};

beforeEach(() => {
  setLang('vi');
  mockMedia();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WalletPickerSheet — loans section', () => {
  it('omits the loans section when no loans or onNewLoan props are passed', () => {
    render(
      <WalletPickerSheet
        open
        onClose={() => {}}
        wallets={[wallet]}
        selectedId="w-bank"
        onPick={() => {}}
      />,
    );

    expect(screen.getByTestId('wallet-picker-list')).toBeInTheDocument();
    expect(screen.queryByTestId('wallet-picker-loans')).not.toBeInTheDocument();
  });

  it('renders loan rows and new-loan row and fires callbacks on click', async () => {
    const user = userEvent.setup();
    const onPickLoan = vi.fn();
    const onNewLoan = vi.fn();

    render(
      <WalletPickerSheet
        open
        onClose={() => {}}
        wallets={[wallet]}
        selectedId="w-bank"
        onPick={() => {}}
        loans={[
          { id: 'loan-1', name: 'Vay mua nhà', principalLeft: 500_000_000 },
          { id: 'loan-2', name: 'Vay mua xe', principalLeft: 120_000_000 },
        ]}
        onPickLoan={onPickLoan}
        onNewLoan={onNewLoan}
      />,
    );

    expect(screen.getByText('Khoản vay')).toBeInTheDocument();
    const loansList = screen.getByTestId('wallet-picker-loans');
    expect(loansList).toBeInTheDocument();

    const firstLoan = screen.getByTestId('loan-option-loan-1');
    expect(firstLoan).toHaveTextContent('Vay mua nhà');
    expect(firstLoan).toHaveTextContent('500.000.000₫');

    await user.click(firstLoan);
    expect(onPickLoan).toHaveBeenCalledTimes(1);
    expect(onPickLoan).toHaveBeenCalledWith('loan-1');

    const newLoanBtn = screen.getByTestId('loan-option-new');
    expect(newLoanBtn).toHaveTextContent('Khoản vay mới…');

    await user.click(newLoanBtn);
    expect(onNewLoan).toHaveBeenCalledTimes(1);
  });
});
