import { useContext, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { QueryClientContext } from '@tanstack/react-query';
import {
  filterReportTags,
  formatMoney,
  type CurrencyCode,
  type EventView,
  type ReportData,
  type ReportPeriodWindow,
  type ReportQuery,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useEvents } from '@cc/web-data-access/events';
import { todayLocal } from '@cc/web-util/localDate';
import { Icon } from '@cc/web-ui/components/icons';
import { Card } from '@cc/web-ui/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cc/web-ui/components/ui/tabs';
import { Input } from '@cc/web-ui/components/ui/input';
import { Button } from '@cc/web-ui/components/ui/button';
import { cn } from '@cc/web-ui/lib/utils';
import { buildTagReportUrl, buildTransactionsTagUrl } from './reportUrl';
import { formatEventShortDates } from '@cc/web-shared/lib/eventDates';

export interface TagBarsCardProps {
  tags: ReportData['tags'];
  period: ReportPeriodWindow;
  query: ReportQuery;
  currency: CurrencyCode;
  approximate: boolean;
  firstDates?: Record<string, string>;
  events?: EventView[];
}

function TagBarsCardWithEvents(props: TagBarsCardProps) {
  const eventsQuery = useEvents();
  return <TagBarsCardContent {...props} events={eventsQuery.data?.events} />;
}

export function TagBarsCard(props: TagBarsCardProps) {
  const queryClient = useContext(QueryClientContext);
  if (props.events !== undefined || !queryClient) {
    return <TagBarsCardContent {...props} />;
  }
  return <TagBarsCardWithEvents {...props} />;
}

function TagBarsCardContent({
  tags,
  period,
  query,
  currency,
  approximate,
  firstDates,
  events,
}: TagBarsCardProps) {
  const t = useT();
  const today = todayLocal();
  const currentYear = Number(today.slice(0, 4));

  const eventByTagId = useMemo(() => {
    const map = new Map<string, EventView>();
    for (const ev of events ?? []) {
      if (ev.tagId) {
        map.set(ev.tagId, ev);
      }
    }
    return map;
  }, [events]);

  const expenseTags = tags?.expense ?? [];
  const incomeTags = tags?.income ?? [];
  const hasMultiTagOverlap = Boolean(tags?.hasMultiTagOverlap);

  const [side, setSide] = useState<'expense' | 'income'>(() => {
    if (expenseTags.length === 0 && incomeTags.length > 0) return 'income';
    return 'expense';
  });
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState('');

  const activeList = side === 'expense' ? expenseTags : incomeTags;
  const filtered = filterReportTags(activeList, search);
  const visible = search.trim() || expanded ? filtered : filtered.slice(0, 5);
  const maxAmount = Math.max(1, ...filtered.map((item) => item.amount));
  const approxPrefix = approximate ? '≈ ' : '';

  const panelContent = (
    <>
      {activeList.length > 6 && (
        <div className="pt-1">
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('reports.tagsSearchPlaceholder')}
            aria-label={t('reports.tagsSearchPlaceholder')}
            className="text-base min-h-11"
          />
        </div>
      )}

      {activeList.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">
          {t('reports.noTagsData')}
        </p>
      ) : visible.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">
          {t('reports.tagsNoSearchMatch')}
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {visible.map((item) => {
            const ev = eventByTagId.get(item.tagId);
            const reportHref = ev
              ? `/events/${encodeURIComponent(ev.id)}`
              : buildTagReportUrl(item.tagId, firstDates?.[item.tagId] ?? period.from, today);
            const reportLabel = t('reports.tagReportAria', { tag: ev ? ev.name : item.name });

            return (
              <div key={item.tagId} className="flex items-center gap-1">
                <Link
                  to={buildTransactionsTagUrl(item.tagId, period, query)}
                  className="block flex-1 min-w-0 min-h-11 py-1.5 px-2 rounded-lg hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors motion-reduce:transition-none"
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    {ev ? (
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Icon
                          name="calendar"
                          size={14}
                          className="text-muted-foreground shrink-0"
                        />
                        <span className="font-semibold text-sm truncate">{ev.name}</span>
                        <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                          {`· ${formatEventShortDates(ev.start, ev.end, currentYear)}`}
                        </span>
                      </span>
                    ) : (
                      <span className="font-semibold text-sm truncate">#{item.name}</span>
                    )}
                    <span className="tabular-nums text-sm font-medium shrink-0">
                      {approxPrefix}
                      {formatMoney(item.amount, currency)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      style={{
                        width: `${Math.max(4, Math.round((item.amount / maxAmount) * 100))}%`,
                      }}
                      className={cn(
                        'h-full rounded-full transition-all motion-reduce:transition-none',
                        side === 'expense' ? 'bg-danger' : 'bg-success',
                      )}
                    />
                  </div>
                  <span className="block mt-1 text-xs tabular-nums text-muted-foreground">
                    {t('reports.tagsEntryCount', { count: String(item.entryCount) })} · {item.percent}%
                  </span>
                </Link>
                <Link
                  to={reportHref}
                  aria-label={reportLabel}
                  title={reportLabel}
                  data-testid="tag-report-link"
                  className="inline-flex items-center justify-center min-h-11 min-w-11 shrink-0 rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors motion-reduce:transition-none"
                >
                  <Icon name="pie-chart" size={16} />
                </Link>
              </div>
            );
          })}
        </div>
      )}

      {!search.trim() && filtered.length > 5 && (
        <Button
          type="button"
          variant="outline"
          className="w-full min-h-11 rounded-full mt-1"
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded
            ? t('reports.tagsCollapse')
            : t('reports.tagsShowAll', { count: String(filtered.length) })}
        </Button>
      )}

      {hasMultiTagOverlap && (
        <p className="text-xs text-muted-foreground mt-1">
          {t('reports.tagsMultiOverlapNote')}
        </p>
      )}
    </>
  );

  return (
    <Card className="p-4 rounded-xl bg-card border border-border shadow-none ring-0 flex flex-col gap-3 w-full text-card-foreground">
      <Tabs
        value={side}
        onValueChange={(v) => {
          setSide(v as 'expense' | 'income');
          setExpanded(false);
          setSearch('');
        }}
        className="flex flex-col gap-3 w-full"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-heading text-base font-semibold text-foreground">
            {t('reports.tagsTitle')}
          </h3>
          <TabsList className="group-data-horizontal/tabs:h-auto min-h-11 p-1">
            <TabsTrigger value="expense" className="min-h-11 min-w-11 px-3">
              {t('reports.tabExpense')}
            </TabsTrigger>
            <TabsTrigger value="income" className="min-h-11 min-w-11 px-3">
              {t('reports.tabIncome')}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="expense"
          forceMount
          hidden={side !== 'expense'}
          className="flex flex-col gap-3"
        >
          {side === 'expense' && panelContent}
        </TabsContent>
        <TabsContent
          value="income"
          forceMount
          hidden={side !== 'income'}
          className="flex flex-col gap-3"
        >
          {side === 'income' && panelContent}
        </TabsContent>
      </Tabs>
    </Card>
  );
}
