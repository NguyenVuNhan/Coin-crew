import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { NoteSuggestion } from '@cc/core';
import { setLang } from '@cc/web-i18n';
import { NoteCombobox, type NoteComboboxProps } from '../NoteCombobox';

const SUGGESTIONS: NoteSuggestion[] = [
  { note: 'Phở bò', uses: 5, categoryId: 'cat-food' },
  { note: 'Cà phê sáng', uses: 3, categoryId: null },
];

const categoryInfo: NoteComboboxProps['categoryInfo'] = (id) =>
  id === 'cat-food' ? { icon: 'utensils', label: 'Ăn uống' } : null;

function stubCoarsePointer(matches: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)' ? matches : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('NoteCombobox phone keyboard behaviour', () => {
  it('sets enterkeyhint="done" on the input', () => {
    stubCoarsePointer(true);
    renderCombobox();
    expect(screen.getByTestId('entry-note-input')).toHaveAttribute('enterkeyhint', 'done');
  });

  it('on a coarse-pointer device, Enter blurs the input and picking a suggestion calls onPick and blurs it', () => {
    stubCoarsePointer(true);
    const { onPick } = renderCombobox();
    const input = screen.getByTestId('entry-note-input');

    act(() => {
      input.focus();
    });
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(document.activeElement).not.toBe(input);

    act(() => {
      input.focus();
    });
    expect(document.activeElement).toBe(input);

    const options = screen.getAllByRole('option');
    fireEvent.click(options[0]!);

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith(SUGGESTIONS[0]);
    expect(document.activeElement).not.toBe(input);
  });

  it('on a fine-pointer device, Enter leaves focus on the input and is not default-prevented', () => {
    stubCoarsePointer(false);
    renderCombobox();
    const input = screen.getByTestId('entry-note-input');

    act(() => {
      input.focus();
    });
    expect(document.activeElement).toBe(input);

    const notPrevented = fireEvent.keyDown(input, { key: 'Enter' });
    expect(notPrevented).toBe(true);
    expect(document.activeElement).toBe(input);
  });
});
