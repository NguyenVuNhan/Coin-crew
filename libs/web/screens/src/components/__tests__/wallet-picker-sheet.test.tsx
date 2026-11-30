import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WalletDetailView } from '@cc/core';
import { renderAt } from '../../test/render';
import { WalletPickerSheet } from '../WalletPickerSheet';

function wallet(id: string, name: string, balance: number): WalletDetailView {
  return {
    id,
    name,
    currency: 'VND',
    balance,
    isDefault: false,
    kind: 'everyday',
    startAmount: balance,
    startDate: '2026-01-01',
    startCostVnd: null,
    vndValue: balance,
    icon: 'wallet',
    sortOrder: 0,
    archived: false,
    entryCount: 0,
    excludeFromReports: false,
  };
}

const wallets = [wallet('w-a', 'Ví A', 1_245_000), wallet('w-b', 'Ví B', 300_000)];

describe('WalletPickerSheet', () => {
  it('lists the wallets with balance, checks the selected one and calls onPick', async () => {
    const onPick = vi.fn();
    renderAt(
      <WalletPickerSheet
        open
        onClose={() => {}}
        wallets={wallets}
        selectedId="w-b"
        onPick={onPick}
        title="Pick"
      />,
    );

    const list = screen.getByTestId('wallet-picker-list');
    const a = within(list).getByTestId('wallet-option-w-a');
    const b = within(list).getByTestId('wallet-option-w-b');
    expect(a).toHaveTextContent('Ví A');
    expect(a).toHaveTextContent('1.245.000₫');
    expect(b.querySelector('svg.text-primary')).not.toBeNull();
    expect(a.querySelector('svg.text-primary')).toBeNull();

    await userEvent.click(a);
    expect(onPick).toHaveBeenCalledWith('w-a');
  });

  it('renders nothing when closed', () => {
    renderAt(
      <WalletPickerSheet open={false} onClose={() => {}} wallets={wallets} selectedId={null} onPick={() => {}} />,
    );
    expect(screen.queryByTestId('wallet-picker-list')).toBeNull();
  });
});
