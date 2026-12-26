import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FormSelect, FormSelectOption } from '../FormSelect';

it('keeps optional empty choices and literal underscores distinct with keyboard selection', async () => {
  const user = userEvent.setup();
  const changed = vi.fn();
  function Field() {
    const [value, setValue] = useState('');
    return (
      <FormSelect aria-label="Wallet" value={value} onValueChange={(next) => { changed(next); setValue(next); }}>
        <FormSelectOption value="">Decide later</FormSelectOption>
        <FormSelectOption value="_">Savings</FormSelectOption>
      </FormSelect>
    );
  }
  render(<Field />);
  const trigger = screen.getByRole('combobox', { name: 'Wallet' });
  expect(trigger).toHaveTextContent('Decide later');
  await user.tab();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(screen.getByRole('option', { name: 'Decide later' })).toHaveFocus());
  await user.keyboard('{End}');
  await waitFor(() => expect(screen.getByRole('option', { name: 'Savings' })).toHaveFocus());
  await user.keyboard('{Enter}');
  expect(changed).toHaveBeenLastCalledWith('_');
  expect(trigger).toHaveTextContent('Savings');
  await waitFor(() => expect(trigger).toHaveFocus());
  await user.keyboard('{Enter}');
  await user.click(screen.getByRole('option', { name: 'Decide later' }));
  expect(changed).toHaveBeenLastCalledWith('');
  expect(trigger).toHaveTextContent('Decide later');
});
