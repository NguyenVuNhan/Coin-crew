import { useEffect, useRef, type JSX } from 'react';
import type { EventMatch } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';

export interface EntryEventRowProps {
  match: EventMatch | null;
  on: boolean;
  onToggle(next: boolean): void;
  testId?: string;
}

/**
 * Event tag row shown in the expense entry form when the entry date falls inside
 * an event's active or lead-up range.
 */
export function EntryEventRow({
  match,
  on,
  onToggle,
  testId = 'entry-event-row',
}: EntryEventRowProps): JSX.Element | null {
  const t = useT();
  const removeBtnRef = useRef<HTMLButtonElement | null>(null);
  const addBtnRef = useRef<HTMLButtonElement | null>(null);
  const pendingFocusRef = useRef<'on' | 'off' | null>(null);

  useEffect(() => {
    if (!match) {
      pendingFocusRef.current = null;
      return;
    }
    if (pendingFocusRef.current === 'on' && on) {
      pendingFocusRef.current = null;
      removeBtnRef.current?.focus();
    } else if (pendingFocusRef.current === 'off' && !on) {
      pendingFocusRef.current = null;
      addBtnRef.current?.focus();
    }
  }, [match, on]);

  if (!match) return null;

  const { name } = match.event;

  if (on) {
    return (
      <div
        data-testid={testId}
        className="w-full min-h-11 px-4 py-0 flex items-center justify-between gap-3 bg-card text-foreground"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="size-8 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
          >
            <Icon name="calendar" size={16} />
          </span>
          <span className="text-sm font-semibold text-foreground truncate">
            {t('events.entryOn', { name })}
          </span>
        </span>
        <button
          ref={removeBtnRef}
          type="button"
          aria-label={t('events.entryRemove', { name })}
          onClick={() => {
            pendingFocusRef.current = 'off';
            onToggle(false);
          }}
          className="size-11 -mr-1.5 inline-flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0 cursor-pointer border-0 bg-transparent transition-colors motion-reduce:transition-none"
        >
          <span
            aria-hidden="true"
            className="size-8 rounded-full bg-muted grid place-items-center"
          >
            <Icon name="x" size={16} />
          </span>
        </button>
      </div>
    );
  }

  return (
    <button
      ref={addBtnRef}
      type="button"
      data-testid={testId}
      onClick={() => {
        pendingFocusRef.current = 'on';
        onToggle(true);
      }}
      className="w-full min-h-11 px-4 py-2.5 flex items-center justify-between gap-3 bg-card text-left text-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset border-0 cursor-pointer transition-colors motion-reduce:transition-none"
    >
      <span className="flex items-center gap-2.5 min-w-0">
        <Icon name="calendar" size={18} className="shrink-0" />
        <span className="text-sm font-semibold truncate">
          {t('events.entrySuggest', { name })}
        </span>
      </span>
      <Icon name="plus" size={18} className="shrink-0" />
    </button>
  );
}
