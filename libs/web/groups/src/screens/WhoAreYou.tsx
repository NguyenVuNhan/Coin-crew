import { useState, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PickerView, Gender } from '@cc/core';
import { normalizeName } from '@cc/core';
import { findSimilarNames } from '@cc/core-groups';
import { useT } from '../copy';
import { useMe } from '@cc/web-data-access/hooks';
import { apiFetch, apiSend, ApiClientError } from '@cc/web-data-access/client';
import { acceptProposal } from '../data/people';
import { formatAgo } from '@cc/web-util/time';
import { isZaloWebView } from '@cc/web-util/zaloEnv';
import { useTrip } from '@cc/web-shared/lib/tripBase';
import { useBack } from '@cc/web-shared/lib/navHistory';
import { Screen } from '@cc/web-shared/components/Screen';
import { LanguageButton } from '@cc/web-ui/components/LanguageButton';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Pill } from '@cc/web-ui/components/Pill';
import { Button } from '@cc/web-ui/components/Button';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { NoAccess } from '../components/NoAccess';
import { Icon } from '@cc/web-ui/components/icons';
import { signInHref } from '@cc/web-shared/components/SignInButtons';
import { LogInRow } from '../components/GuestGate';
import { SignInSheet } from '@cc/web-shared/components/SignInSheet';
import { ClaimSheet } from '../components/ClaimSheet';
import { ZaloSignIn } from '@cc/web-shared/components/ZaloSignIn';
import { browserUrl } from '@cc/web-util/openInBrowser';
import { usePlatform } from '@cc/web-platform';
import { Input } from '@cc/web-ui/components/ui/input';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { cn } from '@cc/web-ui/lib/utils';

const REJOIN = 'rejoin';
const GENDER_OPTIONS: readonly Gender[] = ['M', 'F'];

function pickNextRadioId<T extends string>(ids: readonly T[], currentId: T, key: string): T | null {
  if (ids.length === 0) return null;
  if (key === 'Home') return ids[0] ?? null;
  if (key === 'End') return ids[ids.length - 1] ?? null;
  const delta =
    key === 'ArrowDown' || key === 'ArrowRight'
      ? 1
      : key === 'ArrowUp' || key === 'ArrowLeft'
        ? -1
        : 0;
  if (delta === 0) return null;
  const idx = ids.indexOf(currentId);
  if (idx === -1) return ids[0] ?? null;
  return ids[(idx + delta + ids.length) % ids.length] ?? null;
}

function handleRadioKeyDown<T extends string>(
  e: ReactKeyboardEvent<HTMLButtonElement>,
  ids: readonly T[],
  currentId: T,
  refs: Map<T, HTMLButtonElement | null>,
  onSelect: (id: T) => void,
) {
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    onSelect(currentId);
    return;
  }
  const nextId = pickNextRadioId(ids, currentId, e.key);
  if (nextId === null) return;
  e.preventDefault();
  onSelect(nextId);
  refs.get(nextId)?.focus();
}

function setRadioRef<T extends string>(refs: Map<T, HTMLButtonElement | null>, id: T) {
  return (el: HTMLButtonElement | null) => {
    if (el) refs.set(id, el);
    else refs.delete(id);
  };
}

/** `next` when it is one of this trip's pages under `base` (`/t/<tripId>` or `/j/<token>`), else the trip itself. */
export function safeTripPath(next: string | null, tripId: string, base = `/t/${tripId}`): string {
  const fallback = base;
  if (!next) return fallback;
  if (next !== fallback && !next.startsWith(`${fallback}/`)) return fallback;
  if (next.includes('//') || next.includes('\\')) return fallback;
  for (let i = 0; i < next.length; i++) {
    const code = next.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return fallback;
  }
  return next;
}

function ClaimWaitingWhoStrip({ name }: { name: string }) {
  const t = useT();
  const [showSteps, setShowSteps] = useState(false);
  const currentHref = typeof window !== 'undefined' && window.location ? window.location.href : '';
  const openBrowserHref = browserUrl(currentHref);

  return (
    <div className="rounded-xl bg-warning-soft px-4 py-3 flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm text-foreground">
        <Icon name="clock" size={16} className="shrink-0" />
        <span>{t('claim.waitingWho', { name })}</span>
      </div>
      {openBrowserHref ? (
        <Button
          variant="ghost"
          block
          href={openBrowserHref}
          className="min-h-11 justify-center"
        >
          {t('claim.openBrowser')}
        </Button>
      ) : (
        <>
          <Button
            variant="ghost"
            block
            onClick={() => setShowSteps((s) => !s)}
            className="min-h-11 justify-center"
          >
            {t('claim.openBrowser')}
          </Button>
          {showSteps && (
            <p className="m-0 text-sm text-muted-foreground text-center">
              {t('claim.browserSteps')}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function WhoAreYou() {
  const { tripId, base, href } = useTrip();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const t = useT();

  const expenseId = searchParams.get('expense');
  const isExpenseMode = Boolean(expenseId);

  const me = useMe().data;
  const signedIn = Boolean(me?.user);
  const platform = usePlatform();
  const isZmp = platform.kind === 'zmp';
  const [zaloName, setZaloName] = useState<string | null>(null);

  const target = safeTripPath(searchParams.get('next'), tripId, base);
  const whoReturnTo = `${href('/who')}?next=${encodeURIComponent(target)}`;
  const { goBack } = useBack(target);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nameMatchId, setNameMatchId] = useState<string | null>(null);
  const userTouched = useRef(false);
  const genderGroupRef = useRef<HTMLDivElement | null>(null);
  const personRefs = useRef(new Map<string, HTMLButtonElement | null>());
  const genderRefs = useRef(new Map<Gender, HTMLButtonElement | null>());
  const [signInOpen, setSignInOpen] = useState(false);
  const [claimPerson, setClaimPerson] = useState<{ id: string; name: string } | null>(null);
  const [claimOpen, setClaimOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [actionError, setActionError] = useState<unknown>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [joinStep, setJoinStep] = useState<'none' | 'gender' | 'similar'>('none');
  const [joinGender, setJoinGender] = useState<Gender | null>(null);
  const [similarMatch, setSimilarMatch] = useState<{ id: string; name: string } | null>(null);

  const {
    data: picker,
    error,
    isLoading,
    refetch,
  } = useQuery<PickerView>({
    queryKey: expenseId ? ['picker', tripId, expenseId] : ['picker', tripId],
    queryFn: () =>
      apiFetch<PickerView>(
        expenseId
          ? `/api/trips/${tripId}/people/picker?expense=${encodeURIComponent(expenseId)}`
          : `/api/trips/${tripId}/people/picker`,
        { tripId },
      ),
    enabled: Boolean(tripId),
  });

  const account = picker?.account ?? null;
  const myLeft = picker?.myLeftName ?? null;

  // In Zalo: the Zalo name of a signed-in Zalo user, else the one remembered from the last Zalo sign-in.
  const meZaloName = me?.user?.providers.includes('zalo') ? (me.user.zaloName ?? me.user.name) : null;
  useEffect(() => {
    if (!isZmp) return;
    if (meZaloName) {
      setZaloName(meZaloName);
      return;
    }
    let live = true;
    platform.storage.get('zaloName').then(
      (n) => live && setZaloName(n || null),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [isZmp, platform, meZaloName]);

  // One clear best look-alike among the names not taken by a member, else no suggestion.
  let zaloMatch: { id: string; name: string } | null = null;
  if (isZmp && zaloName && picker && !myLeft && !picker.myPick) {
    const matches = findSimilarNames(zaloName, picker.people.filter((p) => !p.isMember));
    const bestRank = matches[0]?.reason;
    const best = bestRank ? matches.filter((m) => m.reason === bestRank) : [];
    if (best.length === 1) zaloMatch = { id: best[0]!.id, name: best[0]!.name };
  }
  const zaloMatchId = zaloMatch?.id ?? null;

  useEffect(() => {
    // Auto-select only until the user has chosen a row themselves.
    if (userTouched.current) return;
    if (picker) {
      const initial =
        !isExpenseMode && myLeft
          ? REJOIN
          : (picker.myPick ??
            picker.people.find((p) => p.lastUsedHere)?.id ??
            null);
      if (initial) {
        setSelectedId(initial);
        setNameMatchId(null);
      } else if (zaloMatchId) {
        setSelectedId(zaloMatchId);
        setNameMatchId(null);
      } else if (me?.user) {
        const rows = picker.people.filter((p) => !p.isMember);
        const matches = findSimilarNames(me.user.name, rows);
        const bestRank = matches[0]?.reason;
        const bestMatches = bestRank ? matches.filter((m) => m.reason === bestRank) : [];
        if (bestMatches.length === 1) {
          const match = bestMatches[0]!;
          setSelectedId(match.id);
          setNameMatchId(match.id);
        } else {
          setSelectedId(initial);
          setNameMatchId(null);
        }
      } else {
        setSelectedId(initial);
        setNameMatchId(null);
      }
    }
  }, [picker, myLeft, me?.user?.name, zaloMatchId, isExpenseMode]);

  const selectedPerson = picker?.people.find((p) => p.id === selectedId);

  function selectRadio(id: string) {
    userTouched.current = true;
    setSelectedId(id);
    setJoinStep('none');
    setSimilarMatch(null);
  }

  /**
   * A signed-in user saying "Yes, I'm <name>": the claim is sent from here, not handed on in the address, because
   * the group page that used to send it is closed to guests (GuestGate). An admin approves it; when someone has
   * already said this guest is the caller, the tap is the caller's agreement and that proposal goes on instead.
   */
  useEffect(() => {
    if (joinStep === 'gender') {
      genderGroupRef.current?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [joinStep]);

  async function claimMembership(participantId: string) {
    try {
      await apiSend(`/api/trips/${tripId}/membership`, 'POST', { participantId }, tripId);
    } catch (err) {
      const proposalId = err instanceof ApiClientError && err.code === 'PROPOSAL_PENDING' ? err.details.proposalId : null;
      if (typeof proposalId !== 'string') throw err;
      const res = await acceptProposal(proposalId, queryClient);
      if (res.status === 'waiting') {
        await apiSend(`/api/trips/${tripId}/people/pick`, 'POST', { participantId }, tripId);
      }
    }
  }

  async function handlePickPerson(participantId: string, claim = false) {
    if (!tripId) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      if (claim) {
        await claimMembership(participantId);
      } else {
        await apiSend(
          `/api/trips/${tripId}/people/pick`,
          'POST',
          { participantId },
          tripId,
        );
      }
      // Drop the cached "no name yet" view: the trip page would otherwise send us straight back here.
      queryClient.removeQueries({ queryKey: ['trip', tripId] });
      queryClient.removeQueries({ queryKey: ['expense-pay', tripId] });
      if (claim) {
        queryClient.invalidateQueries({ queryKey: ['picker', tripId] });
        queryClient.invalidateQueries({ queryKey: ['me'] });
      }
      if (searchParams.get('next') !== null || claim) {
        navigate(target, { replace: true });
      } else {
        goBack();
      }
    } catch (err) {
      setActionError(err);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handlePickFriend(participantId: string) {
    if (!tripId || !expenseId) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      await apiSend(
        `/api/trips/${tripId}/expenses/${expenseId}/friend`,
        'POST',
        { participantId },
        tripId,
      );
      // The pay screen cached "no row" before the pick: drop it so it asks again.
      queryClient.removeQueries({ queryKey: ['expense-pay', tripId] });
      navigate(target, { replace: true });
    } catch (err) {
      setActionError(err);
    } finally {
      setIsSubmitting(false);
    }
  }

  function renderNameOrFriend(name: string) {
    const fullText = t('who.nameOrFriend', { name });
    const rest = fullText.startsWith(name) ? fullText.slice(name.length) : null;
    const match = rest ? rest.match(/^(\s+(?:hoặc|or)\s+)(.+)$/) : null;
    if (match) {
      return (
        <span>
          {name}
          {match[1]}
          <Icon name="userPlus" size={14} className="inline mr-1 align-[-1px]" />
          {match[2]}
        </span>
      );
    }
    return fullText;
  }

  async function join(body: Record<string, unknown>) {
    if (!tripId) return;
    setActionError(null);
    setIsSubmitting(true);
    try {
      await apiSend(`/api/trips/${tripId}/join`, 'POST', body, tripId);
      queryClient.removeQueries({ queryKey: ['trip', tripId] });
      queryClient.invalidateQueries({ queryKey: ['picker', tripId] });
      queryClient.invalidateQueries({ queryKey: ['me'] });
      const isBillNext = /\/expenses\/[^/]+\/pay$/.test(target.split('?')[0] ?? '');
      navigate(isBillNext ? target : base, { replace: true });
    } catch (err) {
      setActionError(err);
    } finally {
      setIsSubmitting(false);
    }
  }

  function genderBody(): { gender?: Gender } {
    if (account?.needsGender && joinGender) {
      return { gender: joinGender };
    }
    return {};
  }

  async function startJoin() {
    if (!account || !tripId) return;
    setActionError(null);
    setIsSubmitting(true);
    let matches: { id: string; name: string }[] = [];
    try {
      const res = await apiSend<{ matches: { id: string; name: string }[] }>(
        `/api/trips/${tripId}/people/check-name`,
        'POST',
        { name: account.name },
        tripId,
      );
      matches = res.matches ?? [];
    } catch (err) {
      setActionError(err);
      setIsSubmitting(false);
      return;
    }

    const [first] = matches;
    if (first) {
      setSimilarMatch({ id: first.id, name: first.name });
      setJoinStep('similar');
      setIsSubmitting(false);
      return;
    }

    await join(genderBody());
  }

  function onJoinRow() {
    if (!account) return;
    if (account.needsGender && joinGender === null) {
      setJoinStep('gender');
      return;
    }
    void startJoin();
  }

  // A Zalo account already waiting to join someone here came from a payment page: go back to it (locked to that
  // person) instead of asking "Who are you?" again. Zalo's login can hand back to this picker, not the payment.
  const waitingClaim = me?.mergeRequests?.claim;
  if (waitingClaim && waitingClaim.tripId === tripId && searchParams.get('next') !== null && /\/expenses\/[^/]+\/pay$/.test(target.split('?')[0] ?? '')) {
    return <Navigate to={target} replace />;
  }

  if (isLoading) {
    return (
      <Screen title={t('who.title')} right={<LanguageButton />}>
        <p className="fsl-who__subtitle m-0 mb-4 text-sm text-muted-foreground">{t('who.subtitle')}</p>
        <SkeletonList rows={4} />
      </Screen>
    );
  }

  if (error) {
    return (
      <Screen title={t('who.title')} right={<LanguageButton />}>
        {error instanceof ApiClientError && error.code === 'FORBIDDEN' ? (
          <NoAccess returnTo={target} />
        ) : (
          <InlineError error={error} onRetry={() => refetch()} />
        )}
      </Screen>
    );
  }

  // A signed-in member is already someone in this group; picking a name is only for guests (the API refuses it).
  const myRow = picker?.people.find((p) => p.id === picker.myPick);
  if (signedIn && account === null && myRow?.isMember) {
    return <Navigate to={target} replace />;
  }

  const people = picker?.people ?? [];
  const showSearch = people.length > 10;
  const needle = normalizeName(query);
  const visible = showSearch && needle ? people.filter((p) => normalizeName(p.name).includes(needle)) : people;
  const isBlockedMember = (p: PickerView['people'][number]) =>
    p.isMember && (!isExpenseMode || (p.slots ?? 0) < 2);
  const memberPeople = visible.filter(isBlockedMember);
  const selectablePeople = visible.filter((p) => !isBlockedMember(p));
  const showRejoin = !isExpenseMode && myLeft !== null;
  const radioIds = [
    ...(showRejoin ? [REJOIN] : []),
    ...selectablePeople.map((p) => p.id),
  ];
  const activeRadioId = selectedId && radioIds.includes(selectedId) ? selectedId : (radioIds[0] ?? null);
  const activeGenderId: Gender = joinGender ?? 'M';
  const chosen = selectedPerson && selectablePeople.some((p) => p.id === selectedPerson.id) ? selectedPerson : undefined;

  return (
    <Screen
      title={t('who.title')}
      right={<LanguageButton />}
      bottomBar={
        <>
          {actionError ? <InlineError error={actionError} /> : null}
          {joinStep === 'similar' && similarMatch && account ? (
            <>
              <p className="fsl-who__similar m-0 mb-2 text-sm leading-snug text-foreground">
                {t('who.similar', { typed: account.name, name: similarMatch.name })}
              </p>
              <div className="fsl-who__similar-actions flex flex-col gap-2">
                <Button
                  variant="primary"
                  block
                  disabled={isSubmitting}
                  onClick={() => handlePickPerson(similarMatch.id, true)}
                >
                  {t('who.yesIm', { name: similarMatch.name })}
                </Button>
                <Button
                  variant="secondary"
                  block
                  disabled={isSubmitting}
                  onClick={() => join({ confirmNew: true, ...genderBody() })}
                >
                  {t('who.noAddMe')}
                </Button>
              </div>
            </>
          ) : joinStep === 'gender' && account ? (
            <Button
              variant="primary"
              block
              disabled={joinGender === null || isSubmitting}
              onClick={startJoin}
            >
              {t('who.joinButton', { name: account.name })}
            </Button>
          ) : !isExpenseMode && selectedId === REJOIN && myLeft ? (
            <Button
              variant="primary"
              block
              disabled={isSubmitting}
              onClick={() => join({})}
            >
              {t('who.rejoinAs', { name: myLeft.name })}
            </Button>
          ) : (
            <Button
              variant="primary"
              block
              disabled={!chosen || isSubmitting}
              onClick={() => {
                if (!chosen) return;
                if (isExpenseMode && chosen.isMember && (chosen.slots ?? 0) >= 2) {
                  void handlePickFriend(chosen.id);
                } else {
                  void handlePickPerson(chosen.id, Boolean(account) && !isExpenseMode);
                }
              }}
            >
              {chosen
                ? t('who.continueAs', { name: chosen.name })
                : t('common.continue')}
            </Button>
          )}
        </>
      }
    >
      <div className="fsl-who flex flex-col gap-4 py-4">
        {isZmp && !signedIn && <ZaloSignIn />}

        <p className="fsl-who__subtitle m-0 text-sm text-muted-foreground">{t('who.subtitle')}</p>

        <div className="fsl-who__pick-step flex flex-col gap-4">
          {me?.mergeRequests?.claim && (
            <ClaimWaitingWhoStrip name={me.mergeRequests.claim.name} />
          )}

          {showSearch && (
            <>
              <div className="fsl-who__search relative flex items-center">
                <span className="fsl-who__search-icon pointer-events-none absolute left-3 inline-flex text-subtle-foreground" aria-hidden="true">
                  <Icon name="search" size={18} />
                </span>
                <Input
                  type="search"
                  aria-label={t('who.search')}
                  placeholder={t('who.search')}
                  className="fsl-who__search-input pl-10 pr-11 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  autoComplete="off"
                />
                {query !== '' && (
                  <button
                    type="button"
                    className="fsl-who__search-clear absolute right-0 size-11 inline-flex items-center justify-center p-0 border-0 bg-transparent text-muted-foreground rounded-full cursor-pointer hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors motion-reduce:transition-none"
                    aria-label={t('who.clearSearch')}
                    title={t('who.clearSearch')}
                    onClick={() => setQuery('')}
                  >
                    <Icon name="x" size={18} />
                  </button>
                )}
              </div>
              <p className="fsl-who__count m-0 -mt-2 text-sm text-muted-foreground" role="status">
                {t('who.count', { shown: visible.length, total: people.length })}
              </p>
            </>
          )}

          {zaloMatch && (
            <section
              className="fsl-who__zalo-match flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3"
              role="status"
            >
              <p className="fsl-who__zalo-match-text m-0 text-base font-semibold text-foreground">
                {t('who.zaloMatch', { name: zaloMatch.name })}
              </p>
              <Button
                variant="primary"
                block
                disabled={isSubmitting}
                onClick={() => zaloMatch && handlePickPerson(zaloMatch.id, Boolean(account) && !isExpenseMode)}
              >
                {t('who.zaloMatchContinue', { name: zaloMatch.name })}
              </Button>
            </section>
          )}

          {nameMatchId && selectedId === nameMatchId && selectedPerson && (
            <p className="fsl-who__subtitle m-0 text-sm text-muted-foreground" role="status">
              {t('who.nameMatch', { name: selectedPerson.name })}
            </p>
          )}

          {(selectablePeople.length > 0 || showRejoin) && (
            <GroupedList bordered
              role="radiogroup"
              aria-label={t('who.title')}
              className="fsl-who__list"
            >
              {showRejoin && myLeft && (
                <button
                  key="rejoin"
                  ref={setRadioRef(personRefs.current, REJOIN)}
                  type="button"
                  role="radio"
                  aria-checked={selectedId === REJOIN}
                  tabIndex={activeRadioId === REJOIN ? 0 : -1}
                  className={cn(
                    'fsl-who__row fsl-who__row--radio flex items-center gap-3 px-4 py-3 min-h-11 w-full text-left text-foreground transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset border-0',
                    selectedId === REJOIN
                      ? 'fsl-who__row--selected bg-secondary ring-2 ring-inset ring-ring relative z-1'
                      : 'bg-card hover:bg-accent',
                  )}
                  onClick={() => selectRadio(REJOIN)}
                  onKeyDown={(e) => handleRadioKeyDown(e, radioIds, REJOIN, personRefs.current, selectRadio)}
                >
                  <Avatar name={myLeft.name} />
                  <div className="fsl-who__row-info flex flex-1 flex-col gap-1 min-w-0">
                    <div className="fsl-who__row-name truncate text-base font-semibold text-foreground">{myLeft.name}</div>
                    <div className="fsl-who__row-sub text-sm text-muted-foreground">
                      {t('who.rejoinHint')}
                    </div>
                  </div>
                </button>
              )}

              {selectablePeople.map((person) => {
                const hasMultipleSlots = (person.slots ?? 0) >= 2;
                const isSelected = selectedId === person.id;

                return (
                  <button
                    key={person.id}
                    ref={setRadioRef(personRefs.current, person.id)}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={activeRadioId === person.id ? 0 : -1}
                    className={cn(
                      'fsl-who__row fsl-who__row--radio flex items-center gap-3 px-4 py-3 min-h-11 w-full text-left text-foreground transition-colors motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset border-0',
                      isSelected
                        ? 'fsl-who__row--selected bg-secondary ring-2 ring-inset ring-ring relative z-1'
                        : 'bg-card hover:bg-accent',
                    )}
                    onClick={() => selectRadio(person.id)}
                    onKeyDown={(e) => handleRadioKeyDown(e, radioIds, person.id, personRefs.current, selectRadio)}
                  >
                    <Avatar name={person.name} />
                    <div className="fsl-who__row-info flex flex-1 flex-col gap-1 min-w-0">
                      <div className="fsl-who__row-name truncate text-base font-semibold text-foreground">
                        {hasMultipleSlots ? renderNameOrFriend(person.name) : person.name}
                      </div>
                      {hasMultipleSlots && (
                        <div className="fsl-who__row-sub text-sm text-muted-foreground">
                          {t('who.slots', { n: person.slots! })}
                        </div>
                      )}
                      {person.lastUsedHere && !hasMultipleSlots && (
                        <div className="fsl-who__row-sub text-sm text-muted-foreground">
                          {t('who.lastUsedHere')}
                        </div>
                      )}
                      {person.activeElsewhere && !hasMultipleSlots && (
                        <div className="fsl-who__row-sub text-sm text-muted-foreground">
                          {t('who.activeElsewhere', {
                            ago: formatAgo(person.activeElsewhere),
                          })}
                        </div>
                      )}
                    </div>
                    {person.status === 'pending' && (
                      <Pill tone="warning">{t('who.pending')}</Pill>
                    )}
                  </button>
                );
              })}
            </GroupedList>
          )}

          {memberPeople.length > 0 && (
            <GroupedList bordered className="fsl-who__list fsl-who__members">
              {memberPeople.map((person) => {
                if (signedIn) {
                  return (
                    <div
                      key={person.id}
                      aria-disabled="true"
                      className="fsl-who__row fsl-who__row--member fsl-who__row--disabled flex items-center gap-3 px-4 py-3 min-h-11 w-full text-left text-muted-foreground bg-card opacity-75 cursor-default"
                    >
                      <Avatar name={person.name} />
                      <div className="fsl-who__row-info flex flex-1 flex-col gap-1 min-w-0">
                        <div className="fsl-who__row-name truncate text-base font-semibold">{person.name}</div>
                        <div className="fsl-who__row-sub text-sm text-muted-foreground">
                          {t('who.hasAccountOnly')}
                        </div>
                      </div>
                    </div>
                  );
                }

                const inZaloBrowser = !isZmp && isZaloWebView();
                return (
                  <a
                    key={person.id}
                    href={
                      inZaloBrowser
                        ? signInHref('zalo', target, undefined, { tripId, participantId: person.id })
                        : signInHref(isZaloWebView() && me?.signIn.zalo ? 'zalo' : 'google', target)
                    }
                    className="fsl-who__row fsl-who__row--member flex items-center gap-3 px-4 py-3 min-h-11 w-full text-left text-foreground bg-card hover:bg-accent no-underline cursor-pointer transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset border-0"
                    onClick={(e) => {
                      e.preventDefault();
                      if (inZaloBrowser) {
                        setClaimPerson({ id: person.id, name: person.name });
                        setClaimOpen(true);
                      } else {
                        setSignInOpen(true);
                      }
                    }}
                  >
                    <Avatar name={person.name} />
                    <div className="fsl-who__row-info flex flex-1 flex-col gap-1 min-w-0">
                      <div className="fsl-who__row-name truncate text-base font-semibold text-foreground">{person.name}</div>
                      <div className="fsl-who__row-sub text-sm text-muted-foreground">
                        {t('who.hasAccount')}
                      </div>
                    </div>
                  </a>
                );
              })}
            </GroupedList>
          )}

          {account && !myLeft && (
            <>
              <button
                type="button"
                aria-expanded={joinStep === 'gender'}
                className="fsl-who__join mt-2 flex min-h-11 w-full items-center rounded-xl border border-dashed border-border bg-transparent px-4 py-3 text-left font-medium text-primary transition-colors hover:enabled:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50 motion-reduce:transition-none"
                disabled={isSubmitting}
                onClick={onJoinRow}
              >
                {t('who.joinAs', { name: account.name })}
              </button>
              {joinStep === 'gender' && (
                <div
                  ref={genderGroupRef}
                  role="radiogroup"
                  aria-labelledby="who-play-as-label"
                  aria-describedby="who-play-as-hint"
                  className="fsl-who__join-gender flex flex-col gap-2 px-4 pt-2"
                >
                  <span id="who-play-as-label" className="text-sm font-semibold text-foreground">
                    {t('who.playAs')}
                  </span>
                  <div className="flex items-center gap-2">
                    {GENDER_OPTIONS.map((g) => (
                      <button
                        key={g}
                        ref={setRadioRef(genderRefs.current, g)}
                        type="button"
                        role="radio"
                        aria-checked={joinGender === g}
                        tabIndex={activeGenderId === g ? 0 : -1}
                        disabled={isSubmitting}
                        className={cn(
                          'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-5 text-sm font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer',
                          joinGender === g
                            ? 'border-transparent bg-secondary text-secondary-foreground'
                            : 'border-border bg-card text-foreground hover:bg-muted',
                        )}
                        onClick={() => setJoinGender(g)}
                        onKeyDown={(e) =>
                          handleRadioKeyDown(
                            e,
                            GENDER_OPTIONS,
                            g,
                            genderRefs.current,
                            (next) => {
                              if (!isSubmitting) setJoinGender(next);
                            },
                          )
                        }
                      >
                        <Icon name={g === 'M' ? 'mars' : 'venus'} size={18} />
                        <span>{t(g === 'M' ? 'gender.pillM' : 'gender.pillF')}</span>
                      </button>
                    ))}
                  </div>
                  <p id="who-play-as-hint" className="m-0 text-sm text-muted-foreground">
                    {t('who.playAsHint')}
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {!signedIn && account === null && (
          // The same one "Log in" as the pay pages (owner, 2026-11-13): Google and Zalo wait in its sheet.
          <div className="fsl-who__guest flex flex-col gap-3">
            {isZmp ? (
              !isExpenseMode && <p className="fsl-who__guest-note m-0 text-sm text-muted-foreground">{t('who.guestLine')}</p>
            ) : (
              <LogInRow note={isExpenseMode ? null : t('who.guestLine')} returnTo={whoReturnTo} />
            )}
          </div>
        )}
      </div>
      <SignInSheet open={signInOpen} onClose={() => setSignInOpen(false)} returnTo={target} />
      <ClaimSheet
        open={claimOpen}
        name={claimPerson?.name ?? ''}
        tripId={tripId}
        participantId={claimPerson?.id ?? ''}
        returnTo={target}
        onClose={() => setClaimOpen(false)}
      />
    </Screen>
  );
}
