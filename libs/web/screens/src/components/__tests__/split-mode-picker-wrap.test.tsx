import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { setLang } from '@cc/web-i18n';
import { SplitModePicker } from '../SplitModePicker';

describe('SplitModePicker responsive wrapping', () => {
  it('renders all split options as radios and wraps below sm while staying single-row from sm up', () => {
    setLang('en');
    render(
      <SplitModePicker
        value="equal"
        onChange={vi.fn()}
        showSport
        sportSelected={false}
        onSelectSport={vi.fn()}
      />,
    );

    const group = screen.getByRole('radiogroup', { name: 'Split' });
    expect(group.className).toContain('flex-wrap');
    expect(group.className).toContain('sm:flex-nowrap');
    expect(group.className).toContain('rounded-2xl');
    expect(group.className).toContain('sm:rounded-full');

    const expectedLabels = ['Equally', 'Exact amounts', 'Percent', 'Shares', 'Adjust'];
    const radios = within(group).getAllByRole('radio');
    // Sport comes first, named by its own tab label.
    expect(radios).toHaveLength(expectedLabels.length + 1);

    for (const label of expectedLabels) {
      const radio = within(group).getByRole('radio', { name: label });
      expect(radio.className).toContain('min-h-11');
    }
  });
});
