import { useMemo, useState, type JSX } from 'react';
import { Link } from 'react-router';
import {
  daysUntil,
  formatMoney,
  eventDayIndex,
  eventState,
  type CurrencyCode,
  type EventView,
} from '@cc/core';
import { todayLocal } from '@cc/web-util/localDate';
import { useT } from '@cc/web-i18n';
import { useBudgetsProgress } from '@cc/web-data-access/budgets';
import { useEvents, useEventSummary } from '@cc/web-data-access/events';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';
import { BudgetBar } from '@cc/web-shared/components/BudgetBar';
import { StopEventModal } from './StopEventModal';
import { budgetUsedPercent } from './eventMath';

type FeaturedEvents =
  | { kind: 'many'; events: EventView[] }
  | { kind: 'one'; event: EventView; state: 'on' | 'upcoming' }
  | null;

function pickFeaturedEvents(events: EventView[], today: string): FeaturedEvents {
  const running: EventView[] = [];
  let nearestUpcoming: EventView | null = null;

  for (const item of events) {
    const state = eventState(item, today);
    if (state === 'on') {
      running.push(item);
    } else if (state === 'upcoming') {
      if (!nearestUpcoming || item.start < nearestUpcoming.start) {
        nearestUpcoming = item;
      }
    }
  }

  if (running.length > 1) {
    running.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
    return { kind: 'many', events: running };
  }
  if (running.length === 1) {
    return { kind: 'one', event: running[0]!, state: 'on' };
  }
  if (nearestUpcoming) {
    return { kind: 'one', event: nearestUpcoming, state: 'upcoming' };
  }
  return null;
}

/**
 * Event row inside Sổ chi tiêu's top list (after Báo cáo).
 * Shows the active event(s) (with day index and optional budget bar for a single running event,
 * or a combined count + names link to the list when several are running), the nearest upcoming
 * event (with days left and lead-up spending), or the idle Events link.
 */
export function BookEventRow(): JSX.Element {
  const t = useT();
  const today = todayLocal();
  const eventsQuery = useEvents();
  const events = eventsQuery.data?.events ?? [];

  const featured = useMemo(() => pickFeaturedEvents(events, today), [events, today]);
  const singleFeatured = featured?.kind === 'one' ? featured : null;
  const activeId = singleFeatured?.event.id ?? '';
  const { event: resolvedEvent, summary, progress } = useEventSummary(activeId);

  const activeEvent = singleFeatured && resolvedEvent ? resolvedEvent : null;
  const activeState = activeEvent && singleFeatured ? singleFeatured.state : null;
  const canStop = Boolean(activeEvent && activeState === 'on');

  const [confirmStopOpen, setConfirmStopOpen] = useState(false);

  const hasBudget = Boolean(activeEvent?.budgetId);
  const budgetsProgress = useBudgetsProgress({ enabled: hasBudget });
  const budgetCurrency: CurrencyCode = useMemo(() => {
    if (!activeEvent?.budgetId) return 'VND';
    const def = budgetsProgress.defs.find((b) => b.id === activeEvent.budgetId);
    return def?.currency ?? 'VND';
  }, [activeEvent?.budgetId, budgetsProgress.defs]);

  const href = activeEvent
    ? `/events/${encodeURIComponent(activeEvent.id)}`
    : '/events';

  let titleText = t('events.bookIdle');
  let subtitleNode: JSX.Element | null = null;

  if (featured?.kind === 'many') {
    titleText = t('events.bookOnMany', {
      n: featured.events.length,
    });
    subtitleNode = (
      <span
        data-testid="book-event-subtitle"
        className="text-xs text-muted-foreground leading-snug truncate"
      >
        {featured.events.map((ev) => ev.name).join(', ')}
      </span>
    );
  } else if (activeEvent && activeState === 'on') {
    titleText = t('events.bookOn', { name: activeEvent.name });
    const dayInfo = eventDayIndex(activeEvent, today);
    if (dayInfo) {
      const dayText =
        dayInfo.of !== null
          ? t('events.bookDayOf', { day: dayInfo.day, of: dayInfo.of })
          : t('events.bookDayOpen', { day: dayInfo.day });
      subtitleNode = (
        <span
          data-testid="book-event-subtitle"
          className="text-xs text-muted-foreground leading-snug tabular-nums"
        >
          {dayText}
        </span>
      );
    }
  } else if (activeEvent && activeState === 'upcoming') {
    titleText = t('events.bookUpcoming', { name: activeEvent.name });
    const daysLeftText = t('events.bookDaysLeft', { n: daysUntil(activeEvent, today) });
    const firstCurrency = summary?.currencies[0];
    const leadupAmount = firstCurrency?.byDay.find((d) => d.date === 'leadup')?.amount ?? 0;
    const leadText =
      firstCurrency && leadupAmount > 0
        ? t('events.bookLeadSpent', {
            amount: formatMoney(leadupAmount, firstCurrency.currency),
          })
        : null;
    subtitleNode = (
      <span
        data-testid="book-event-subtitle"
        className="text-xs text-muted-foreground leading-snug truncate tabular-nums flex items-center gap-1.5"
      >
        <span>{daysLeftText}</span>
        {leadText && (
          <>
            <span aria-hidden="true">·</span>
            <span className="truncate">{leadText}</span>
          </>
        )}
      </span>
    );
  } else {
    subtitleNode = (
      <span
        data-testid="book-event-subtitle"
        className="text-xs text-muted-foreground leading-snug"
      >
        {t('events.bookIdleHint')}
      </span>
    );
  }

  const showBar = activeState === 'on' && activeEvent?.budgetId !== null && progress !== null;
  const usedPct = showBar ? budgetUsedPercent(progress) : 0;
  const todayPct = showBar && progress ? Math.round(progress.elapsed * 100) : undefined;
  const isOver = Boolean(showBar && progress && progress.spent > progress.limit);

  return (
    <div className="flex items-center">
      <Link
        to={href}
        data-testid="book-event-row"
        className="fsl-book__event-row flex-1 min-w-0 flex flex-col gap-2 min-h-14 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
      >
        <div className="flex items-center gap-3 w-full">
          <span
            aria-hidden="true"
            className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
          >
            <Icon name="calendar" size={18} />
          </span>
          <div className="flex-1 flex flex-col min-w-0">
            <span
              data-testid="book-event-title"
              className="text-sm font-semibold text-foreground leading-snug"
            >
              {titleText}
            </span>
            {subtitleNode}
          </div>
          {!canStop && <Icon name="chevronRight" className="text-muted-foreground shrink-0" />}
        </div>

        {showBar && progress && (
          <div className="flex flex-col gap-1.5 pl-12">
            <BudgetBar state={progress.state} used={usedPct} today={todayPct} />
            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
              <span className={cn(isOver ? 'text-danger font-medium' : 'text-muted-foreground')}>
                {isOver
                  ? `${formatMoney(Math.abs(progress.left), budgetCurrency)} ${t('budgets.overLabel')}`
                  : `${formatMoney(progress.left, budgetCurrency)} ${t('budgets.left')}`}
              </span>
              <span className="text-muted-foreground">
                {`${formatMoney(progress.spent, budgetCurrency)} / ${formatMoney(progress.limit, budgetCurrency)}`}
              </span>
            </div>
          </div>
        )}
      </Link>

      {canStop && activeEvent && (
        <div className="flex items-center self-stretch border-l border-border pl-3 pr-3 ml-1 shrink-0">
          <Button
            type="button"
            variant="secondary"
            data-testid="book-event-stop"
            aria-label={`${t('events.stop')} ${activeEvent.name}`}
            onClick={() => setConfirmStopOpen(true)}
            className="min-h-11 shrink-0 rounded-full px-4 text-xs"
          >
            {t('events.stop')}
          </Button>
          <StopEventModal
            open={confirmStopOpen}
            event={activeEvent}
            onClose={() => setConfirmStopOpen(false)}
          />
        </div>
      )}
    </div>
  );
}
