import { useEffect, useRef } from 'react';
import { Navigate, Outlet, useLocation, useParams } from 'react-router';
import { GuestGate, guestMayOpen } from '../components/GuestGate';
import { useQuery } from '@tanstack/react-query';
import { isThemeId } from '@cc/core';
import { type LinkResponse } from '@cc/core-groups';
import { useT } from '../copy';
import { apiFetch } from '@cc/web-data-access/client';
import { linkTokens } from '@cc/web-util/linkTokens';
import { TripBaseProvider } from '@cc/web-shared/lib/tripBase';
import { GroupThemeScope } from '../lib/groupTheme';
import { Screen } from '@cc/web-shared/components/Screen';
import { LanguageButton } from '@cc/web-ui/components/LanguageButton';
import { Skeleton } from '@cc/web-ui/components/Skeleton';
import { InlineError } from '@cc/web-ui/components/InlineError';

/**
 * `/j/:token/*`: a guest's or view-only visitor's trip pages. The token in the address says which trip, and goes
 * with every request, so the address opens in any browser (Zalo reopening it in the phone's own one too).
 */
export function Join() {
  const { token } = useParams<{ token?: string }>();
  const location = useLocation();
  const t = useT();
  const initialRouteDone = useRef<string | null>(null);

  const { data, error, refetch, isFetching } = useQuery<LinkResponse>({
    queryKey: ['link', token],
    queryFn: () => apiFetch<LinkResponse>(`/api/links/${token}`),
    enabled: Boolean(token),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (data && token && !isFetching) {
      initialRouteDone.current = token;
    }
  }, [data, token, isFetching]);

  if (error) {
    return (
      <Screen title={t('join.opening')} right={<LanguageButton />}>
        <InlineError error={error} onRetry={refetch} />
      </Screen>
    );
  }

  if (!data || !token) {
    return (
      <Screen title={t('join.opening')} right={<LanguageButton />}>
        <div className="flex flex-col gap-3 py-4">
          <Skeleton height={56} radius="lg" />
          <p className="text-sm text-muted-foreground">
            {t('join.opening')}
          </p>
        </div>
      </Screen>
    );
  }

  // Saved while rendering, not in an effect: the pages below fetch from their own effects, which run before ours,
  // and the API client reads the token from here. Saving the same value again is harmless.
  linkTokens.set(data.tripId, token);

  // Route immediately on the first fresh link response so members and guests skip a redundant `/api/trips/:id` round-trip.
  if (!isFetching && initialRouteDone.current !== token && data.me) {
    const base = `/j/${token}`;
    const restPath = location.pathname.startsWith(base) ? location.pathname.slice(base.length) : '';
    if (data.me.kind === 'member') {
      const oldExpense = /^\/e\/([^/]+)\/?$/.exec(restPath);
      const memberRest = oldExpense?.[1]
        ? `/expenses/${encodeURIComponent(oldExpense[1])}/pay`
        : restPath === '/'
          ? ''
          : restPath;
      return <Navigate to={`/t/${data.tripId}${memberRest}${location.search}`} replace />;
    }
    if (data.me.kind === 'guest' && !guestMayOpen(restPath)) {
      if (data.me.participantId === null) {
        return (
          <Navigate
            to={`${base}/who?next=${encodeURIComponent(location.pathname + location.search)}`}
            replace
          />
        );
      }
      if (!data.archived) {
        return <Navigate to={`${base}/owe${location.search}`} replace />;
      }
    }
  }

  return (
    <TripBaseProvider tripId={data.tripId} token={token}>
      <GroupThemeScope fallbackTheme={isThemeId(data.theme) ? data.theme : null}>
        <GuestGate>
          <Outlet />
        </GuestGate>
      </GroupThemeScope>
    </TripBaseProvider>
  );
}

/** `/j/:token/e/:expenseId`, the address reminders and shared bills use: the expense's page under the link. */
export function OldExpenseLink() {
  const { token, expenseId } = useParams<{ token: string; expenseId: string }>();
  return <Navigate to={`/j/${token}/expenses/${encodeURIComponent(expenseId ?? '')}/pay`} replace />;
}
