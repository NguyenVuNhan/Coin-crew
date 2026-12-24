import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UndoSnackbarHost, hideUndo, showUndo, snackbarDuration } from '@cc/web-shared/components/UndoSnackbarHost';
import { formatBudgetSavedStatus } from '../budgets/BudgetWarning';

describe('UndoSnackbarHost', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    act(() => hideUndo());
    vi.useRealTimers();
  });

  it('keeps the live region mounted before anything shows', () => {
    render(<UndoSnackbarHost />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('stacks the message above two actions so it keeps the full width', () => {
    render(<UndoSnackbarHost />);
    act(() =>
      showUndo({
        message: 'Đã chi 480.600₫ · Ăn ngoài',
        status: { text: 'Ăn uống đang chi nhanh quá', tone: 'warning' },
        actionLabel: 'Hoàn tác',
        onAction: () => {},
        secondaryActionLabel: 'Xem',
        onSecondaryAction: () => {},
      }),
    );
    const inner = document.querySelector('.fsl-snackbar__inner');
    expect(inner).toHaveClass('flex-col');
    expect(screen.getByText('Ăn uống đang chi nhanh quá')).toBeInTheDocument();
  });

  it('gives an action at least 6 s and longer text more time, capped at 10 s', () => {
    expect(snackbarDuration({ message: 'Đã lưu', actionLabel: 'Hoàn tác' }, 5000)).toBe(6000);
    expect(snackbarDuration({ message: 'Đã lưu' }, 3000)).toBe(4360);
    expect(snackbarDuration({ message: 'x'.repeat(60) }, 5000)).toBe(7600);
    expect(snackbarDuration({ message: 'x'.repeat(500) }, 5000)).toBe(10_000);
  });

  it('waits while a finger is on it, then finishes the time that was left', () => {
    render(<UndoSnackbarHost />);
    act(() =>
      showUndo({
        message: 'Đã lưu',
        actionLabel: 'Hoàn tác',
        onAction: () => {},
      }),
    );
    const inner = document.querySelector('.fsl-snackbar__inner')!;
    act(() => vi.advanceTimersByTime(3000));
    fireEvent.pointerDown(inner, {
      pointerType: 'touch',
      pointerId: 1,
      clientY: 10,
    });
    act(() => vi.advanceTimersByTime(20_000));
    expect(screen.getByText('Đã lưu')).toBeInTheDocument();
    fireEvent.pointerUp(inner, {
      pointerType: 'touch',
      pointerId: 1,
      clientY: 10,
    });
    act(() => vi.advanceTimersByTime(2900));
    expect(screen.getByText('Đã lưu')).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByText('Đã lưu')).not.toBeInTheDocument();
  });

  it('closes on a downward swipe', () => {
    render(<UndoSnackbarHost />);
    act(() =>
      showUndo({
        message: 'Đã lưu',
        actionLabel: 'Hoàn tác',
        onAction: () => {},
      }),
    );
    const inner = document.querySelector('.fsl-snackbar__inner')!;
    fireEvent.pointerDown(inner, {
      pointerType: 'touch',
      pointerId: 1,
      clientY: 100,
    });
    fireEvent.pointerMove(inner, {
      pointerType: 'touch',
      pointerId: 1,
      clientY: 160,
    });
    fireEvent.pointerUp(inner, {
      pointerType: 'touch',
      pointerId: 1,
      clientY: 160,
    });
    expect(screen.queryByText('Đã lưu')).not.toBeInTheDocument();
  });

  it('closes when another control is tapped, so a run of adds never queues behind it', () => {
    render(
      <>
        <button type="button">Thêm</button>
        <UndoSnackbarHost />
      </>,
    );
    act(() =>
      showUndo({
        message: 'Đã thêm Lan',
        actionLabel: 'Hoàn tác',
        onAction: () => {},
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }));
    expect(screen.queryByText('Đã thêm Lan')).not.toBeInTheDocument();
  });

  it('keeps itself when its own action is pressed', () => {
    const onAction = vi.fn();
    render(<UndoSnackbarHost />);
    act(() => showUndo({ message: 'Đã thêm Lan', actionLabel: 'Hoàn tác', onAction }));
    const undo = screen.getByRole('button', { name: 'Hoàn tác' });
    fireEvent.pointerDown(undo);
    fireEvent.click(undo);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('animates each new message in rather than swapping the text', () => {
    render(<UndoSnackbarHost />);
    act(() => showUndo({ message: 'Đã thêm Lan', actionLabel: 'Hoàn tác', onAction: () => {} }));
    const first = document.querySelector('.fsl-snackbar__inner');
    act(() => showUndo({ message: 'Đã thêm Minh', actionLabel: 'Hoàn tác', onAction: () => {} }));
    expect(document.querySelector('.fsl-snackbar__inner')).not.toBe(first);
  });

  it('closes when a suggestion is picked', () => {
    render(
      <>
        <div role="option" aria-selected="false">Lan</div>
        <UndoSnackbarHost />
      </>,
    );
    act(() => showUndo({ message: 'Đã thêm Minh', actionLabel: 'Hoàn tác', onAction: () => {} }));
    fireEvent.click(screen.getByRole('option'));
    expect(screen.queryByText('Đã thêm Minh')).not.toBeInTheDocument();
  });
});

describe('formatBudgetSavedStatus', () => {
  const t = ((key: string, vars?: Record<string, string>) =>
    key === 'budgets.stateOver' ? 'Đã vượt mức' : key === 'budgets.savedOver' ? `${vars?.name} đã vượt mức` : key) as never;
  const impact = { name: 'Cà phê', budgetId: 'b1', after: { state: 'over' } } as never;

  it('says only the state when the saved line already names the budget', () => {
    expect(formatBudgetSavedStatus(impact, t, 'Đã chi 60.000₫ · Cà phê')).toEqual({ text: 'Đã vượt mức', tone: 'danger' });
  });

  it('names the budget when the saved category only starts the same way', () => {
    expect(formatBudgetSavedStatus(impact, t, 'Đã chi 60.000₫ · Cà phê sáng')).toEqual({
      text: 'Cà phê đã vượt mức',
      tone: 'danger',
    });
  });
});
