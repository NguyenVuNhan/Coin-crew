import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { findSimilarNames } from '@cc/core-groups';
import { formatVnd, type Gender, type NameCandidate, type PersonView, type TripView } from '@cc/core';
import { useT } from '../copy';
import { useTrip } from '@cc/web-shared/lib/tripBase';
import { useTripView } from '@cc/web-data-access/hooks';
import { ApiClientError } from '@cc/web-data-access/client';
import { addTripPerson, removeTripPerson } from '../data/tripPeople';
import { useTripAction } from '../lib/useTripAction';
import { personActions } from '../lib/rowActions';
import { SwipeGroupProvider } from '@cc/web-util/useSwipeReveal';
import { Screen } from '@cc/web-shared/components/Screen';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Pill } from '@cc/web-ui/components/Pill';
import { Button } from '@cc/web-ui/components/Button';
import { Modal } from '@cc/web-ui/components/Modal';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { ActionRow } from '@cc/web-ui/components/ActionRow';
import { ActionSheet } from '@cc/web-ui/components/ActionSheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { InlineError, errorText } from '@cc/web-ui/components/InlineError';
import { AddPeopleBar, type NewPerson } from '../components/AddPeopleBar';
import { GenderPill } from '../components/GenderPill';
import { showUndo } from '@cc/web-shared/components/UndoSnackbarHost';
import { cn } from '@cc/web-ui/lib/utils';
import { usePlatform } from '@cc/web-platform';
import { inviteCard } from '../lib/shareCards';
import { useBankFirst } from '../components/BankFirstSheet';
import { InviteSheet } from '../components/InviteSheet';
import { Icon } from '@cc/web-ui/components/icons';

function ZaloInviteButton({ view }: { view: TripView }) {
  const platform = usePlatform();
  const t = useT();
  const { guard, sheet } = useBankFirst(view);

  return (
    <>
      <Button
        variant="secondary"
        block
        className={cn('fsl-people__invite-zalo')}
        onClick={() =>
          guard(() => {
            void platform.share(inviteCard(view, platform.apiBase));
          })
        }
      >
        <Icon name="share" size={18} />
        {t('people.inviteZalo')}
      </Button>
      {sheet}
    </>
  );
}

export function People() {
  const { tripId, href } = useTrip();
  const t = useT();
  const platform = usePlatform();
  const navigate = useNavigate();
  const leftHeadingId = useId();

  // Polls like the trip page: someone may be removed, leave or join from another phone while this list is open.
  const { view, error: loadError, isLoading, refetch } = useTripView(tripId ?? '', 20000, { stopAfterMs: 15 * 60_000 });
  const { busy, error, run } = useTripAction(tripId ?? '');
  const queryClient = useQueryClient();

  const [mergeSource, setMergeSource] = useState<PersonView | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: 'remove'; person: PersonView }
    | { kind: 'merge'; from: PersonView; into: { id: string; name: string }; dropHint?: boolean }
    | null
  >(null);
  const [menuFor, setMenuFor] = useState<PersonView | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  /** Names whose add failed and haven't been added yet; the alert stays while non-empty. */
  const [failedNames, setFailedNames] = useState<string[]>([]);
  /** Why the last add failed, shown after the failed names list. */
  const [addError, setAddError] = useState<string | null>(null);
  /** A just-added person whose name looks like someone already here: new id → the look-alike. Lives while the screen is open. */
  const [hints, setHints] = useState<Record<string, { id: string; name: string }>>({});
  /** Adds (and their Undo) reach the server one at a time, in the order they were made. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** The last added row, scrolled into view once it shows in the list. */
  const scrollTarget = useRef<string | null>(null);

  useEffect(() => {
    const id = scrollTarget.current;
    if (!id || !view?.people.some((p) => p.id === id)) return;
    scrollTarget.current = null;
    document.querySelector(`[data-person-id="${id}"]`)?.scrollIntoView({ block: 'center' });
  }, [view]);

  if (isLoading) {
    return (
      <Screen title={t('people.title')} back={href()}>
        <div className={cn('fsl-people flex flex-col gap-4 py-4')}>
          <SkeletonList rows={4} />
        </div>
      </Screen>
    );
  }

  if (loadError) {
    return (
      <Screen title={t('people.title')} back={href()}>
        <InlineError error={loadError} onRetry={refetch} />
      </Screen>
    );
  }

  if (!view) {
    return null;
  }

  const remove = (person: PersonView) => {
    if (busy) return;
    setPendingConfirm({ kind: 'remove', person });
  };

  /** A refused action (e.g. removing someone not allowed) shows a plain message. */
  const actionErrorText = (err: unknown) =>
    err instanceof ApiClientError && err.status === 403
      ? t('people.cannotRemove')
      : errorText(err, t);

  const makeAdmin = async (person: PersonView) => {
    if (busy) return;
    setActingId(person.id);
    await run(`/people/${person.id}/admin`, undefined, 'POST');
  };

  const removeAdmin = async (person: PersonView) => {
    if (busy) return;
    setActingId(person.id);
    await run(`/people/${person.id}/admin`, undefined, 'DELETE');
  };

  const restore = async (person: PersonView) => {
    if (busy) return;
    setActingId(person.id);
    await run(`/people/${person.id}/restore`, undefined, 'POST');
  };

  const actionsFor = (person: PersonView) =>
    personActions(view, person, {
      t,
      onMerge: () => setMergeSource(person),
      onRemove: () => {
        void remove(person);
      },
      onBank: () => navigate(href(`/people/${person.id}/bank`)),
      onMakeAdmin: () => {
        void makeAdmin(person);
      },
      onRemoveAdmin: () => {
        void removeAdmin(person);
      },
      onRestore: () => {
        void restore(person);
      },
    });

  /** A guest's bank details under their name; members manage their own, so they get none. */
  const bankLine = (person: PersonView): string | null => {
    if (person.isMember) return null;
    if (person.bankAccount) {
      const account = `${person.bankAccount.bankName} · ${person.bankAccount.accountNumberMasked}`;
      return person.bank === 'pending' ? `${account} · ${t('people.bankWaitingSuffix')}` : account;
    }
    return person.bank === 'pending' ? t('people.bankPending') : t('people.bankNone');
  };

  /** Your own row says so on its own line, which a long name can't push out: two look-alike names stay apart. */
  const isMe = (person: PersonView) => person.id === view.me.participantId;
  const subLine = (person: PersonView): string | null =>
    [isMe(person) ? t('trip.you') : null, bankLine(person)].filter((part) => part !== null).join(' · ') || null;

  const handleChooseTarget = (target: PersonView) => {
    if (!mergeSource || busy) return;
    setPendingConfirm({
      kind: 'merge',
      from: mergeSource,
      into: { id: target.id, name: target.name },
    });
  };

  const isSport = view.trip.preset === 'sport';
  const tid = tripId ?? '';

  const dropHints = (ids: string[]) =>
    setHints((prev) => {
      const next = { ...prev };
      for (const id of ids) delete next[id];
      return next;
    });

  /** Posts the people one by one; stops at the first failure and resolves with the people not added. */
  const sendPeople = async (people: NewPerson[], others: NameCandidate[]): Promise<NewPerson[]> => {
    const added: { id: string; name: string; gender: Gender | null }[] = [];
    const newHints: Record<string, { id: string; name: string }> = {};
    let notAdded: NewPerson[] = [];
    for (const [index, person] of people.entries()) {
      const input: { name: string; gender?: Gender } = { name: person.name };
      if (isSport && person.gender) input.gender = person.gender;
      let id: string;
      try {
        id = await addTripPerson(tid, input);
      } catch (err) {
        notAdded = people.slice(index);
        const failed = notAdded.map((p) => p.name);
        const why = errorText(err, t);
        setFailedNames((prev) => [...prev, ...failed]);
        setAddError(why);
        break;
      }
      setFailedNames((prev) => prev.filter((name) => name !== person.name));
      const [match] = findSimilarNames(person.name, others);
      if (match) newHints[id] = { id: match.id, name: match.name };
      others.push({ id, name: person.name });
      added.push({ id, name: person.name, gender: input.gender ?? null });
    }
    const last = added[added.length - 1];
    if (!last) return notAdded;

    setHints((prev) => ({ ...prev, ...newHints }));
    scrollTarget.current = last.id;
    await queryClient.invalidateQueries({ queryKey: ['trip', tid] });

    const ids = added.map((p) => p.id);
    const message =
      added.length > 1
        ? t('addBar.addedMany', { count: added.length })
        : last.gender
          ? t('addBar.addedWithGender', {
              name: last.name,
              gender: t(last.gender === 'M' ? 'gender.pillM' : 'gender.pillF'),
            })
          : t('addBar.added', { name: last.name });
    showUndo({
      message,
      actionLabel: t('common.undo'),
      onAction: () => {
        const undo = queue.current.then(async () => {
          try {
            for (const id of ids) await removeTripPerson(tid, id);
          } catch (err) {
            setAddError(errorText(err, t));
          }
          await queryClient.invalidateQueries({ queryKey: ['trip', tid] });
          dropHints(ids);
        });
        queue.current = undo.catch(() => undefined);
      },
    });
    return notAdded;
  };

  /** The add bar's adds, chained so back-to-back adds reach the server one at a time, in order. */
  const addPeople = (people: NewPerson[]): Promise<NewPerson[]> => {
    // Look-alikes are checked against the group as it is now, plus those added earlier in the same batch.
    const others: NameCandidate[] = view.people
      .filter((p) => p.status !== 'left')
      .map((p) => ({ id: p.id, name: p.name }));
    const job = queue.current.then(() => sendPeople(people, others));
    queue.current = job.catch(() => undefined);
    return job;
  };

  const mergeIntoLookAlike = (person: PersonView, match: { id: string; name: string }) => {
    if (busy) return;
    setPendingConfirm({
      kind: 'merge',
      from: person,
      into: match,
      dropHint: true,
    });
  };

  const confirmPendingAction = async () => {
    if (!pendingConfirm || busy) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    if (action.kind === 'remove') {
      setActingId(action.person.id);
      await run(`/people/${action.person.id}`, undefined, 'DELETE');
      return;
    }
    setMergeSource(null);
    setActingId(action.from.id);
    await run('/people/merge', { fromId: action.from.id, intoId: action.into.id });
    if (action.dropHint) dropHints([action.from.id]);
  };

  const changeGender = async (person: PersonView, next: Gender) => {
    const previous = person.gender ?? null;
    setActingId(person.id);
    if (!(await run(`/people/${person.id}`, { gender: next }, 'PATCH'))) return;
    showUndo({
      message: t('gender.changed', {
        name: person.name,
        gender: t(next === 'M' ? 'gender.pillM' : 'gender.pillF'),
      }),
      actionLabel: t('common.undo'),
      onAction: () => {
        setActingId(person.id);
        void run(`/people/${person.id}`, { gender: previous }, 'PATCH');
      },
    });
  };

  const canAdd =
    !view.trip.archived && view.me.kind === 'member' && (view.me.isAdmin === true || view.me.isOrganiser);
  const canInvite = !view.trip.archived && view.links !== null;

  const mainPeople = view.people.filter((p) => p.status !== 'left');
  const leftPeople = view.people.filter((p) => p.status === 'left');

  return (
    <Screen
      title={t('people.title')}
      back={href()}
      barAboveKeyboard={canAdd}
      bottomBar={
        canAdd ? (
          <>
            {failedNames.length > 0 && (
              <div role="alert" className={cn('fsl-people__add-error flex items-center gap-2 text-sm text-danger')}>
                <span className="min-w-0 flex-1">
                  {t('people.addFailed', { names: failedNames.join(', ') })} {addError}
                </span>
                <button
                  type="button"
                  aria-label={t('common.dismiss')}
                  className={cn(
                    'fsl-people__add-error-dismiss inline-flex shrink-0 items-center justify-center size-11 rounded-full bg-transparent border-0 cursor-pointer text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 ring-ring',
                  )}
                  onClick={() => {
                    setFailedNames([]);
                    setAddError(null);
                  }}
                >
                  <Icon name="x" size={18} />
                </button>
              </div>
            )}
            <AddPeopleBar sport={isSport} onAdd={addPeople} />
          </>
        ) : undefined
      }
    >
      <div className={cn('fsl-people flex flex-col gap-4 py-4')}>
        {canInvite &&
          (platform.kind === 'zmp' ? (
            // Inside Zalo, adding friends means forwarding the invite: Zalo's share sheet picks the person or group chat.
            <div className="flex flex-col gap-2">
              <ZaloInviteButton view={view} />
              <Button
                variant="secondary"
                block
                className={cn('fsl-people__invite')}
                onClick={() => setInviteOpen(true)}
              >
                <Icon name="link" size={18} />
                {t('people.inviteLinks')}
              </Button>
            </div>
          ) : (
            <Button
              variant="secondary"
              block
              className={cn('fsl-people__invite')}
              onClick={() => setInviteOpen(true)}
            >
              <Icon name="userPlus" size={18} />
              {t('invite.button')}
            </Button>
          ))}
        <SwipeGroupProvider>
          <ul className={cn('fsl-people__list list-none m-0 p-0 bg-card border border-border rounded-xl overflow-hidden divide-y divide-border [&_.fsl-action-row]:border-b-0 [&_.fsl-action-row__main]:pl-3 [&_.fsl-action-row__main]:gap-2 [&_.fsl-pill]:shrink-0')}>
            {mainPeople.map((person, index) => {
              const actions = actionsFor(person);
              const isOrganiser =
                person.isOrganiser === true ||
                (view.me.isOrganiser && person.id === view.me.participantId);
              const isAdmin = person.isAdmin === true;
              const roleText = isOrganiser
                ? t('people.organiser')
                : isAdmin
                  ? t('people.adminBadge')
                  : person.isMember
                    ? t('people.member')
                    : t('people.guest');
              const roleTone = isOrganiser || isAdmin ? 'accent' : 'neutral';
              const hasRowError = actingId === person.id && Boolean(error);
              const genderEditable =
                !view.trip.archived &&
                view.me.kind === 'member' &&
                (view.me.isAdmin === true || view.me.isOrganiser || person.id === view.me.participantId);
              const trailing: ReactNode = isSport ? (
                <GenderPill
                  name={person.name}
                  value={person.gender ?? null}
                  editable={genderEditable}
                  onChange={(next) => void changeGender(person, next)}
                  disabled={busy}
                />
              ) : undefined;
              const hint = hints[person.id];

              return (
                <li key={person.id} className="fsl-people__item" data-person-id={person.id}>
                  <ActionRow
                    label={`${person.name}, ${roleText}${isMe(person) ? `, ${t('trip.you')}` : ''}`}
                    actions={actions}
                    onOpen={actions.length > 0 ? () => setMenuFor(person) : undefined}
                    hintable={index === 0}
                    leading={<Avatar name={person.name} avatarUrl={person.avatarUrl} />}
                    trailing={trailing}
                  >
                    <span className={cn('fsl-people__text flex-1 min-w-16 flex flex-col')}>
                      <span className={cn('fsl-people__name flex-1 min-w-0 truncate text-base font-semibold text-foreground')}>{person.name}</span>
                      {subLine(person) !== null && <span className={cn('fsl-people__bank text-sm leading-snug text-muted-foreground tabular-nums [overflow-wrap:anywhere]')}>{subLine(person)}</span>}
                    </span>
                    <Pill tone={roleTone} className="shrink-0">{roleText}</Pill>
                    {person.status === 'pending' && (
                      <Pill tone="warning" className="shrink-0">{t('who.pending')}</Pill>
                    )}
                  </ActionRow>
                  {hasRowError && (
                    <p className={cn('fsl-people__row-error m-0 px-4 pb-3 pt-0 text-xs font-medium text-danger')} role="alert">
                      {actionErrorText(error)}
                    </p>
                  )}
                  {hint && (
                    <div className={cn('fsl-people__like flex items-center gap-2 px-4 pb-3 text-sm text-muted-foreground')}>
                      <span className="min-w-0 flex-1">{t('people.likeHint', { name: hint.name })}</span>
                      <Button
                        variant="ghost"
                        className="shrink-0"
                        disabled={busy}
                        onClick={() => void mergeIntoLookAlike(person, hint)}
                      >
                        {t('people.likeMerge')}
                      </Button>
                      <button
                        type="button"
                        aria-label={t('people.likeDismiss')}
                        className={cn('fsl-people__like-dismiss inline-flex shrink-0 items-center justify-center size-11 rounded-full bg-transparent border-0 cursor-pointer text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 ring-ring')}
                        onClick={() => dropHints([person.id])}
                      >
                        <Icon name="x" size={18} />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </SwipeGroupProvider>

        {leftPeople.length > 0 && (
          <section className={cn('fsl-people__left flex flex-col gap-2')} aria-labelledby={leftHeadingId}>
            <h2 id={leftHeadingId} className={cn('fsl-people__left-title m-0 px-1 text-sm font-semibold text-muted-foreground')}>
              {t('people.leftTitle')}
            </h2>
            <SwipeGroupProvider>
              <ul className={cn('fsl-people__list list-none m-0 p-0 bg-card border border-border rounded-xl overflow-hidden divide-y divide-border [&_.fsl-action-row]:border-b-0 [&_.fsl-action-row__main]:pl-3 [&_.fsl-action-row__main]:gap-2 [&_.fsl-pill]:shrink-0')}>
                {leftPeople.map((person) => {
                  const actions = actionsFor(person);
                  const hasRowError = actingId === person.id && Boolean(error);
                  const b = view.balances[person.id] ?? 0;
                  const balanceLine =
                    b < 0
                      ? t('people.leftOwes', { amount: formatVnd(-b) })
                      : b > 0
                        ? t('people.leftOwed', { amount: formatVnd(b) })
                        : t('people.leftSettled');

                  return (
                    <li key={person.id} className="fsl-people__item" data-person-id={person.id}>
                      <ActionRow
                        label={`${person.name}, ${t('people.leftBadge')}`}
                        actions={actions}
                        onOpen={actions.length > 0 ? () => setMenuFor(person) : undefined}
                        hintable={false}
                        leading={<Avatar name={person.name} avatarUrl={person.avatarUrl} />}
                      >
                        <span className={cn('fsl-people__text flex-1 min-w-16 flex flex-col')}>
                          <span className={cn('fsl-people__name flex-1 min-w-0 truncate text-base font-semibold text-foreground')}>{person.name}</span>
                          <span className={cn('fsl-people__bank text-sm leading-snug text-muted-foreground tabular-nums [overflow-wrap:anywhere]')}>{balanceLine}</span>
                        </span>
                        <Pill tone="neutral" className="shrink-0">{t('people.leftBadge')}</Pill>
                      </ActionRow>
                      {hasRowError && (
                        <p className={cn('fsl-people__row-error m-0 px-4 pb-3 pt-0 text-xs font-medium text-danger')} role="alert">
                          {actionErrorText(error)}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </SwipeGroupProvider>
          </section>
        )}

        {canInvite && <InviteSheet view={view} open={inviteOpen} onClose={() => setInviteOpen(false)} />}

        <ActionSheet
          open={menuFor !== null}
          onClose={() => setMenuFor(null)}
          title={menuFor?.name ?? ''}
          actions={menuFor ? actionsFor(menuFor) : []}
        />

        <Sheet
          open={mergeSource !== null}
          onClose={() => setMergeSource(null)}
          title={
            mergeSource ? t('people.mergeInto', { name: mergeSource.name }) : ''
          }
        >
          <p className={cn('fsl-people__explain m-0 mb-3 text-sm leading-snug text-muted-foreground')}>{t('people.mergeExplain')}</p>
          <div className={cn('fsl-people__targets flex flex-col gap-2 py-2')}>
            {mergeSource &&
              view.people
                .filter((p) => p.id !== mergeSource.id && p.status !== 'left')
                .map((target) => (
                  <Button
                    key={target.id}
                    variant="secondary"
                    block
                    className={cn('fsl-people__target')}
                    onClick={() => handleChooseTarget(target)}
                  >
                    {target.name}
                  </Button>
                ))}
          </div>
        </Sheet>

        <Modal
          open={pendingConfirm !== null}
          onClose={() => setPendingConfirm(null)}
          title={pendingConfirm?.kind === 'remove' ? t('people.remove') : t('people.merge')}
        >
          {pendingConfirm && (
            <div className="flex flex-col gap-4">
              <p className="m-0 text-sm text-muted-foreground">
                {pendingConfirm.kind === 'remove'
                  ? t('people.removeConfirm', { name: pendingConfirm.person.name })
                  : t('people.mergeConfirm', { from: pendingConfirm.from.name, into: pendingConfirm.into.name })}
              </p>
              <div className="mt-1 flex flex-col gap-2">
                <Button variant="danger" block data-testid="people-confirm-action" onClick={() => void confirmPendingAction()}>
                  {pendingConfirm.kind === 'remove' ? t('people.remove') : t('people.merge')}
                </Button>
                <Button variant="ghost" block onClick={() => setPendingConfirm(null)}>
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </div>
    </Screen>
  );
}
