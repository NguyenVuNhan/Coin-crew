import { screen } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';

export async function chooseDepositTerm(user: UserEvent, months: number) {
  await user.click(screen.getByTestId('deposit-term-select'));
  await user.click(await screen.findByRole('option', { name: new RegExp('^' + months + ' (months?|tháng)$') }));
}
