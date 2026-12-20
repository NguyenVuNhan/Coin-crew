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

const wallets = [wallet('w-a', 'Ví A', 1_000_000), wallet('w-b', 'Ví B', 500_000)];

describe('WalletPickerSheet — noneOption', () => {
  it('renders the none row first, sets aria-current when selected, and calls onPick', async () => {
    const user = userEvent.setup();
    const onPickNone = vi.fn();

    renderAt(
      <WalletPickerSheet
        open
        onClose={() => {}}
        wallets={wallets}
        selectedId={null}
        onPick={() => {}}
        noneOption={{
          label: 'Not in a wallet',
          hint: 'Paid by card or someone else',
          selected: true,
          onPick: onPickNone,
          testId: 'group-wallet-none',
        }}
      />,
    );

    const list = screen.getByTestId('wallet-picker-list');
    const buttons = within(list).getAllByRole('button');
    expect(buttons[0]).toHaveAttribute('data-testid', 'group-wallet-none');
    expect(buttons[0]).toHaveAttribute('aria-current', 'true');
    expect(buttons[0]).toHaveTextContent('Not in a wallet');
    expect(buttons[0]).toHaveTextContent('Paid by card or someone else');

    await user.click(buttons[0]!);
    expect(onPickNone).toHaveBeenCalledTimes(1);
  });
});
