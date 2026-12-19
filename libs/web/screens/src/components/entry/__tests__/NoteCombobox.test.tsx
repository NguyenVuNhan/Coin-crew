import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { NoteSuggestion } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { NoteCombobox, type NoteComboboxProps } from '../NoteCombobox';

const SUGGESTIONS: NoteSuggestion[] = [
  { note: 'Phở bò', uses: 5, categoryId: 'cat-food' },
  { note: 'Cà phê sáng', uses: 3, categoryId: null },
];

const categoryInfo: NoteComboboxProps['categoryInfo'] = (id) =>
  id === 'cat-food' ? { icon: 'utensils', label: 'Ăn uống' } : null;

function renderCombobox(overrides: Partial<NoteComboboxProps> = {}) {
  const onChange = vi.fn();
  const onPick = vi.fn();
  render(
    <NoteCombobox
      id="note-field"
      value=""
      onChange={onChange}
      placeholder="Ghi chú"
      suggestions={SUGGESTIONS}
      heading="Hay dùng"
      categoryInfo={categoryInfo}
      onPick={onPick}
      {...overrides}
    />,
  );
  return { onChange, onPick };
}

beforeEach(() => {
  setLang('vi', false);
});

describe('NoteCombobox', () => {
  it('opens on focus when there are suggestions, showing heading and rows', () => {
    renderCombobox();
    const input = screen.getByTestId('entry-note-input');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(input).toHaveAttribute('aria-expanded', 'false');

    fireEvent.focus(input);

    expect(input).toHaveAttribute('aria-expanded', 'true');
    const listbox = screen.getByRole('listbox', { name: 'Hay dùng' });
    expect(listbox).toBeInTheDocument();
    expect(listbox).toHaveTextContent('Hay dùng');
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent('Phở bò');
    expect(options[0]).toHaveTextContent('5 lần · Ăn uống');
    expect(options[1]).toHaveTextContent('Cà phê sáng');
    expect(options[1]).toHaveTextContent('3 lần');
  });

  it('does not open when there are no suggestions', () => {
    renderCombobox({ suggestions: [] });
    const input = screen.getByTestId('entry-note-input');

    fireEvent.focus(input);

    expect(screen.queryByRole('listbox')).toBeNull();
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on Escape and picks the first option on ArrowDown + Enter', () => {
    const { onPick } = renderCombobox();
    const input = screen.getByTestId('entry-note-input');

    fireEvent.focus(input);
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();

    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', options[0]?.id);

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(SUGGESTIONS[0]);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('calls onPick with that suggestion on pointer-down', () => {
    const { onPick } = renderCombobox();
    const input = screen.getByTestId('entry-note-input');

    fireEvent.focus(input);
    const options = screen.getAllByRole('option');
    fireEvent.pointerDown(options[1]!);

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(SUGGESTIONS[1]);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
