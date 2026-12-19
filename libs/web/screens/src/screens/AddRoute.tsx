import { useEffect, useMemo, useRef, type JSX } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useT } from '@cc/web-i18n';
import { useMe, usePersonalArea } from '@cc/web-data-access/hooks';
import { useMyGroups } from '@cc/web-data-access/groups';
import { useLedger } from '@cc/web-data-access/people';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Screen } from '../components/Screen';
import {
  ChoAiPicker,
  type ChoAiDestination,
  type ChoAiGroupOption,
} from '../components/entry/ChoAiPicker';
import { clearLastDestination, readLastDestination } from './entry/lastDestination';

/** Book-off "+" entry point: routes to the last used group/ledger, or asks where to add. */
export function AddRoute(): JSX.Element {
  const t = useT();
  const navigate = useNavigate();
  const bookOn = usePersonalArea();
  const meQuery = useMe();
  const userId = meQuery.data?.user?.id ?? null;

  const shouldLoadDestinations = !bookOn && Boolean(userId);
  const groupsQuery = useMyGroups({ enabled: shouldLoadDestinations });
  const ledgerQuery = useLedger({ enabled: shouldLoadDestinations });

  const pickedRef = useRef(false);

  const activeGroups = useMemo(
    () => (groupsQuery.data?.items ?? []).filter((g) => !g.archived && g.preset !== 'direct'),
    [groupsQuery.data?.items],
  );

  const rememberedTripId = userId ? readLastDestination(userId) : null;
  const isLoading =
    !bookOn &&
    (meQuery.isLoading ||
      (shouldLoadDestinations && (groupsQuery.isLoading || ledgerQuery.isLoading)));

  const rememberedValid =
    !isLoading &&
    rememberedTripId !== null &&
    (rememberedTripId === ledgerQuery.ledger?.tripId ||
      activeGroups.some((g) => g.id === rememberedTripId));

  useEffect(() => {
    if (!bookOn && !isLoading && userId && rememberedTripId !== null && !rememberedValid) {
      clearLastDestination(userId);
    }
  }, [bookOn, isLoading, userId, rememberedTripId, rememberedValid]);

  const pickerGroups = useMemo<ChoAiGroupOption[]>(() => {
    const options: ChoAiGroupOption[] = activeGroups.map((g) => ({
      tripId: g.id,
      name: g.name,
      kindLabel: g.preset === 'sport' ? t('create.presetSport') : t('create.presetTrip'),
      peopleCount: null,
      multiCurrency: false,
    }));
    if (ledgerQuery.ledger?.tripId) {
      options.push({
        tripId: ledgerQuery.ledger.tripId,
        name: t('choAi.quickLedger'),
        kindLabel: t('choAi.onePerson'),
        peopleCount: null,
        multiCurrency: false,
      });
    }
    return options;
  }, [activeGroups, ledgerQuery.ledger?.tripId, t]);

  if (bookOn) {
    return <Navigate to="/entries/new?type=expense" replace />;
  }

  // Signed out: there is nowhere to add yet; the landing page offers sign-in.
  if (!meQuery.isLoading && !userId) {
    return <Navigate to="/trips" replace />;
  }

  if (isLoading) {
    return (
      <Screen title={t('choAi.title')} back="/trips">
        <SkeletonList rows={4} />
      </Screen>
    );
  }

  if (rememberedValid && rememberedTripId) {
    return <Navigate to={`/t/${rememberedTripId}/expenses/new`} replace />;
  }

  // No groups yet: the quick-expense ledger is the only place, so open it without a picker tap.
  if (activeGroups.length === 0 && ledgerQuery.ledger?.tripId) {
    return <Navigate to={`/t/${ledgerQuery.ledger.tripId}/expenses/new`} replace />;
  }

  const handlePick = (next: ChoAiDestination) => {
    if (next.kind === 'group') {
      pickedRef.current = true;
      navigate(`/t/${next.tripId}/expenses/new`, { replace: true });
    }
  };

  const handleOpenChange = (open: boolean) => {
    if (!open && !pickedRef.current) {
      navigate('/trips', { replace: true });
    }
  };

  return (
    <Screen title={t('choAi.title')} back="/trips">
      <ChoAiPicker
        open
        onOpenChange={handleOpenChange}
        value={{ kind: 'me' }}
        onPick={handlePick}
        allowMe={false}
        showTurnOnBook
        groups={pickerGroups}
        people={[]}
      />
    </Screen>
  );
}
