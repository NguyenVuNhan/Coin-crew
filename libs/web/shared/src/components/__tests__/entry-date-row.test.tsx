import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import { EntryDateRow } from '../EntryDateRow';

// Tuesday 17 Nov 2026, 08:20 local.
const NOW = new Date(2026, 10, 17, 8, 20);

function setup(date: string, time: string | null, lang: 'vi' | 'en' = 'vi', showTime = true) {
  setLang(lang, false);
  const onChange = vi.fn();
  render(<EntryDateRow date={date} time={time} onChange={onChange} showTime={showTime} now={NOW} />);
  return onChange;
}

beforeEach(() => setLang('vi', false));

describe('EntryDateRow formatting', () => {
  it('reads Hôm nay with 24h time in Vietnamese', () => {
    setup('2026-11-17', '08:20');
    expect(screen.getByTestId('entry-date-row')).toHaveTextContent('Hôm nay · 08:20');
  });

  it('reads Hôm qua', () => {
    setup('2026-11-16', '20:05');
    expect(screen.getByTestId('entry-date-row')).toHaveTextContent('Hôm qua · 20:05');
  });

  it('reads weekday + d/M for other days, no year in the current year', () => {
    setup('2026-11-09', '08:20');
    expect(screen.getByTestId('entry-date-row')).toHaveTextContent('Thứ Hai, 9/11 · 08:20');
  });

  it('adds the year only when it is not the current year', () => {
    setup('2025-11-16', '08:20');
    expect(screen.getByTestId('entry-date-row')).toHaveTextContent('Chủ Nhật, 16/11/2025 · 08:20');
  });

  it('reads English today', () => {
    setup('2026-11-17', '08:20', 'en');
    expect(screen.getByTestId('entry-date-row')).toHaveTextContent('Today · 08:20');
  });

  it('reads English yesterday', () => {
    setup('2026-11-16', '08:20', 'en');
    expect(screen.getByTestId('entry-date-row')).toHaveTextContent('Yesterday · 08:20');
  });

  it('reads English weekday day month', () => {
    setup('2026-11-09', '08:20', 'en');
    expect(screen.getByTestId('entry-date-row')).toHaveTextContent('Mon 9 Nov · 08:20');
  });

  it('English adds the year in another year', () => {
    setup('2025-11-16', '08:20', 'en');
    expect(screen.getByTestId('entry-date-row')).toHaveTextContent('Sun 16 Nov 2025 · 08:20');
  });

  it('has no time part when showTime is false', () => {
    setup('2026-11-17', '08:20', 'vi', false);
    expect(screen.getByTestId('entry-date-row')).not.toHaveTextContent('08:20');
    expect(screen.queryByRole('button', { name: 'Đổi giờ' })).toBeNull();
    fireEvent.click(screen.getByTestId('entry-date-value'));
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('has no time part when time is null', () => {
    setup('2026-11-17', null);
    expect(screen.getByTestId('entry-date-row')).not.toHaveTextContent('·');
  });
});

describe('EntryDateRow behaviour', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => { vi.useRealTimers(); });

  const open = () => fireEvent.click(screen.getByTestId('entry-date-value'));
  const done = () => fireEvent.click(screen.getByRole('button', { name: /^Xong/ }));

  it('has one button for the whole row, including when away from today', () => {
    setup('2026-11-16', '08:20');
    const row = screen.getByRole('button');
    expect(row).toHaveAccessibleName('Ngày: Hôm qua, 08:20');
    expect(row).toHaveAttribute('aria-haspopup', 'dialog');
    open();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it.each([
    ['2026-11-12', 'Hôm qua', '2026-11-16'],
    ['2026-11-16', 'Hôm nay', '2026-11-17'],
  ])('keeps the time when changing %s to %s', (start, chip, date) => {
    const onChange = setup(start, '08:20');
    open();
    fireEvent.click(screen.getByRole('radio', { name: chip }));
    expect(onChange).not.toHaveBeenCalled();
    done();
    expect(onChange).toHaveBeenCalledWith({ date, time: '08:20', timeAuto: false });
  });

  it.each([1, 3, 4])('keeps the time when picking November %i', day => {
    const onChange = setup('2026-11-12', '08:20');
    open();
    fireEvent.click(screen.getByText(String(day), { selector: '[role="gridcell"]' }));
    done();
    expect(onChange).toHaveBeenCalledWith({ date: '2026-11-0' + day, time: '08:20', timeAuto: false });
  });

  it.each(['14:45', '21:05'])('keeps the date when typing %s', time => {
    const onChange = setup('2026-11-12', '08:20');
    open();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: time } });
    done();
    expect(onChange).toHaveBeenCalledWith({ date: '2026-11-12', time, timeAuto: false });
  });

  it('passes automatic time through the picker', () => {
    const onChange = vi.fn();
    render(<EntryDateRow date="2026-11-17" time="08:20" timeAuto onChange={onChange} />);
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'Hôm qua' }));
    done();
    expect(onChange).toHaveBeenCalledWith({ date: '2026-11-16', time: null, timeAuto: true });
  });
});
