import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ChoiceGroup, ChoiceItem } from '../ChoiceGroup';
import { GroupedList } from '../GroupedList';

describe('GroupedList', () => {
  it('has a hairline only when bordered, and no list role unless asked', () => {
    render(
      <>
        <GroupedList data-testid="plain" />
        <GroupedList data-testid="outlined" bordered className="mt-2" />
        <GroupedList data-testid="list" role="list" />
      </>,
    );
    expect(screen.getByTestId('plain')).toHaveClass('rounded-xl', 'bg-card', 'divide-y', 'gap-0');
    expect(screen.getByTestId('plain')).not.toHaveClass('border');
    expect(screen.getByTestId('plain')).not.toHaveAttribute('role');
    expect(screen.getByTestId('outlined')).toHaveClass('border', 'mt-2');
    expect(screen.getByTestId('list')).toHaveAttribute('role', 'list');
  });
});

describe('ChoiceGroup', () => {
  function Picker() {
    const [value, setValue] = useState('a');
    return (
      <ChoiceGroup value={value} onValueChange={setValue} aria-label="Pick">
        <ChoiceItem value="a">A</ChoiceItem>
        <ChoiceItem value="b">B</ChoiceItem>
      </ChoiceGroup>
    );
  }

  it('picks by tap and by arrow key, with one tab stop', async () => {
    const user = userEvent.setup();
    render(<Picker />);
    const [a, b] = screen.getAllByRole('radio');
    expect(a).toBeChecked();
    await user.click(b!);
    expect(b).toBeChecked();
    expect(a).not.toBeChecked();
    // Radix moves focus on the next tick and picks while the key is still down.
    await user.keyboard('{ArrowLeft>}');
    await waitFor(() => expect(a).toBeChecked());
    await user.keyboard('{/ArrowLeft}');
    expect(a).toHaveFocus();
    await user.tab();
    expect(b).not.toHaveFocus();
  });
});
