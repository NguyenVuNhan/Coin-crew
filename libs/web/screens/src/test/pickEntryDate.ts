import { fireEvent, screen } from '@testing-library/react';

// These forms open on the current date, which can be outside the fixture month.
export function pickEntryDate(date: string, time?: string) {
  fireEvent.click(screen.getByTestId('entry-date-value'));
  const heading = screen.getByRole('grid').getAttribute('aria-label')!;
  const [, month, year] = /^Tháng (\d+), (\d+)$/.exec(heading)!;
  const target = new Date(date);
  const offset = (target.getUTCFullYear() - Number(year)) * 12 + target.getUTCMonth() + 1 - Number(month);
  for (let i = 0; i < Math.abs(offset); i++) {
    fireEvent.click(screen.getByRole('button', { name: offset < 0 ? 'Tháng trước' : 'Tháng sau' }));
  }
  const name = target.toLocaleDateString('vi-VN', { dateStyle: 'full', timeZone: 'UTC' });
  fireEvent.click(screen.getByRole('gridcell', { name }));
  if (time) fireEvent.change(screen.getByRole('textbox', { name: 'Giờ' }), { target: { value: time } });
  fireEvent.click(screen.getByRole('button', { name: /^Xong/ }));
}
