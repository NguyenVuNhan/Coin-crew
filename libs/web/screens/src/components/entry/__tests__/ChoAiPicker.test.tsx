import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setLang } from '@cc/web-i18n';
import { renderAt } from '../../../test/render';
import {
  ChoAiPicker,
  type ChoAiGroupOption,
  type ChoAiPersonOption,
  type ChoAiPickerProps,
} from '../ChoAiPicker';

const GROUPS: ChoAiGroupOption[] = [
  { tripId: 't-1', name: 'Đà Lạt', kindLabel: 'Chuyến đi', peopleCount: 5, multiCurrency: false },
  { tripId: 't-2', name: 'Tokyo', kindLabel: 'Chuyến đi', peopleCount: 3, multiCurrency: true },
];

const PEOPLE: ChoAiPersonOption[] = [
  { key: 'p-minh', name: 'Minh', avatarUrl: null },
];

function renderPicker(overrides: Partial<ChoAiPickerProps> = {}) {
  const onOpenChange = vi.fn();
  const onPick = vi.fn();
  renderAt(
    <ChoAiPicker
      open={true}
      onOpenChange={onOpenChange}
      value={{ kind: 'me' }}
      onPick={onPick}
      allowMe={true}
      groups={GROUPS}
      people={PEOPLE}
      {...overrides}
    />,
  );
  return { onOpenChange, onPick };
}

// renderAt renders in English.
beforeEach(() => {
  setLang('en', false);
});

describe('ChoAiPicker', () => {
  it('renders me, groups, and people with selected state', () => {
    renderPicker();

    const me = screen.getByTestId('choai-me');
    expect(me).toHaveAttribute('aria-pressed', 'true');
    expect(me).toHaveTextContent('Just me');
    expect(me).toHaveTextContent('Spending Book');

    const g1 = screen.getByTestId('choai-group-t-1');
    expect(g1).toHaveAttribute('aria-pressed', 'false');
    expect(g1).toHaveTextContent('Đà Lạt');
    expect(g1).toHaveTextContent('Chuyến đi · 5 people');

    const g2 = screen.getByTestId('choai-group-t-2');
    expect(g2).toHaveTextContent('Tokyo');
    expect(g2).toHaveTextContent('Chuyến đi · 3 people · several currencies');

    const p1 = screen.getByTestId('choai-person-p-minh');
    expect(p1).toHaveTextContent('Minh');
    expect(p1).toHaveTextContent('Quick expenses');
  });

  it('hides me when allowMe is false', () => {
    renderPicker({ allowMe: false });
    expect(screen.queryByTestId('choai-me')).toBeNull();
    expect(screen.getByTestId('choai-group-t-1')).toBeInTheDocument();
  });

  it('hides groups when incomeOnly is true', () => {
    renderPicker({ incomeOnly: true });
    expect(screen.queryByTestId('choai-group-t-1')).toBeNull();
    expect(screen.getByTestId('choai-me')).toBeInTheDocument();
    expect(screen.getByTestId('choai-person-p-minh')).toBeInTheDocument();
  });

  it('calls onPick and onOpenChange(false) when picking a group', async () => {
    const { onPick, onOpenChange } = renderPicker();
    await userEvent.click(screen.getByTestId('choai-group-t-2'));

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith({ kind: 'group', tripId: 't-2' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows turn-on-book line when showTurnOnBook is true', () => {
    renderPicker({ allowMe: false, showTurnOnBook: true });
    expect(
      screen.getByText('Want to record your own spending? Turn on the Spending Book in your account.'),
    ).toBeInTheDocument();
  });
});
