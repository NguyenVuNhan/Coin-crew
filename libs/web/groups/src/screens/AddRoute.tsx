import { useEffect, useMemo, useRef, type JSX } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { recentDirectPeopleIds } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useMe, usePersonalArea, useTripView } from '@cc/web-data-access/hooks';
import { useMyGroups } from '@cc/web-data-access/groups';
import { useLedger } from '@cc/web-data-access/people';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Screen } from '@cc/web-shared/components/Screen';
import {
  ChoAiPicker,
  type ChoAiDestination,
  type ChoAiGroupOption,
  type ChoAiPersonOption,
} from '@cc/web-shared/components/ChoAiPicker';
import { clearLastDestination, readLastDestinationFull } from '@cc/web-shared/lib/lastDestination';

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
  const ledgerTripId = ledgerQuery.ledger?.tripId ?? '';
  const ledgerViewQuery = useTripView(shouldLoadDestinations ? ledgerTripId : '', 0);

  const pickedRef = useRef(false);

  const activeGroups = useMemo(
    () => (groupsQuery.data?.items ?? []).filter((g) => !g.archived && g.preset !== 'direct'),
    [groupsQuery.data?.items],
  );

  const meId = ledgerQuery.ledger?.ownerPid ?? null;
  const activeLedgerPeople = useMemo(
    () => (ledgerViewQuery.view ? ledgerViewQuery.view.people.filter((p) => p.status === 'active') : []),
    [ledgerViewQuery.view],
  );

  const choAiPeople = useMemo<ChoAiPersonOption[]>(() => {
    const view = ledgerViewQuery.view;
    if (!view) return [];
    const chipIds = recentDirectPeopleIds(view, meId ?? '', 4);
    const rank = new Map(chipIds.map((pid, i) => [pid, i]));
    const order = (pid: string) => rank.get(pid) ?? Number.MAX_SAFE_INTEGER;
    return activeLedgerPeople
      .filter((p) => p.id !== meId)
      .sort((a, b) => order(a.id) - order(b.id))
      .slice(0, 6)
      .map((p) => ({ key: p.id, name: p.name, avatarUrl: p.avatarUrl }));
  }, [ledgerViewQuery.view, activeLedgerPeople, meId]);

  const remembered = userId ? readLastDestinationFull(userId) : null;
  const isLoading =
    !bookOn &&
    (meQuery.isLoading ||
      (shouldLoadDestinations &&
        (groupsQuery.isLoading ||
          ledgerQuery.isLoading ||
          (Boolean(ledgerTripId) && ledgerViewQuery.isLoading))));

  const rememberedValid =
    !isLoading &&
    remembered !== null &&
    (remembered.personId !== null
      ? remembered.tripId === ledgerTripId &&
        activeLedgerPeople.some((p) => p.id === remembered.personId && p.id !== meId)
      : remembered.tripId === ledgerTripId ||
        activeGroups.some((g) => g.id === remembered.tripId));

  useEffect(() => {
    if (!bookOn && !isLoading && userId && remembered !== null && !rememberedValid) {
      clearLastDestination(userId);
    }
  }, [bookOn, isLoading, userId, remembered, rememberedValid]);

  const pickerGroups = useMemo<ChoAiGroupOption[]>(() => {
    const options: ChoAiGroupOption[] = activeGroups.map((g) => ({
      tripId: g.id,
      name: g.name,
      kindLabel: g.preset === 'sport' ? t('create.presetSport') : t('create.presetTrip'),
      peopleCount: null,
      multiCurrency: false,
    }));
    if (ledgerTripId) {
      options.push({
        tripId: ledgerTripId,
        name: t('choAi.quickLedger'),
        kindLabel: t('choAi.onePerson'),
        peopleCount: null,
        multiCurrency: false,
      });
    }
    return options;
  }, [activeGroups, ledgerTripId, t]);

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

  if (rememberedValid && remembered) {
    return (
      <Navigate
        to={`/t/${remembered.tripId}/expenses/new`}
        replace
        state={remembered.personId ? { addPerson: remembered.personId } : undefined}
      />
    );
  }

  // No groups and no ledger people yet: the quick-expense ledger is the only place, so open it without a picker tap.
  if (activeGroups.length === 0 && choAiPeople.length === 0 && ledgerTripId) {
    return <Navigate to={`/t/${ledgerTripId}/expenses/new`} replace />;
  }

  const handlePick = (next: ChoAiDestination) => {
    if (next.kind === 'group') {
      pickedRef.current = true;
      navigate(`/t/${next.tripId}/expenses/new`, { replace: true });
      return;
    }
    if (next.kind === 'person' && ledgerTripId) {
      pickedRef.current = true;
      navigate(`/t/${ledgerTripId}/expenses/new`, {
        replace: true,
        state: { addPerson: next.key },
      });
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
        people={choAiPeople}
      />
    </Screen>
  );
}
