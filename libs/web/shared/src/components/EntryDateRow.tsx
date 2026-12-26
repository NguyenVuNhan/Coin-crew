import { useState, type JSX, type Ref } from 'react';
import { useT } from '@cc/web-i18n';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { DateTimePickerSheet } from './DateTimePickerSheet';
import { formatEntryDayLabel } from './entryDateLabels';

export { formatEntryDayLabel, formatHeldDayLabel } from './entryDateLabels';

export interface EntryDateRowProps {
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:MM`, or null when there is no time. */
  time: string | null;
  timeAuto?: boolean;
  onChange(next: { date: string; time: string | null; timeAuto: boolean }): void;
  showTime?: boolean;
  /** Injected "now" for tests; defaults to the current time. */
  now?: Date;
}

export function openPicker(el: HTMLInputElement | null): void {
  if (!el) return;
  try {
    if (typeof el.showPicker === 'function') {
      el.showPicker();
      return;
    }
  } catch {
    /* fall through to focus + click */
  }
  el.focus();
  el.click();
}

/**
 * A transparent native input laid over a tap target. iOS Safari opens a date/time picker only
 * when the tap lands on a real, visible-sized input (showPicker()/click() on a hidden one does
 * nothing), so pointer taps go straight to this input. Keyboard and screen-reader users keep the
 * button underneath (this overlay is aria-hidden and out of the tab order).
 */
export function PickerOverlay({
  ref,
  type,
  testId,
  value,
  min,
  max,
  onValue,
}: {
  ref?: Ref<HTMLInputElement>;
  type: 'date' | 'time';
  testId: string;
  value: string;
  min?: string;
  max?: string;
  onValue(next: string): void;
}): JSX.Element {
  return (
    <Input
      ref={ref}
      type={type}
      data-testid={testId}
      aria-hidden="true"
      tabIndex={-1}
      min={min}
      max={max}
      value={value}
      onClick={(e) => {
        // Desktop Chrome only opens the picker from its icon; open it from anywhere on the target.
        try {
          e.currentTarget.showPicker?.();
        } catch {
          /* iOS opens it natively from the tap */
        }
      }}
      onChange={(e) => {
        if (e.target.value) onValue(e.target.value);
      }}
      className="absolute inset-0 h-full w-full min-w-0 cursor-pointer opacity-0 appearance-none border-0 p-0 m-0 text-base shadow-none"
    />
  );
}

export function EntryDateRow({
  date, time, timeAuto = false, onChange, showTime = true, now,
}: EntryDateRowProps): JSX.Element {
  const t = useT();
  const [open, setOpen] = useState(false);
  const day = formatEntryDayLabel(date, t, now);
  const shownTime = showTime && time;

  return (
    <div data-testid="entry-date-row" className="w-full">
      <button
        type="button"
        data-testid="entry-date-value"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('entryDate.rowLabel', {
          value: shownTime ? t('entryDate.rowAria', { day, time: shownTime }) : day,
        })}
        onClick={() => setOpen(true)}
        className="min-h-11 px-4 py-2 w-full flex items-center justify-between gap-3 text-left bg-transparent border-0 cursor-pointer hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="text-sm font-medium text-muted-foreground shrink-0">{t('personalEntry.date')}</span>
        <span className="flex items-center gap-1.5 text-base font-medium text-foreground tabular-nums">
          {shownTime ? `${day} · ${shownTime}` : day}
          <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
        </span>
      </button>
      <DateTimePickerSheet
        value={{ date, time }}
        timeAuto={timeAuto}
        showTime={showTime}
        open={open}
        onOpenChange={setOpen}
        onChange={onChange}
      />
    </div>
  );
}
