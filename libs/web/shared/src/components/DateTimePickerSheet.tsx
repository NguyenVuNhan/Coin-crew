import { useId, useRef, useState } from 'react';
import { addDaysUtc } from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { Button } from '@cc/web-ui/components/Button';
import { MonthCalendar } from '@cc/web-ui/components/MonthCalendar';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@cc/web-ui/components/ui/toggle-group';
import { todayLocal } from '@cc/web-util/localDate';
import { finishTime, typeTime } from '@cc/web-util/timeInput';
import { formatEntryDayLabel } from './entryDateLabels';

type Value = { date: string; time: string | null };
type Draft = Value & { timeAuto: boolean };

export interface DateTimePickerSheetProps {
  value: Value;
  timeAuto: boolean;
  showTime?: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
  onChange(next: Draft): void;
}

function clock(date: Date) {
  return date.toTimeString().slice(0, 5);
}

const chipClass = 'h-11 rounded-full bg-muted px-2 font-semibold transition-none data-[state=on]:bg-primary data-[state=on]:text-primary-foreground sm:px-3';

export function DateTimePickerSheet({
  value, timeAuto, showTime = true, open, onOpenChange, onChange,
}: DateTimePickerSheetProps) {
  const t = useT();
  const [lang] = useLang();
  const initialFocusRef = useRef<HTMLElement>(null);
  const id = useId();
  const [opened, setOpened] = useState(() => open ? new Date() : null);
  const [draft, setDraft] = useState<Draft>({ ...value, timeAuto });
  const [typing, setTyping] = useState<string | null>(null);

  // Reset only on opening. Keep Sheet mounted for its close animation and focus return.
  if (open && !opened) {
    setOpened(new Date());
    setDraft({ ...value, timeAuto });
    setTyping(null);
  } else if (!open && opened) {
    setOpened(null);
  }

  const now = new Date();
  const today = todayLocal(opened ?? now);
  const isToday = draft.date === today;
  const typed = typing ? finishTime(typing) : null;
  const next: Draft = typed ? { ...draft, time: typed, timeAuto: false } : draft;
  const days = [
    { date: today, label: t('entryDate.today') },
    { date: addDaysUtc(today, -1), label: t('entryDate.yesterday') },
    { date: addDaysUtc(today, -2), label: t('entryDate.twoDaysAgo') },
  ];

  function chooseDay(date: string) {
    setTyping(null);
    setDraft({
      ...next, date,
      time: showTime && next.timeAuto && date !== next.date
        ? date === today ? clock(new Date()) : null
        : next.time,
    });
  }

  function relative(hours: number, current: Date): Draft {
    const instant = new Date(current.getTime() - hours * 3_600_000);
    return { date: hours ? todayLocal(instant) : today, time: clock(instant), timeAuto: hours === 0 };
  }

  const choices: { label: string; result: Draft; hours?: number }[] = [];
  if (!isToday || (!timeAuto && value.time === null)) {
    choices.push({ label: t('entryDate.noTime'), result: { date: draft.date, time: null, timeAuto: !isToday } });
  }
  if (isToday) {
    [t('entryDate.now'), t('entryDate.oneHourAgo'), t('entryDate.twoHoursAgo')].forEach((label, hours) => {
      choices.push({ label, hours, result: relative(hours, now) });
    });
  } else {
    for (const [label, time] of [
      [t('entryDate.morning'), '08:00'], [t('entryDate.noon'), '12:00'],
      [t('entryDate.afternoon'), '16:00'], [t('entryDate.evening'), '19:00'],
    ] as const) {
      choices.push({ label: label + ' ' + time, result: { date: draft.date, time, timeAuto: false } });
    }
  }
  const selected = choices.find(({ result }) => result.date === next.date && result.time === next.time);
  const summary = [t('entryDate.done'), formatEntryDayLabel(next.date, t, opened ?? now), showTime && next.time]
    .filter(Boolean).join(' · ');

  function done() {
    if (next.date !== value.date || next.time !== value.time || next.timeAuto !== timeAuto) onChange(next);
    onOpenChange(false);
  }

  return (
    <Sheet open={open} onClose={() => onOpenChange(false)} initialFocusRef={initialFocusRef}
      title={showTime ? t('entryDate.title') : t('personalEntry.date')}
      footer={<Button block onClick={done}>{summary}</Button>}>
      <div className="flex flex-col gap-2">
        <ToggleGroup type="single" value={draft.date} aria-label={t('personalEntry.date')} className="flex-wrap">
          {days.map(({ label, date }) => (
            <ToggleGroupItem key={date} value={date} className={chipClass} onClick={() => chooseDay(date)}>
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="max-[372px]:-mx-4 max-sm:-my-2">
          <MonthCalendar value={draft.date} today={today} lang={lang} onChange={chooseDay}
            initialFocusRef={initialFocusRef}
            labels={{
              previousMonth: t('entryDate.previousMonth'), nextMonth: t('entryDate.nextMonth'),
              previousYear: t('entryDate.previousYear'), nextYear: t('entryDate.nextYear'),
            }} />
        </div>
        {showTime && (
          <>
            <div className="flex items-center justify-between border-t pt-1 sm:pt-2">
              <Label htmlFor={id} className="font-semibold">{t('entryDate.time')}</Label>
              <span id={id + '-hint'} className="sr-only">{t('entryDate.timeHint')}</span>
              <Input id={id} aria-describedby={id + '-hint'} type="text" inputMode="numeric" autoComplete="off"
                className="w-28 text-center text-xl font-semibold tabular-nums sm:h-12"
                placeholder="––:––" value={typing ?? draft.time ?? ''}
                onFocus={e => e.currentTarget.select()}
                onChange={e => setTyping(typeTime(e.target.value))}
                onBlur={() => { setDraft(next); setTyping(null); }}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.blur();
                  }
                }} />
            </div>
            <ToggleGroup type="single" value={selected?.label ?? ''} aria-label={t('entryDate.time')} className="flex-wrap">
              {choices.map(({ label, result, hours }) => (
                <ToggleGroupItem key={label} value={label} className={chipClass}
                  onClick={() => {
                    setTyping(null);
                    setDraft(hours === undefined ? result : relative(hours, new Date()));
                  }}>
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {draft.date > today && (
              <p role="status" className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
                {t('entryDate.future')}
              </p>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
