import type { JSX } from 'react';
import { useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  isBookActivity,
  type ActivityFilter,
} from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useMe, usePersonalArea } from '@cc/web-data-access/hooks';
import { useIsWide } from '@cc/web-util/media';
import { homeDetailsHref } from '@cc/web-shared/lib/detailsNav';
import { useLedger } from '@cc/web-data-access/people';
import { useMyActivity } from '@cc/web-data-access/myActivity';
import { activityLine, groupByDay, timeOf } from '@cc/web-util/activityText';
import { Screen } from '@cc/web-shared/components/Screen';
import { AccountMenu } from '@cc/web-shared/components/AccountMenu';
import { FeedbackButton } from '@cc/web-shared/components/FeedbackButton';
import { ActivityFilterChips } from '../components/activity/ActivityFilterChips';
import { BookActivityRow } from '../components/activity/BookActivityRow';
import { Icon } from '@cc/web-ui/components/icons';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { Button } from '@cc/web-ui/components/Button';
import { cn } from '@cc/web-ui/lib/utils';

const VALID_FILTERS = new Set<ActivityFilter>(['all', 'book', 'group', 'mine']);

function parseFilter(raw: string | null): ActivityFilter {
  return raw && VALID_FILTERS.has(raw as ActivityFilter) ? (raw as ActivityFilter) : 'all';
}

function localToday(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function MyActivity(): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const wide = useIsWide();
  const meQuery = useMe();
  const user = meQuery.data?.user;
  const bookOn = usePersonalArea();
  const filter: ActivityFilter = bookOn ? parseFilter(searchParams.get('filter')) : 'all';
  const { ledger } = useLedger({ enabled: Boolean(user) });
  const {
    items,
    isLoading: activityLoading,
    isFetchingNextPage,
    error,
    fetchNextPage,
    refetch,
    hasNextPage,
  } = useMyActivity({
    enabled: Boolean(user),
    filter: bookOn ? filter : undefined,
  });
  // Nothing is fetched before sign-in is known.
  const isLoading = activityLoading || !user;

  // Signed-out visitors go to the start page, as from the main screen.
  useEffect(() => {
    if (meQuery.isSuccess && user === null) navigate('/', { replace: true });
  }, [meQuery.isSuccess, user, navigate]);

  const handleFilterChange = (next: ActivityFilter) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'all') nextParams.delete('filter');
    else nextParams.set('filter', next);
    setSearchParams(nextParams, { replace: true });
  };

  const addHref = ledger ? `/t/${ledger.tripId}/expenses/new` : '/trips';
  const now = new Date();
  const today = localToday(now);
  const groups = groupByDay(items, now);

  return (
    <Screen
      title={t('nav.activity')}
      right={
        <>
          {user && <FeedbackButton signedIn />}
          <AccountMenu />
        </>
      }
      nav={user ? { section: 'activity', addHref } : undefined}
      className="fsl-my-activity"
    >
      <div className={cn('fsl-my-activity flex flex-col gap-4 py-4')}>
        {user && bookOn && (
          <ActivityFilterChips value={filter} onChange={handleFilterChange} />
        )}

        {isLoading && !error && <SkeletonList rows={5} />}

        {error && items.length === 0 && <InlineError error={error} onRetry={refetch} />}

        {!isLoading && !error && items.length === 0 && (
          bookOn && filter === 'book' ? (
            <EmptyState icon="book-open" title={t('activity.book.emptyBook')} action={null} />
          ) : (
            <EmptyState icon="clock" title={t('activity.empty')} action={null} />
          )
        )}

        {!isLoading && items.length > 0 && (
          <>
            {groups.map((group) => (
              <section key={group.label} className={cn('fsl-activity__day flex flex-col gap-2')}>
                <h2 className={cn('fsl-activity__heading m-0 text-sm font-semibold text-muted-foreground')}>
                  {group.label}
                </h2>
                <ul className={cn('fsl-activity__list list-none m-0 p-0 bg-card rounded-xl border border-border divide-y divide-border overflow-hidden')}>
                  {group.items.map((item) => {
                    if (isBookActivity(item)) {
                      return <BookActivityRow key={item.id} item={item} today={today} />;
                    }

                    const expenseId = item.details?.expenseId ? String(item.details.expenseId) : undefined;
                    const paymentId = item.details?.paymentId ? String(item.details.paymentId) : undefined;
                    // Quick-expense lines open on the main screen: in its right column from 1024px, else as the details page.
                    const onHome = item.kind === 'direct' && wide;
                    const href = expenseId
                      ? onHome ? homeDetailsHref('expense', expenseId) : `/t/${item.tripId}/expenses/${expenseId}`
                      : paymentId
                        ? onHome ? homeDetailsHref('payment', paymentId) : `/t/${item.tripId}/payments/${paymentId}`
                        : undefined;

                    const rowContent = (
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-avatar-1 text-avatar-1-fg">
                          <Icon name="users" size={16} />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className={cn('fsl-activity__line text-base font-medium text-foreground [overflow-wrap:anywhere]')}>
                            {activityLine(item, undefined, t, item.names)}
                          </div>
                          <div className={cn('fsl-activity__meta text-sm text-muted-foreground tabular-nums')}>
                            {item.kind === 'direct' ? t('people.quickLedger') : item.tripName} · {timeOf(item.createdAt)}
                            {item.deviceShort ? (
                              <>
                                {' · '}
                                {t('activity.device')}{' '}
                                <code className={cn('fsl-activity__device font-mono text-xs text-muted-foreground')}>
                                  {item.deviceShort}
                                </code>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );

                    return (
                      <li
                        key={item.id}
                        className={cn('fsl-activity__row', !href && 'flex flex-col gap-1 px-4 py-3 min-h-11')}
                      >
                        {href ? (
                          <Link
                            to={href}
                            className="flex min-h-11 items-center gap-3 px-4 py-3 text-foreground no-underline hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none"
                          >
                            {rowContent}
                            <Icon name="chevronRight" size={18} className="shrink-0 text-muted-foreground" />
                          </Link>
                        ) : (
                          rowContent
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}

            {error && <InlineError error={error} onRetry={() => fetchNextPage()} />}

            {hasNextPage && !error && (
              <div className="flex justify-center pt-2">
                <Button
                  variant="ghost"
                  data-testid="activity-load-more"
                  loading={isFetchingNextPage}
                  onClick={() => fetchNextPage()}
                >
                  {t('activity.loadMore')}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Screen>
  );
}
