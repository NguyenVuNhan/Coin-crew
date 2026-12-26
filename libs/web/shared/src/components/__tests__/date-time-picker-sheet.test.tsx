import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DateTimePickerSheet } from '../DateTimePickerSheet';

const today = '2026-12-26';
const yesterday = '2026-12-25';
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 26, 14, 38));
});
afterEach(() => { vi.useRealTimers(); });

function setup(time: string | null = '14:38', timeAuto = true, date = today, showTime = true) {
  const onChange = vi.fn();
  const onOpenChange = vi.fn();
  const props = { value: { date, time }, timeAuto, showTime, onChange, onOpenChange };
  const { rerender } = render(<DateTimePickerSheet {...props} open />);
  return { onChange, onOpenChange, reopen() {
    rerender(<DateTimePickerSheet {...props} open={false} />);
    rerender(<DateTimePickerSheet {...props} open />);
  } };
}

const box = () => screen.getByRole('textbox', { name: 'Time' });
const chip = (name: string) => screen.getByRole('radio', { name });
const pick = (name: string) => fireEvent.click(chip(name));
const done = () => fireEvent.click(screen.getByRole('button', { name: /^Done/ }));

it('focuses the day, drops automatic time away from today and commits once', async () => {
  const { onChange, onOpenChange } = setup();
  await waitFor(() => expect(screen.getByRole('gridcell', { selected: true })).toHaveFocus());
  expect(chip('Now')).toBeChecked();
  expect(box()).toHaveValue('14:38');
  pick('Yesterday');
  expect(box()).toHaveValue('');
  expect(chip('No time')).toBeChecked();
  expect(onChange).not.toHaveBeenCalled();
  expect(onOpenChange).not.toHaveBeenCalled();
  done();
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ date: yesterday, time: null, timeAuto: true });
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it('returns to the current time and ignores Done without changes', () => {
  const { onChange, onOpenChange } = setup();
  pick('2 days ago');
  pick('Today');
  expect(box()).toHaveValue('14:38');
  done();
  expect(onChange).not.toHaveBeenCalled();
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it('keeps an explicit chip across days and resets to automatic with No time', () => {
  const { onChange } = setup();
  pick('Yesterday');
  pick('Noon 12:00');
  pick('Today');
  expect(box()).toHaveValue('12:00');
  pick('2 days ago');
  expect(chip('Noon 12:00')).toBeChecked();
  pick('No time');
  done();
  expect(onChange).toHaveBeenCalledWith({ date: '2026-12-24', time: null, timeAuto: true });
});

it('keeps an edited time and lets Now restore automatic mode', () => {
  const { onChange } = setup('08:00', false);
  pick('Yesterday');
  expect(chip('Morning 08:00')).toBeChecked();
  pick('Today');
  pick('Now');
  done();
  expect(onChange).toHaveBeenCalledWith({ date: today, time: '14:38', timeAuto: true });
});

it('keeps an edited null even on today and offers No time', () => {
  const { onChange } = setup(null, false, yesterday);
  pick('Today');
  expect(chip('No time')).toBeChecked();
  done();
  expect(onChange).toHaveBeenCalledWith({ date: today, time: null, timeAuto: false });
});

it('counts back across midnight and keeps the choice explicit', () => {
  vi.setSystemTime(new Date(2026, 11, 26, 0, 20));
  const { onChange } = setup('00:20');
  pick('1 hour ago');
  expect(screen.getByText('Done · Yesterday · 23:20')).toBeInTheDocument();
  done();
  expect(onChange).toHaveBeenCalledWith({ date: yesterday, time: '23:20', timeAuto: false });
});

it('freezes today on opening and discards the draft on Escape', async () => {
  const { onChange, onOpenChange, reopen } = setup();
  vi.setSystemTime(new Date(2026, 11, 27, 0, 1));
  pick('Yesterday');
  expect(screen.getByRole('gridcell', { selected: true })).toHaveTextContent('25');
  await userEvent.setup().keyboard('{Escape}');
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(onChange).not.toHaveBeenCalled();
  reopen();
  expect(box()).toHaveValue('14:38');
  expect(chip('Yesterday')).toBeChecked();
});

it.each([true, false])('allows future days and only shows the wallet note with time (%s)', show => {
  const { onChange } = setup(null, false, today, show);
  expect(screen.getByRole('dialog')).toHaveAccessibleName(show ? 'Date and time' : 'Date');
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(screen.getByRole('gridcell', { name: /27 December/ }));
  if (show) expect(screen.getByRole('status')).toHaveTextContent(/wallet balance/);
  else {
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  }
  done();
  expect(onChange).toHaveBeenCalledWith({ date: '2026-12-27', time: null, timeAuto: false });
});

it('selects on focus, confirms typing with Enter, restores empty input and keeps the time', async () => {
  const user = userEvent.setup();
  const { onChange } = setup();
  const input = box();
  expect(input).toHaveAccessibleDescription(/1430/);
  await user.click(input);
  await user.keyboard('930{Enter}');
  expect(input).not.toHaveFocus();
  expect(input).toHaveValue('09:30');
  expect(onChange).not.toHaveBeenCalled();
  await user.clear(input);
  await user.tab();
  expect(input).toHaveValue('09:30');
  pick('Yesterday');
  done();
  expect(onChange).toHaveBeenCalledWith({ date: yesterday, time: '09:30', timeAuto: false });
});

it('matches typed values to chips and finishes partial input on Done', () => {
  const { onChange } = setup(null, true, yesterday);
  fireEvent.change(box(), { target: { value: '12:00' } });
  expect(chip('Noon 12:00')).toBeChecked();
  fireEvent.change(box(), { target: { value: '1' } });
  done();
  expect(onChange).toHaveBeenCalledWith({ date: yesterday, time: '01:00', timeAuto: false });
});
