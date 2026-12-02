import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AmountField } from '../AmountField';

describe('AmountField tap mode', () => {
  it('renders label, value, and currency pill inside one card amount-display-box', () => {
    render(
      <AmountField
        label="Số tiền"
        value="120000"
        currency="CNY"
        testId="amount-display"
        onCurrencyClick={vi.fn()}
        tap={{
          onOpen: vi.fn(),
          expanded: false,
          ariaLabel: 'Số tiền: 120.000 ¥',
        }}
      />,
    );

    const card = screen.getByTestId('amount-display-box');
    const tapButton = within(card).getByTestId('amount-display');
    const currencyPill = within(card).getByTestId('amount-currency-trigger');

    expect(tapButton).toHaveTextContent('Số tiền');
    expect(tapButton).toHaveTextContent('120.000,00');
    expect(currencyPill).toHaveTextContent('CNY ¥');
    expect(tapButton.contains(currencyPill)).toBe(false);
  });

  it('clicking amount-display calls onOpen, and clicking the pill calls onCurrencyClick without calling onOpen', async () => {
    const onOpen = vi.fn();
    const onCurrencyClick = vi.fn();

    render(
      <AmountField
        label="Số tiền"
        value="50000"
        currency="VND"
        testId="amount-display"
        onCurrencyClick={onCurrencyClick}
        tap={{
          onOpen,
          expanded: false,
          ariaLabel: 'Số tiền: 50.000 ₫',
        }}
      />,
    );

    await userEvent.click(screen.getByTestId('amount-display'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onCurrencyClick).not.toHaveBeenCalled();

    await userEvent.click(screen.getByTestId('amount-currency-trigger'));
    expect(onCurrencyClick).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('shows "0" when value is empty', () => {
    render(
      <AmountField
        label="Số tiền"
        value=""
        currency="VND"
        testId="amount-display"
        tap={{
          onOpen: vi.fn(),
          expanded: false,
          ariaLabel: 'Số tiền: 0 ₫',
        }}
      />,
    );

    expect(screen.getByTestId('amount-display')).toHaveTextContent('0');
  });

  it('updates aria-expanded and active ring based on expanded', () => {
    const { rerender } = render(
      <AmountField
        label="Số tiền"
        value="10000"
        currency="VND"
        testId="amount-display"
        tap={{
          onOpen: vi.fn(),
          expanded: false,
          ariaLabel: 'Số tiền: 10.000 ₫',
        }}
      />,
    );

    expect(screen.getByTestId('amount-display')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('amount-display-box')).not.toHaveClass('border-ring');

    rerender(
      <AmountField
        label="Số tiền"
        value="10000"
        currency="VND"
        testId="amount-display"
        tap={{
          onOpen: vi.fn(),
          expanded: true,
          ariaLabel: 'Số tiền: 10.000 ₫',
        }}
      />,
    );

    expect(screen.getByTestId('amount-display')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('amount-display-box')).toHaveClass('border-ring');
  });
});
