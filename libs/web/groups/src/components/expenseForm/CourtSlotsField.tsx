import type { Dispatch, JSX, SetStateAction } from 'react';
import type { SportCourtSlot } from '@cc/core';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../../copy';
import { formatTimeRange, parseStartAndDuration } from '../../lib/courtTime';

export interface CourtSlotsFieldProps {
  courtSlots: SportCourtSlot[];
  recentStartTimes: string[];
  setCourtSlots: Dispatch<SetStateAction<SportCourtSlot[]>>;
}

/** The courts booked and when, with quick start times and lengths. */
export function CourtSlotsField({ courtSlots, recentStartTimes, setCourtSlots }: CourtSlotsFieldProps): JSX.Element {
  const t = useT();
  return (
    <div className="fsl-field flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="fsl-field-label text-sm font-medium text-foreground">{t('sport.courtSlotsLabel')}</span>
        {courtSlots.length > 0 && (
          <span className="text-xs font-semibold text-primary">
            {t('sport.courtCount', { count: courtSlots.length })}
          </span>
        )}
      </div>

      {courtSlots.map((slot, idx) => {
        const parsed = parseStartAndDuration(slot.timeRange);
        const currentStart = parsed?.startTime ?? (recentStartTimes[0] || '18:00');
        const currentDuration = parsed?.durationHours ?? 2;
        const formattedRange = formatTimeRange(currentStart, currentDuration);

        const handleUpdateSlot = (newStart: string, newDuration: number) => {
          const updatedRange = formatTimeRange(newStart, newDuration);
          setCourtSlots((rows) =>
            rows.map((r, i) => (i === idx ? { ...r, timeRange: updatedRange } : r)),
          );
        };

        return (
          <div key={idx} className="flex flex-col gap-2 p-3 rounded-xl border border-border bg-background">
            <div className="flex items-center justify-between gap-2">
              <Input
                type="text"
                className="fsl-input max-w-[140px]"
                placeholder={t('sport.courtNamePlaceholder')}
                aria-label={t('sport.courtNameIndex', { index: idx + 1 })}
                maxLength={40}
                value={slot.courtName}
                onChange={(e) => {
                  const val = e.target.value;
                  setCourtSlots((rows) =>
                    rows.map((r, i) => (i === idx ? { ...r, courtName: val } : r)),
                  );
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                }}
              />
              <button
                type="button"
                className="inline-flex items-center justify-center size-11 shrink-0 rounded-full bg-transparent p-0 text-muted-foreground hover:text-foreground transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                aria-label={t('sport.removeCourtIndex', { index: idx + 1 })}
                onClick={() => setCourtSlots((rows) => rows.filter((_, i) => i !== idx))}
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>{t('sport.startTimeLabel')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Input
                  type="time"
                  className="fsl-input w-[110px] text-center font-semibold"
                  value={currentStart}
                  aria-label={t('sport.timeRangeIndex', { index: idx + 1 })}
                  onChange={(e) => {
                    if (e.target.value) {
                      handleUpdateSlot(e.target.value, currentDuration);
                    }
                  }}
                />
                {recentStartTimes.map((time) => {
                  const isSelected = currentStart === time;
                  return (
                    <button
                      key={time}
                      type="button"
                      className={cn(
                        'inline-flex items-center justify-center min-h-11 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                        isSelected
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card text-foreground border-border hover:bg-muted',
                      )}
                      onClick={() => handleUpdateSlot(time, currentDuration)}
                    >
                      {time}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                <span>{t('sport.durationLabel')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[1, 1.5, 2, 2.5, 3].map((dur) => {
                  const isSelected = Math.abs(currentDuration - dur) < 0.01;
                  const durLabel = `${dur}h`;
                  return (
                    <button
                      key={dur}
                      type="button"
                      className={cn(
                        'inline-flex items-center justify-center min-h-11 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                        isSelected
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-card text-foreground border-border hover:bg-muted',
                      )}
                      onClick={() => handleUpdateSlot(currentStart, dur)}
                    >
                      {durLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="text-xs text-muted-foreground pt-0.5">
              {t('sport.calculatedRange', { range: formattedRange })}
            </div>
          </div>
        );
      })}

      <div>
        <button
          type="button"
          className="fsl-sport-add-btn self-start inline-flex items-center justify-center min-h-11 px-3 py-2 rounded-xl border border-dashed border-border bg-transparent text-sm font-semibold text-primary hover:bg-muted transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
          onClick={() => {
            setCourtSlots((rows) => {
              const lastRow = rows[rows.length - 1];
              let nextTime = '';
              if (lastRow && lastRow.timeRange.trim()) {
                nextTime = lastRow.timeRange.trim();
              } else {
                const defaultStart = recentStartTimes[0] || '18:00';
                nextTime = formatTimeRange(defaultStart, 2);
              }
              return [
                ...rows,
                { courtName: t('sport.defaultCourtName', { index: rows.length + 1 }), timeRange: nextTime },
              ];
            });
          }}
        >
          {t('sport.addCourtSlot')}
        </button>
      </div>
    </div>
  );
}
