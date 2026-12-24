import { useQuery } from '@tanstack/react-query';
import type { ActivityItem } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useTrip } from '@cc/web-shared/lib/tripBase';
import { apiFetch, type ApiClientError } from '@cc/web-data-access/client';
import { useTripView } from '@cc/web-data-access/hooks';
import { activityLine, groupByDay, timeOf } from '@cc/web-util/activityText';
import { Screen } from '@cc/web-shared/components/Screen';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { cn } from '@cc/web-ui/lib/utils';

export function Activity() {
  const { tripId, href } = useTrip();
  const t = useT();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['activity', tripId],
    queryFn: () => apiFetch<ActivityItem[]>(`/api/trips/${tripId}/activity`, { tripId }),
    enabled: !!tripId,
  });

  const { view, isLoading: viewLoading } = useTripView(tripId ?? '', 0);
  const loading = isLoading || viewLoading;

  return (
    <Screen title={t('activity.title')} back={href('/settings')}>
      <div className={cn('fsl-activity flex flex-col gap-4 py-4')}>
        {loading && !error && <SkeletonList rows={5} />}

        {error && (
          <InlineError error={error as ApiClientError} onRetry={refetch} />
        )}

        {!loading && !error && (!data || data.length === 0) && (
          <EmptyState icon="clock" title={t('activity.empty')} action={null} />
        )}

        {!loading && !error && data && data.length > 0 &&
          groupByDay(data, new Date()).map((group) => (
            <section key={group.label} className={cn('fsl-activity__day flex flex-col gap-2')}>
              <h2 className={cn('fsl-activity__heading m-0 text-sm font-semibold text-muted-foreground')}>{group.label}</h2>
              <ul className={cn('fsl-activity__list list-none m-0 p-0 bg-card rounded-xl border border-border divide-y divide-border overflow-hidden')}>
                {group.items.map((item) => (
                  <li key={item.id} className={cn('fsl-activity__row flex flex-col gap-1 px-4 py-3 min-h-11')}>
                    <div className={cn('fsl-activity__line text-base font-medium text-foreground [overflow-wrap:anywhere]')}>{activityLine(item, view, t)}</div>
                    <div className={cn('fsl-activity__meta text-sm text-muted-foreground tabular-nums')}>
                      {timeOf(item.createdAt)}{item.deviceShort ? <> · {t('activity.device')} <code className={cn('fsl-activity__device font-mono text-xs text-muted-foreground')}>{item.deviceShort}</code></> : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </div>
    </Screen>
  );
}
