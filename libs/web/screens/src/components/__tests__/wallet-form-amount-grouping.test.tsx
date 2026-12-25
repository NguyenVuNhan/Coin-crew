import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAt } from '../../test/render';
import { WalletForm } from '../WalletForm';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const previews = () => document.querySelectorAll('.fsl-amount-preview');

describe('WalletForm money fields', () => {
  it('groups the starting balance while typing, with no preview for a plain number', async () => {
    const user = userEvent.setup();
    renderAt(<WalletForm open onClose={() => {}} />);
    const input = screen.getByTestId('wallet-form-amount');
    await user.type(input, '2000000');
    expect(input).toHaveValue('2.000.000');
    expect(previews()).toHaveLength(0);
  });

  it('still previews shorthand', async () => {
    const user = userEvent.setup();
    renderAt(<WalletForm open onClose={() => {}} />);
    await user.type(screen.getByTestId('wallet-form-amount'), '1.5tr');
    expect(previews()).toHaveLength(1);
    expect(previews()[0]).toHaveTextContent('1.500.000₫');
  });

  it('keeps the caret in place when editing the middle', () => {
    renderAt(<WalletForm open onClose={() => {}} />);
    const input = screen.getByTestId<HTMLInputElement>('wallet-form-amount');
    fireEvent.change(input, { target: { value: '200000' } });
    // a 5 typed after the leading 2 of 200.000
    fireEvent.change(input, { target: { value: '2500.000', selectionStart: 2, selectionEnd: 2 } });
    expect(input).toHaveValue('2.500.000');
    expect(input.selectionStart).toBe(3);
  });

  it('groups the credit limit the same way', async () => {
    const user = userEvent.setup();
    renderAt(<WalletForm open onClose={() => {}} />);
    await user.click(screen.getByTestId('wallet-form-credit-limit-add'));
    const input = screen.getByTestId('wallet-form-credit-limit');
    await user.type(input, '20000000');
    expect(input).toHaveValue('20.000.000');
    expect(previews()).toHaveLength(0);
  });

  it('keeps the balance valid when the currency changes', async () => {
    const user = userEvent.setup();
    renderAt(<WalletForm open onClose={() => {}} />);
    await user.type(screen.getByTestId('wallet-form-amount'), '2000');
    await user.click(screen.getByTestId('wallet-form-currency-trigger'));
    await user.click(await screen.findByTestId('currency-option-USD'));
    expect(screen.getByTestId('wallet-form-amount')).toHaveValue('2000');
    const cost = await screen.findByTestId('wallet-form-cost-vnd');
    await user.type(cost, '50000000');
    expect(cost).toHaveValue('50.000.000');
    expect(cost.parentElement).not.toHaveTextContent('50.000.000₫');
  });
});
