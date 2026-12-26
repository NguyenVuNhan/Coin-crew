import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { addDaysUtc, daysInMonthUtc, formatYmd, parseYmd, shiftYearMonth } from '@cc/core';
import type { Lang } from '@cc/web-i18n';
import { cn } from '../lib/utils';
import { Button } from './Button';
import { Icon } from './icons';

interface MonthCalendarProps {
  value: string;
  today: string;
  lang: Lang;
  labels: { previousMonth: string; nextMonth: string; previousYear: string; nextYear: string };
  initialFocusRef?: RefObject<HTMLElement | null>;
  onChange(date: string): void;
}

function mondayIndex(date: string) {
  return (new Date(date).getUTCDay() + 6) % 7;
}

function inMonth(year: number, month: number, day: number) {
  return formatYmd(year, month, Math.min(day, daysInMonthUtc(year, month)));
}

export function MonthCalendar({ value, today, lang, labels, initialFocusRef, onChange }: MonthCalendarProps) {
  const [cursor, setCursor] = useState(value);
  const [selection, setSelection] = useState(value);
  const [choosing, setChoosing] = useState(false);
  // A selection from outside the grid (e.g. a shortcut) also brings that day into view.
  if (selection !== value) {
    setSelection(value);
    setCursor(value);
    setChoosing(false);
  }

  const root = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  useLayoutEffect(() => {
    const target = root.current?.querySelector<HTMLElement>(
      choosing ? '[data-cursor-month]' : '[role="gridcell"][tabindex="0"]',
    ) ?? null;
    if (initialFocusRef) initialFocusRef.current = target;
    if (moveFocus.current) {
      target?.focus();
      moveFocus.current = false;
    }
  }, [cursor, choosing, initialFocusRef]);

  const [year, month, day] = parseYmd(cursor);
  const offset = mondayIndex(formatYmd(year, month, 1));
  const count = daysInMonthUtc(year, month);
  const locale = lang === 'vi' ? 'vi-VN' : 'en-GB';
  const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' });
  const monthName = (m: number) => lang === 'vi' ? 'Tháng ' + m
    : new Date(year, m - 1, 1).toLocaleString(locale, { month: 'long' });
  const heading = monthName(month) + (lang === 'vi' ? ', ' : ' ') + year;
  const weekdays = lang === 'vi' ? ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
    : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

  function step(delta: number) {
    return inMonth(...shiftYearMonth(year, month, delta), day);
  }

  function navigate(event: KeyboardEvent, date: string) {
    const weekday = mondayIndex(date);
    const offsets: Record<string, number> = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday, End: 6 - weekday,
    };
    const delta = offsets[event.key];
    let next: string;
    if (delta !== undefined) next = addDaysUtc(date, delta);
    else if (event.key === 'PageUp' || event.key === 'PageDown') next = step(event.key === 'PageUp' ? -1 : 1);
    else return; // The native button handles Enter and Space.
    event.preventDefault();
    if (next !== cursor) {
      moveFocus.current = true;
      setCursor(next);
    }
  }

  return (
    <div ref={root} className="tabular-nums">
      <div className="flex items-center justify-between">
        <Button variant="ghost" className="size-11 p-0"
          aria-label={choosing ? labels.previousYear : labels.previousMonth}
          onClick={() => setCursor(step(choosing ? -12 : -1))}>
          <Icon name="chevronLeft" />
        </Button>
        <div aria-live="polite" aria-atomic="true">
          {choosing ? <span className="font-semibold">{year}</span> : (
            <Button variant="ghost" onClick={() => { moveFocus.current = true; setChoosing(true); }}>
              {heading}<Icon name="chevronDown" size={16} />
            </Button>
          )}
        </div>
        <Button variant="ghost" className="size-11 p-0"
          aria-label={choosing ? labels.nextYear : labels.nextMonth}
          onClick={() => setCursor(step(choosing ? 12 : 1))}>
          <Icon name="chevronRight" />
        </Button>
      </div>
      {choosing ? (
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: 12 }, (_, i) => (
            <Button key={i} className="px-1" data-cursor-month={month === i + 1 || undefined}
              variant={value.startsWith(formatYmd(year, i + 1, 1).slice(0, 7)) ? 'primary' : 'ghost'}
              onClick={() => {
                moveFocus.current = true;
                setCursor(inMonth(year, i + 1, day));
                setChoosing(false);
              }}>
              {monthName(i + 1)}
            </Button>
          ))}
        </div>
      ) : (
        <div role="grid" aria-label={heading}>
          <div role="row" className="grid h-6 grid-cols-7 text-center text-xs text-muted-foreground">
            {weekdays.map(label => <span role="columnheader" key={label}>{label}</span>)}
          </div>
          {Array.from({ length: Math.ceil((count + offset) / 7) }, (_, week) => (
            <div role="row" key={week} className="grid grid-cols-7 justify-items-center">
              {weekdays.map((label, i) => {
                const n = week * 7 + i + 1 - offset;
                if (n < 1 || n > count) return <span key={label} role="gridcell" aria-disabled="true" />;
                const date = formatYmd(year, month, n);
                return (
                  <Button key={date} role="gridcell" aria-label={fullDate.format(new Date(date))}
                    aria-selected={date === value} aria-current={date === today ? 'date' : undefined}
                    tabIndex={date === cursor ? 0 : -1}
                    variant={date === value ? 'primary' : 'ghost'}
                    className={cn('h-11 w-full max-w-11 p-0 font-medium', date === today && 'ring-1 ring-primary ring-inset')}
                    onKeyDown={event => navigate(event, date)}
                    onClick={() => { setCursor(date); onChange(date); }}>
                    {n}
                  </Button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
