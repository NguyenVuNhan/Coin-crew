import { useId, useState, type JSX, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { foldNote, type NoteSuggestion } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { cn } from '@cc/web-ui/lib/utils';
import { categoryIconName } from '@cc/web-shared/lib/categoryIcon';

export interface NoteComboboxProps {
  id: string;
  value: string;
  onChange(next: string): void;
  placeholder: string;
  suggestions: readonly NoteSuggestion[];
  heading: string;
  /** Icon name + label of a category id, or null. */
  categoryInfo(id: string | null): { icon: string; label: string } | null;
  onPick(s: NoteSuggestion): void;
  required?: boolean;
  describedBy?: string;
  /** Marks the field invalid for assistive tech (aria-invalid). */
  invalid?: boolean;
  maxLength?: number;
  testId?: string;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
}

interface FoldedCharSpan {
  char: string;
  start: number;
  end: number;
}

function renderHighlightedNote(note: string, query: string): ReactNode {
  const q = foldNote(query);
  if (!q) return note;

  const spans: FoldedCharSpan[] = [];
  for (let i = 0; i < note.length; ) {
    const cp = note.codePointAt(i);
    if (cp === undefined) break;
    const len = cp > 0xffff ? 2 : 1;
    const ch = note.slice(i, i + len);

    if (/\s/.test(ch)) {
      const prev = spans[spans.length - 1];
      if (prev) {
        if (prev.char === ' ') {
          prev.end = i + len;
        } else {
          spans.push({ char: ' ', start: i, end: i + len });
        }
      }
    } else {
      const foldedChar = ch
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .toLowerCase();

      if (foldedChar.length === 0) {
        const prev = spans[spans.length - 1];
        if (prev && prev.char !== ' ') {
          prev.end = i + len;
        }
      } else if (foldedChar.length === 1) {
        spans.push({ char: foldedChar, start: i, end: i + len });
      } else {
        return note;
      }
    }

    i += len;
  }

  if (spans.length > 0 && spans[spans.length - 1]?.char === ' ') {
    spans.pop();
  }

  const folded = spans.map((s) => s.char).join('');
  if (folded !== foldNote(note)) return note;

  let pos = -1;
  if (folded.startsWith(q)) {
    pos = 0;
  } else {
    const idx = folded.indexOf(' ' + q);
    if (idx !== -1) pos = idx + 1;
  }

  if (pos < 0 || pos + q.length > spans.length) return note;

  const startSpan = spans[pos];
  const endSpan = spans[pos + q.length - 1];
  if (!startSpan || !endSpan) return note;

  return (
    <>
      {note.slice(0, startSpan.start)}
      <span className="font-semibold">{note.slice(startSpan.start, endSpan.end)}</span>
      {note.slice(endSpan.end)}
    </>
  );
}

function isTouchPhone(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches
  );
}

/** On a touch phone, close the keyboard once the note is settled, so the form (and its Save) comes back into view. */
function closeTouchKeyboard(): void {
  if (!isTouchPhone()) return;
  const el = document.activeElement;
  if (el instanceof HTMLElement) el.blur();
}

export function NoteCombobox({
  id,
  value,
  onChange,
  placeholder,
  suggestions,
  heading,
  categoryInfo,
  onPick,
  required,
  describedBy,
  invalid,
  maxLength = 200,
  testId = 'entry-note-input',
  className,
  inputRef,
}: NoteComboboxProps): JSX.Element {
  const t = useT();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const isOpen = open && suggestions.length > 0;
  const effectiveActiveIndex =
    isOpen && activeIndex >= 0 && activeIndex < suggestions.length ? activeIndex : -1;

  const optionId = (index: number) => `${listId}-opt-${index}`;

  const pick = (suggestion: NoteSuggestion) => {
    onPick(suggestion);
    setOpen(false);
    setActiveIndex(-1);
    closeTouchKeyboard();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (suggestions.length === 0) return;
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
      } else {
        setActiveIndex((prev) => (prev < 0 || prev >= suggestions.length - 1 ? 0 : prev + 1));
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      if (suggestions.length === 0) return;
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(suggestions.length - 1);
      } else {
        setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
      }
      return;
    }

    if (e.key === 'Enter' && isOpen && effectiveActiveIndex >= 0) {
      const selected = suggestions[effectiveActiveIndex];
      if (selected) {
        e.preventDefault();
        pick(selected);
      }
      return;
    }

    // A phone keyboard's "done" key: the note is finished, close the keyboard (a word still being composed is not).
    // With a hardware keyboard Enter keeps its usual meaning (it submits the group form).
    if (e.key === 'Enter' && !e.nativeEvent.isComposing && isTouchPhone()) {
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
      closeTouchKeyboard();
      return;
    }

    if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  return (
    <div className="relative flex-1 min-w-0">
      <Input
        ref={inputRef}
        id={id}
        type="text"
        data-testid={testId}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        autoComplete="off"
        enterKeyHint="done"
        role="combobox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        aria-activedescendant={effectiveActiveIndex >= 0 ? optionId(effectiveActiveIndex) : undefined}
        aria-required={required ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          'border-0 shadow-none text-right px-0 focus-visible:ring-0 min-h-11 text-base',
          className,
        )}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => {
          setOpen(true);
          setActiveIndex(-1);
        }}
        onBlur={() => {
          setOpen(false);
          setActiveIndex(-1);
        }}
        onKeyDown={handleKeyDown}
      />
      {isOpen && (
        <div
          id={listId}
          role="listbox"
          aria-label={heading}
          className="absolute right-0 top-full mt-1 w-[min(22rem,calc(100vw-2rem))] z-20 rounded-xl bg-card border border-border shadow-lg overflow-hidden"
        >
          <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground" aria-hidden="true">
            {heading}
          </div>
          {suggestions.map((suggestion, index) => {
            const isActive = index === effectiveActiveIndex;
            const info = categoryInfo(suggestion.categoryId);
            return (
              <div
                key={suggestion.note}
                id={optionId(index)}
                role="option"
                aria-selected={isActive}
                className={cn(
                  'min-h-11 px-3 flex items-center gap-2.5 cursor-pointer',
                  isActive && 'bg-muted',
                )}
                onMouseDown={(e) => {
                  e.preventDefault();
                }}
                onClick={() => {
                  pick(suggestion);
                }}
              >
                {info ? (
                  <span className="size-7 shrink-0 rounded-full bg-secondary text-secondary-foreground flex items-center justify-center">
                    <Icon name={categoryIconName(info.icon)} size={14} />
                  </span>
                ) : (
                  <span className="size-7 shrink-0" aria-hidden="true" />
                )}
                <span className="text-base flex-1 text-left truncate text-foreground">
                  {renderHighlightedNote(suggestion.note, value)}
                </span>
                <span className="text-xs text-muted-foreground shrink-0">
                  {info
                    ? t('entry.noteUses', { n: suggestion.uses, category: info.label })
                    : t('entry.noteUsesOnly', { n: suggestion.uses })}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
