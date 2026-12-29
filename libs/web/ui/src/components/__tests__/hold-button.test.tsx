import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HoldButton } from '../HoldButton';

afterEach(() => {
  vi.useRealTimers();
});

describe('HoldButton', () => {
  it('renders label, hint description, icon, and hides the overlay copy from screen readers', () => {
    render(
      <HoldButton
        icon="archive"
        label="Archive group"
        hint="Hold for 2 seconds (Space or Enter)"
        onComplete={() => {}}
      />,
    );

    const btn = screen.getByRole('button', { name: 'Archive group' });
    expect(btn).toHaveAccessibleDescription('Hold for 2 seconds (Space or Enter)');
    const overlay = btn.querySelector('[aria-hidden="true"].bg-destructive');
    expect(overlay).toBeInTheDocument();
    expect(overlay).toHaveClass('motion-reduce:hidden');
    expect(btn).toHaveClass('motion-reduce:transition-none');
  });

  it('ignores short taps and interrupted mouse, touch, and keyboard holds', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    render(
      <HoldButton
        icon="trash"
        label="Delete group"
        hint="Hold for 2 seconds (Space or Enter)"
        onComplete={onComplete}
      />,
    );
    const btn = screen.getByRole('button', { name: 'Delete group' });
    vi.spyOn(btn, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 200,
      bottom: 60,
      width: 200,
      height: 60,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Short click / tap
    fireEvent.pointerDown(btn, { isPrimary: true, button: 0, pointerId: 1 });
    act(() => vi.advanceTimersByTime(100));
    fireEvent.pointerUp(btn, { isPrimary: true, button: 0, pointerId: 1 });
    fireEvent.click(btn);
    act(() => vi.advanceTimersByTime(2500));

    // Interrupted mouse hold (released at 1900ms)
    fireEvent.pointerDown(btn, { isPrimary: true, button: 0, pointerId: 2 });
    act(() => vi.advanceTimersByTime(1900));
    fireEvent.pointerUp(btn, { isPrimary: true, button: 0, pointerId: 2 });
    act(() => vi.advanceTimersByTime(2500));

    // Pointer moved outside button bounds during touch capture
    fireEvent.pointerDown(btn, { isPrimary: true, button: 0, pointerId: 3, pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.pointerMove(btn, { pointerId: 3, clientX: 250, clientY: 30 });
    act(() => vi.advanceTimersByTime(2500));

    // Interrupted Space hold
    fireEvent.keyDown(btn, { key: ' ' });
    act(() => vi.advanceTimersByTime(1900));
    fireEvent.keyUp(btn, { key: ' ' });
    act(() => vi.advanceTimersByTime(2500));

    // Interrupted Enter hold via Escape
    fireEvent.keyDown(btn, { key: 'Enter' });
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.keyDown(btn, { key: 'Escape' });
    act(() => vi.advanceTimersByTime(2500));

    // Blur cancels hold
    fireEvent.keyDown(btn, { key: 'Enter' });
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.blur(btn);
    act(() => vi.advanceTimersByTime(2500));

    expect(onComplete).not.toHaveBeenCalled();
  });

  it('fires once after 2 seconds for mouse, touch, Space, and Enter', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    render(
      <HoldButton
        icon="trash"
        label="Delete group"
        hint="Hold for 2 seconds (Space or Enter)"
        onComplete={onComplete}
      />,
    );
    const btn = screen.getByRole('button', { name: 'Delete group' });

    // Mouse hold
    fireEvent.pointerDown(btn, { isPrimary: true, button: 0, pointerId: 1, pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(2000));
    expect(onComplete).toHaveBeenNthCalledWith(1, null);
    act(() => vi.advanceTimersByTime(4000));
    expect(onComplete).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(btn, { isPrimary: true, button: 0, pointerId: 1 });

    // Touch hold
    fireEvent.pointerDown(btn, { isPrimary: true, button: 0, pointerId: 2, pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(2000));
    expect(onComplete).toHaveBeenNthCalledWith(2, null);
    fireEvent.pointerUp(btn, { isPrimary: true, button: 0, pointerId: 2 });

    // Space hold (repeats must not retrigger)
    fireEvent.keyDown(btn, { key: ' ' });
    act(() => vi.advanceTimersByTime(2000));
    fireEvent.keyDown(btn, { key: ' ', repeat: true });
    act(() => vi.advanceTimersByTime(2000));
    fireEvent.keyUp(btn, { key: ' ' });
    expect(onComplete).toHaveBeenNthCalledWith(3, ' ');
    expect(onComplete).toHaveBeenCalledTimes(3);

    // Enter hold
    fireEvent.keyDown(btn, { key: 'Enter' });
    act(() => vi.advanceTimersByTime(2000));
    fireEvent.keyUp(btn, { key: 'Enter' });
    expect(onComplete).toHaveBeenNthCalledWith(4, 'Enter');
    expect(onComplete).toHaveBeenCalledTimes(4);
  });

  it('cancels an in-progress hold when disabled becomes true and blocks new holds while disabled', () => {
    vi.useFakeTimers();
    const onComplete = vi.fn();
    const { rerender } = render(
      <HoldButton label="Archive group" hint="Hold for 2 seconds" onComplete={onComplete} />,
    );
    const btn = screen.getByRole('button', { name: 'Archive group' });

    fireEvent.pointerDown(btn, { isPrimary: true, button: 0, pointerId: 1 });
    act(() => vi.advanceTimersByTime(1000));
    rerender(
      <HoldButton label="Archive group" hint="Hold for 2 seconds" disabled onComplete={onComplete} />,
    );
    act(() => vi.advanceTimersByTime(2500));
    expect(onComplete).not.toHaveBeenCalled();

    fireEvent.pointerDown(btn, { isPrimary: true, button: 0, pointerId: 2 });
    fireEvent.keyDown(btn, { key: 'Enter' });
    act(() => vi.advanceTimersByTime(2500));
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('uses an inset ring on the button variant and no border-danger on either variant while holding', () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <HoldButton variant="button" label="Archive group" onComplete={() => {}} />,
    );
    const buttonVariant = screen.getByRole('button', { name: 'Archive group' });
    fireEvent.pointerDown(buttonVariant, { isPrimary: true, button: 0, pointerId: 1 });
    expect(buttonVariant).not.toHaveClass('border-danger');
    expect(buttonVariant).toHaveClass('inset-ring-danger');
    fireEvent.pointerUp(buttonVariant, { isPrimary: true, button: 0, pointerId: 1 });

    rerender(<HoldButton variant="row" label="Delete account" onComplete={() => {}} />);
    const rowVariant = screen.getByRole('button', { name: 'Delete account' });
    fireEvent.pointerDown(rowVariant, { isPrimary: true, button: 0, pointerId: 2 });
    expect(rowVariant).not.toHaveClass('border-danger');
    expect(rowVariant).not.toHaveClass('inset-ring-danger');
    fireEvent.pointerUp(rowVariant, { isPrimary: true, button: 0, pointerId: 2 });
  });
});
