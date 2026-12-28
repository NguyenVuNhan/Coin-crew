import { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { addMonthsClamped } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { DepositFields, subtractMonthsExact } from '../DepositFields';

function ControlledDepositFields({
  initialStart = '2026-12-11',
  initialEnd = null,
  usualTerms,
  initialRate = '5.2',
  amount = 50_000_000,
}: {
  initialStart?: string;
  initialEnd?: string | null;
  usualTerms?: number[];
  initialRate?: string;
  amount?: number;
}) {
  const [startDate, setStartDate] = useState(initialStart);
  const [endDate, setEndDate] = useState<string | null>(initialEnd);
  const [rateText, setRateText] = useState(initialRate);
  return (
    <DepositFields
      usualTerms={usualTerms}
      amount={amount}
      startDate={startDate}
      onStartDate={setStartDate}
      endDate={endDate}
      onEndDate={setEndDate}
      rateText={rateText}
      onRateText={setRateText}
      error={null}
    />
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 11, 10, 0, 0));
  setLang('en', false);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('subtractMonthsExact', () => {
  it('returns a start date whose forward clamped term hits the exact end date', () => {
    expect(subtractMonthsExact('2027-03-11', 3)).toBe('2026-12-11');
    expect(subtractMonthsExact('2027-06-11', 6)).toBe('2026-12-11');
    expect(subtractMonthsExact('2027-12-11', 12)).toBe('2026-12-11');

    const backFromFeb = subtractMonthsExact('2027-02-28', 3);
    expect(backFromFeb).not.toBeNull();
    expect(addMonthsClamped(backFromFeb!, 3)).toBe('2027-02-28');

    const backFromLeapFeb = subtractMonthsExact('2024-02-29', 3);
    expect(backFromLeapFeb).not.toBeNull();
    expect(addMonthsClamped(backFromLeapFeb!, 3)).toBe('2024-02-29');

    expect(subtractMonthsExact('2024-03-29', 1)).toBe('2024-02-29');
  });

  it('returns null when no start date maps to that end date', () => {
    expect(subtractMonthsExact('2027-03-29', 1)).toBeNull();
    expect(subtractMonthsExact('2027-03-31', 1)).toBeNull();
    expect(subtractMonthsExact('2024-03-30', 1)).toBeNull();
  });
});

describe('DepositFields picker interaction', () => {
  it('opens the native calendar when clicking the overlay covering each value, or pressing Enter/Space', async () => {
    const user = userEvent.setup();
    render(<ControlledDepositFields usualTerms={[1, 3, 6]} initialEnd="2027-03-11" />);

    const startInput = screen.getByTestId('deposit-start-date-input') as HTMLInputElement;
    const endInput = screen.getByTestId('deposit-end-date-input') as HTMLInputElement;
    const startShow = vi.fn();
    const endShow = vi.fn();
    startInput.showPicker = startShow;
    endInput.showPicker = endShow;

    // Clicking the overlay (which covers the visible button in the browser) opens the picker.
    await user.click(startInput);
    expect(startShow).toHaveBeenCalledTimes(1);
    await user.click(endInput);
    expect(endShow).toHaveBeenCalledTimes(1);

    // Keyboard Enter and Space on the focusable buttons also open the picker.
    const startBtn = screen.getByTestId('deposit-start-date');
    startBtn.focus();
    await user.keyboard('{Enter}');
    expect(startShow).toHaveBeenCalledTimes(2);
    await user.keyboard(' ');
    expect(startShow).toHaveBeenCalledTimes(3);

    const endBtn = screen.getByTestId('deposit-end-date');
    endBtn.focus();
    await user.keyboard('{Enter}');
    expect(endShow).toHaveBeenCalledTimes(2);
    await user.keyboard(' ');
    expect(endShow).toHaveBeenCalledTimes(3);

    // Visible focus ring class on the trigger wrapper and change affordance chevron inside buttons.
    expect(startBtn.parentElement?.className).toContain('has-[button:focus-visible]:ring-2');
    expect(startBtn.querySelector('svg')).not.toBeNull();
    expect(endBtn.parentElement?.className).toContain('has-[button:focus-visible]:ring-2');
    expect(endBtn.querySelector('svg')).not.toBeNull();
  });
});

describe('DepositFields date linking', () => {
  it('offers longer terms and keeps them apart from each other', async () => {
    const user = userEvent.setup();
    render(<ControlledDepositFields />);
    const endInput = screen.getByTestId('deposit-end-date-input');

    for (const [months, end] of [
      [12, '2027-12-11'],
      [13, '2028-01-11'],
      [18, '2028-06-11'],
      [24, '2028-12-11'],
      [36, '2029-12-11'],
    ] as const) {
      await user.click(screen.getByTestId('deposit-term-select'));
      await user.click(await screen.findByRole('option', { name: months + ' months' }));
      expect(endInput).toHaveValue(end);
      expect(screen.getByTestId('deposit-term-select')).toHaveTextContent(months + ' months');
      await user.click(screen.getByTestId('deposit-term-select'));
      expect(screen.getAllByRole('option', { selected: true })).toEqual([
        screen.getByRole('option', { name: months + ' months' }),
      ]);
      await user.keyboard('{Escape}');
    }
  });

  it('keeps the selected term when moving either start or end date, and removes min on end while linked', async () => {
    const user = userEvent.setup();
    render(<ControlledDepositFields usualTerms={[1, 3, 6]} />);

    const startInput = screen.getByTestId('deposit-start-date-input');
    const endInput = screen.getByTestId('deposit-end-date-input');
    const chip3 = screen.getByTestId('deposit-term-3');

    expect(endInput).toHaveAttribute('min', '2026-12-12');
    await user.click(chip3);
    expect(chip3).toHaveAttribute('aria-pressed', 'true');
    expect(endInput).toHaveValue('2027-03-11');
    expect(endInput).not.toHaveAttribute('min');

    // Moving start moves end forward/back by 3 months.
    fireEvent.change(startInput, { target: { value: '2026-10-01' } });
    expect(startInput).toHaveValue('2026-10-01');
    expect(endInput).toHaveValue('2027-01-01');
    expect(chip3).toHaveAttribute('aria-pressed', 'true');

    // Moving end to an earlier date moves start back by 3 months (even before previous start).
    fireEvent.change(endInput, { target: { value: '2026-12-11' } });
    expect(endInput).toHaveValue('2026-12-11');
    expect(startInput).toHaveValue('2026-09-11');
    expect(chip3).toHaveAttribute('aria-pressed', 'true');
    // Already ended case follows the new end date.
    expect(screen.getByTestId('deposit-summary-title')).toHaveTextContent('Already ended');
    expect(screen.getByTestId('deposit-summary-title')).toHaveTextContent('11/12/2026');
  });

  it('clamps start to today when moving end would require a future start, and keeps a newly matching chip', async () => {
    const user = userEvent.setup();
    render(<ControlledDepositFields usualTerms={[1, 3, 6]} />);

    const startInput = screen.getByTestId('deposit-start-date-input');
    const endInput = screen.getByTestId('deposit-end-date-input');
    const chip3 = screen.getByTestId('deposit-term-3');
    const chip6 = screen.getByTestId('deposit-term-6');

    await user.click(chip3);
    // Needs start 2026-12-20 > today (2026-12-11) -> start becomes today, end stays, no chip selected.
    fireEvent.change(endInput, { target: { value: '2027-03-20' } });
    expect(startInput).toHaveValue('2026-12-11');
    expect(endInput).toHaveValue('2027-03-20');
    expect(chip3).toHaveAttribute('aria-pressed', 'false');

    // Re-pick 3 months, then pick 2027-06-11 -> start clamps to today, and 6 months matches!
    await user.click(chip3);
    fireEvent.change(endInput, { target: { value: '2027-06-11' } });
    expect(startInput).toHaveValue('2026-12-11');
    expect(endInput).toHaveValue('2027-06-11');
    expect(chip3).toHaveAttribute('aria-pressed', 'false');
    expect(chip6).toHaveAttribute('aria-pressed', 'true');
  });

  it('tapping the selected chip unselects it while keeping both dates; dates then move independently and re-light when matching', async () => {
    const user = userEvent.setup();
    render(<ControlledDepositFields usualTerms={[1, 3, 6]} />);

    const startInput = screen.getByTestId('deposit-start-date-input');
    const endInput = screen.getByTestId('deposit-end-date-input');
    const chip3 = screen.getByTestId('deposit-term-3');
    const chip6 = screen.getByTestId('deposit-term-6');

    await user.click(chip3);
    expect(endInput).toHaveValue('2027-03-11');
    expect(chip3).toHaveAttribute('aria-pressed', 'true');

    // Tap again to unselect while keeping both dates.
    await user.click(chip3);
    expect(chip3).toHaveAttribute('aria-pressed', 'false');
    expect(startInput).toHaveValue('2026-12-11');
    expect(endInput).toHaveValue('2027-03-11');

    // Changing start now leaves end alone.
    fireEvent.change(startInput, { target: { value: '2026-12-01' } });
    expect(startInput).toHaveValue('2026-12-01');
    expect(endInput).toHaveValue('2027-03-11');
    expect(chip3).toHaveAttribute('aria-pressed', 'false');

    // Changing end to match 6 months from 2026-12-01 lights up chip 6.
    fireEvent.change(endInput, { target: { value: '2027-06-01' } });
    expect(chip6).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps end after start by shifting end by the previous number of days when unlinked start catches up', () => {
    render(<ControlledDepositFields usualTerms={[1, 3, 6]} initialStart="2026-12-01" initialEnd="2026-12-06" />);

    const startInput = screen.getByTestId('deposit-start-date-input');
    const endInput = screen.getByTestId('deposit-end-date-input');

    // Previous length is 5 days; moving start to 2026-12-06 (== end) moves end to 2026-12-11.
    fireEvent.change(startInput, { target: { value: '2026-12-06' } });
    expect(startInput).toHaveValue('2026-12-06');
    expect(endInput).toHaveValue('2026-12-11');
  });

  it('handles month-end, leap year, and impossible reverse dates without altering the picked date', async () => {
    const user = userEvent.setup();
    render(<ControlledDepositFields usualTerms={[1, 3, 6]} initialStart="2026-11-30" />);

    const startInput = screen.getByTestId('deposit-start-date-input');
    const endInput = screen.getByTestId('deposit-end-date-input');
    const chip1 = screen.getByTestId('deposit-term-1');
    const chip3 = screen.getByTestId('deposit-term-3');

    // 30 Nov 2026 + 3 months -> 28 Feb 2027.
    await user.click(chip3);
    expect(endInput).toHaveValue('2027-02-28');

    // Leap year: 29 Feb 2024 with 3 months -> start whose +3m equals 2024-02-29.
    fireEvent.change(endInput, { target: { value: '2024-02-29' } });
    expect(endInput).toHaveValue('2024-02-29');
    expect(addMonthsClamped((startInput as HTMLInputElement).value, 3)).toBe('2024-02-29');
    expect(chip3).toHaveAttribute('aria-pressed', 'true');

    // 30 Nov 2023 + 3 months -> 29 Feb 2024.
    fireEvent.change(startInput, { target: { value: '2023-11-30' } });
    expect(endInput).toHaveValue('2024-02-29');

    // Impossible reverse: 29 Mar 2027 with 1 month selected -> keeps end & start, unselects chip 1.
    await user.click(chip1);
    const startBefore = (startInput as HTMLInputElement).value;
    fireEvent.change(endInput, { target: { value: '2027-03-29' } });
    expect(endInput).toHaveValue('2027-03-29');
    expect(startInput).toHaveValue(startBefore);
    expect(chip1).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps deposit already-ended and impossible-reverse behavior when start would otherwise match another chip', async () => {
    vi.setSystemTime(new Date(2026, 11, 30, 10, 0, 0));
    const user = userEvent.setup();
    render(<ControlledDepositFields usualTerms={[1, 3, 6]} initialStart="2026-12-29" initialEnd="2027-01-29" />);

    const startInput = screen.getByTestId('deposit-start-date-input');
    const endInput = screen.getByTestId('deposit-end-date-input');
    const chip1 = screen.getByTestId('deposit-term-1');
    const chip3 = screen.getByTestId('deposit-term-3');

    expect(chip1).toHaveAttribute('aria-pressed', 'true');
    // 2027-03-29 has no start date with +1m, even though 2026-12-29 + 3m === 2027-03-29.
    fireEvent.change(endInput, { target: { value: '2027-03-29' } });
    expect(startInput).toHaveValue('2026-12-29');
    expect(endInput).toHaveValue('2027-03-29');
    expect(chip1).toHaveAttribute('aria-pressed', 'false');
    expect(chip3).toHaveAttribute('aria-pressed', 'false');
    void user;
  });
});

describe('deposit term menu', () => {
  it.each([
    ['en', 'Term', 'Choose a term', 'Other number of months…', 'By end date', 'Term (months)', 'Enter 1 to 120 months.'],
    ['vi', 'Kỳ hạn', 'Chọn kỳ hạn', 'Số tháng khác…', 'Theo ngày đáo hạn', 'Kỳ hạn (tháng)', 'Nhập từ 1 đến 120 tháng.'],
  ] as const)('offers presets, custom months and independent dates in %s', async (lang, label, pick, custom, byDate, field, bad) => {
    setLang(lang, false);
    const user = userEvent.setup();
    render(<ControlledDepositFields />);
    const select = screen.getByRole('combobox', { name: label });
    expect(select).toHaveTextContent(pick);
    expect(select).toHaveClass('min-h-11', 'w-fit');
    expect(screen.queryAllByTestId(/^deposit-term-\d+$/)).toHaveLength(0);
    const month = (n: number) => n + (lang === 'vi' ? ' tháng' : n === 1 ? ' month' : ' months');
    await user.click(select);
    expect(screen.getAllByRole('option').map(el => el.textContent)).toEqual([
      ...[1, 3, 6, 12, 13, 18, 24, 36].map(month), custom, byDate,
    ]);
    await user.click(screen.getByRole('option', { name: custom }));
    const input = screen.getByLabelText(field);
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveClass('min-h-11', 'text-base');
    const end = screen.getByTestId('deposit-end-date-input');
    await user.keyboard('12');
    expect(end).toHaveValue('2027-12-11');
    expect(select).toHaveTextContent(month(12));
    expect(input).toHaveFocus();
    for (const value of ['0', '-1', '1.5', '121', 'abc']) {
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveAccessibleDescription(bad);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(end).toHaveValue('2027-12-11');
    }
    await user.clear(input);
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(end).toHaveValue('2027-12-11');
    await user.keyboard('120');
    expect(end).toHaveValue('2036-12-11');
    await user.clear(input);
    await user.keyboard('9');
    expect(select).toHaveTextContent(month(9));
    const start = screen.getByTestId('deposit-start-date-input');
    fireEvent.change(start, { target: { value: '2026-01-31' } });
    expect(end).toHaveValue('2026-10-31');
    fireEvent.change(end, { target: { value: '2026-12-01' } });
    expect(start).toHaveValue('2026-03-01');
    await user.click(select);
    expect(screen.getAllByRole('option').map(el => el.textContent)).toEqual([
      ...[1, 3, 6, 9, 12, 13, 18, 24, 36].map(month), custom, byDate,
    ]);
    await user.click(screen.getByRole('option', { name: byDate }));
    expect(input).not.toBeInTheDocument();
    expect(select).toHaveTextContent(byDate);
    expect(start).toHaveValue('2026-03-01');
    expect(end).toHaveValue('2026-12-01');
    fireEvent.change(start, { target: { value: '2026-03-02' } });
    expect(end).toHaveValue('2026-12-01');
    expect(select).toHaveTextContent(byDate);
  });

  it('shows at most three quick choices, including custom terms, and closes the field on selection', async () => {
    const user = userEvent.setup();
    render(<ControlledDepositFields usualTerms={[9, 1, 3, 6]} />);
    const buttons = screen.getAllByTestId(/^deposit-term-\d+$/);
    expect(buttons.map(el => el.textContent)).toEqual(['9 months', '1 month', '3 months']);
    expect(buttons[0]).toHaveClass('min-h-11');
    await user.click(screen.getByTestId('deposit-term-select'));
    await user.click(screen.getByRole('option', { name: 'Other number of months…' }));
    await user.click(screen.getByTestId('deposit-term-9'));
    expect(screen.queryByLabelText('Term (months)')).toBeNull();
    expect(screen.getByTestId('deposit-term-select')).toHaveTextContent('9 months');
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
  });
});
