import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { MonthCalendar } from '../MonthCalendar';

function setup(value: string) {
  const onChange = vi.fn();
  render(<MonthCalendar value={value} today="2024-02-29" lang="en" onChange={onChange}
    labels={{ previousMonth: 'Previous month', nextMonth: 'Next month',
      previousYear: 'Previous year', nextYear: 'Next year' }} />);
  return onChange;
}

it.each([
  ['2021-02-01', 4, 28, 0], ['2024-02-01', 5, 29, 3], ['2026-08-01', 6, 31, 5],
] as const)('lays out %s Monday first with blank edges', (value, weeks, days, offset) => {
  setup(value);
  const grid = screen.getByRole('grid');
  expect(within(grid).getAllByRole('columnheader').map(el => el.textContent))
    .toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);
  expect(within(grid).getAllByRole('row')).toHaveLength(weeks + 1);
  expect(grid.querySelectorAll('button')).toHaveLength(days);
  expect(grid.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  expect(screen.getByRole('gridcell', { selected: true }).parentElement?.children[offset]).toHaveTextContent(/^1$/);
  if (days === 29) expect(screen.getByRole('gridcell', { name: 'Thursday, 29 February 2024' }))
    .toHaveAttribute('aria-current', 'date');
});

it('moves focus independently across weeks, months and years, then selects with Enter or Space', async () => {
  const user = userEvent.setup();
  const change = setup('2023-12-31');
  screen.getByRole('gridcell', { selected: true }).focus();
  for (const [key, name] of [
    ['ArrowRight', '1 January 2024'], ['ArrowLeft', '31 December 2023'],
    ['ArrowDown', '7 January 2024'], ['Home', '1 January 2024'], ['End', '7 January 2024'],
    ['ArrowUp', '31 December 2023'], ['PageDown', '31 January 2024'],
    ['PageDown', '29 February 2024'], ['PageUp', '29 January 2024'],
  ] as const) {
    await user.keyboard('{' + key + '}');
    expect(document.activeElement).toHaveAccessibleName(new RegExp(name + '$'));
    expect(screen.getByRole('grid').querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  }
  expect(change).not.toHaveBeenCalled();
  await user.keyboard('{Enter} ');
  expect(change.mock.calls).toEqual([['2024-01-29'], ['2024-01-29']]);
});

it('steps months and chooses another year and month without committing a day', () => {
  const change = setup('2023-12-31');
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  click('Next month');
  expect(screen.getByText('January 2024')).toBeInTheDocument();
  click('Previous month');
  click('December 2023');
  expect(screen.getByRole('button', { name: 'December' })).toHaveFocus();
  click('Previous year');
  expect(screen.getByText('2022')).toBeInTheDocument();
  click('Next year');
  click('Next year');
  click('February');
  expect(screen.getByRole('gridcell', { name: /29 February 2024/ })).toHaveFocus();
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('gridcell', { name: /29 February 2024/ }));
  expect(change).toHaveBeenCalledWith('2024-02-29');
});
