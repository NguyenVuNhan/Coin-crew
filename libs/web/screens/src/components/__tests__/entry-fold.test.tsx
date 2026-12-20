import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useEntryFold } from '../entryFold';
import { FoldLine } from '../FoldLine';

describe('useEntryFold (B9: amount keypad stage only)', () => {
  it('always reports open when enabled is false', () => {
    const { result } = renderHook(() => useEntryFold({ enabled: false, isEdit: false }));
    act(() => result.current.finish('amount'));
    expect(result.current.isOpen('amount')).toBe(true);
  });

  it('starts a new entry on the keypad stage and closes it on finish', () => {
    const { result } = renderHook(() => useEntryFold({ enabled: true, isEdit: false }));
    expect(result.current.isOpen('amount')).toBe(true);
    act(() => result.current.finish('amount'));
    expect(result.current.isOpen('amount')).toBe(false);
  });

  it('starts an edit with the keypad stage closed and reopens it via open', () => {
    const { result } = renderHook(() => useEntryFold({ enabled: true, isEdit: true }));
    expect(result.current.isOpen('amount')).toBe(false);
    act(() => result.current.open('amount'));
    expect(result.current.isOpen('amount')).toBe(true);
  });
});

describe('FoldLine', () => {
  it('renders a button with data-testid, aria-expanded="false", muted label, children on the right, and fires onOpen on click', () => {
    const onOpen = vi.fn();
    render(
      <FoldLine testId="fold-amount" label="Số tiền" onOpen={onOpen}>
        <span>150.000₫</span>
      </FoldLine>,
    );

    const btn = screen.getByTestId('fold-amount');
    expect(btn.tagName).toBe('BUTTON');
    expect(btn).toHaveAttribute('aria-expanded', 'false');

    const labelEl = screen.getByText('Số tiền');
    expect(labelEl).toHaveClass('text-muted-foreground');

    expect(btn).toHaveTextContent('150.000₫');

    fireEvent.click(btn);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
