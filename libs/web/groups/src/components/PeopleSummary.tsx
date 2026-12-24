import { useCallback, useMemo, useState, type JSX, type ReactNode } from 'react';
import { Link } from 'react-router';
import { formatVnd } from '@cc/core';
import { type PersonSummary } from '@cc/core-groups';
import { useT } from '../copy';
import { useLedger, usePeopleSummary } from '../data/people';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Amount } from '@cc/web-ui/components/Amount';
import { EmptyState } from '@cc/web-ui/components/EmptyState';
import { Icon } from '@cc/web-ui/components/icons';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Card } from '@cc/web-ui/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cc/web-ui/components/ui/tabs';
import { cn } from '@cc/web-ui/lib/utils';

// A guest's "I've paid" counts at once, so someone settled can still have a payment to confirm: keep them listed,
// on the side the money moved to.
const owedSide = (p: PersonSummary) =>
  p.total > 0 || (p.total === 0 && p.waiting.some((w) => w.direction === 'toOwner'));

const oweSide = (p: PersonSummary) =>
  p.total < 0 || (p.total === 0 && p.waiting.length > 0 && !owedSide(p));

export interface PeopleTotals {
  owedToYou: PersonSummary[];
  youOwe: PersonSummary[];
  sumPositive: number;
  sumNegative: number;
  isEmpty: boolean;
  incomplete: boolean;
  /** False until the first answer arrives. */
  hasData: boolean;
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
}

export function usePeopleTotals(): PeopleTotals {
  const {
    people,
    incomplete,
    isLoading,
    error,
    refetch,
  } = usePeopleSummary();

  const owedToYou = (people ?? [])
    .filter(owedSide)
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));

  const youOwe = (people ?? [])
    .filter(oweSide)
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));

  const isEmpty = owedToYou.length === 0 && youOwe.length === 0;

  const sumPositive = (people ?? []).filter((p) => p.total > 0).reduce((acc, p) => acc + p.total, 0);
  const sumNegative = (people ?? []).filter((p) => p.total < 0).reduce((acc, p) => acc + Math.abs(p.total), 0);

  return {
    owedToYou,
    youOwe,
    sumPositive,
    sumNegative,
    isEmpty,
    incomplete,
    hasData: people !== undefined,
    isLoading,
    error,
    refetch,
  };
}

export function PeopleTotalCard(): JSX.Element {
  const t = useT();
  const { isLoading, hasData, sumPositive, sumNegative } = usePeopleTotals();

  if (isLoading || !hasData) {
    return <SkeletonList rows={1} />;
  }

  return (
    <Card
      data-testid="home-total"
      className="fsl-home__total rounded-xl bg-card p-5 border border-border shadow-none ring-0 flex flex-col items-start gap-1 w-full text-card-foreground"
    >
      <p className="fsl-home__total-label m-0 text-sm font-medium text-muted-foreground">
        {t('home.totalOwed')}
      </p>
      <Amount
        value={sumPositive}
        tone="success"
        size="xl"
      />
      {sumNegative > 0 && (
        <p className="fsl-home__total-owe m-0 text-sm text-muted-foreground tabular-nums">
          {t('home.totalOwe', { amount: formatVnd(sumNegative) })}
        </p>
      )}
    </Card>
  );
}

export type PeopleViewMode = 'group' | 'person';

export const PEOPLE_VIEW_STORAGE_KEY = 'cc.peopleView';

function readPeopleView(): PeopleViewMode {
  try {
    return window.localStorage.getItem(PEOPLE_VIEW_STORAGE_KEY) === 'person' ? 'person' : 'group';
  } catch {
    return 'group';
  }
}

export function usePeopleView(): [PeopleViewMode, (next: PeopleViewMode) => void] {
  const [view, setViewState] = useState<PeopleViewMode>(readPeopleView);

  const setView = useCallback((next: PeopleViewMode) => {
    setViewState(next);
    try {
      window.localStorage.setItem(PEOPLE_VIEW_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors (private browsing / restricted webviews).
    }
  }, []);

  return [view, setView];
}

export interface PeopleViewSwitchProps {
  value: PeopleViewMode;
  onChange: (next: PeopleViewMode) => void;
  group: ReactNode;
  person: ReactNode;
}

export function PeopleViewSwitch({ value, onChange, group, person }: PeopleViewSwitchProps): JSX.Element {
  const t = useT();

  return (
    <Tabs
      value={value}
      onValueChange={(v) => onChange(v as PeopleViewMode)}
      className="gap-3"
    >
      <TabsList
        data-testid="people-view-switch"
        aria-label={t('people.viewLabel')}
        className="fsl-people-switch flex w-full items-center bg-muted rounded-full p-1 gap-1 h-auto"
      >
        <TabsTrigger
          value="group"
          data-testid="people-view-group"
          className={cn(
            'fsl-people-switch__tab',
            'flex-1 min-h-11 px-3 py-1.5 rounded-full text-sm font-medium text-muted-foreground text-center cursor-pointer transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            'data-active:bg-card data-active:text-foreground data-active:ring-1 data-active:ring-border data-active:font-semibold',
            value === 'group' && 'fsl-people-switch__tab--active',
          )}
        >
          {t('people.viewByGroup')}
        </TabsTrigger>
        <TabsTrigger
          value="person"
          data-testid="people-view-person"
          className={cn(
            'fsl-people-switch__tab',
            'flex-1 min-h-11 px-3 py-1.5 rounded-full text-sm font-medium text-muted-foreground text-center cursor-pointer transition-colors motion-reduce:transition-none hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            'data-active:bg-card data-active:text-foreground data-active:ring-1 data-active:ring-border data-active:font-semibold',
            value === 'person' && 'fsl-people-switch__tab--active',
          )}
        >
          {t('people.viewByPerson')}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="group" className="mt-0">{group}</TabsContent>
      <TabsContent value="person" className="mt-0">{person}</TabsContent>
    </Tabs>
  );
}

function PersonRow({
  person,
  amount,
  groupLabel,
  showWaiting,
}: {
  person: PersonSummary;
  amount: number;
  groupLabel: string | null;
  showWaiting: boolean;
}): JSX.Element {
  const t = useT();
  const hasSecondLine = groupLabel !== null || showWaiting;

  return (
    <Link
      to={`/people/${encodeURIComponent(person.key)}`}
      data-testid={`person-row-${person.key}`}
      className="fsl-home__person flex items-center gap-3 px-4 py-3 min-h-14 border-b border-border last:border-b-0 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none text-foreground"
    >
      <Avatar name={person.name} />
      <div className="fsl-home__person-info flex flex-col gap-0.5 min-w-0 flex-1">
        <div className="fsl-home__person-name truncate text-base leading-snug">
          <span className="font-semibold text-foreground">{person.name}</span>
          {person.nickname ? (
            <span className="text-muted-foreground font-normal">
              {` "${person.nickname}"`}
            </span>
          ) : null}
        </div>
        {hasSecondLine && (
          <div className="fsl-home__person-sub text-sm text-muted-foreground truncate leading-snug">
            {groupLabel !== null && <span>{groupLabel}</span>}
            {groupLabel !== null && showWaiting && <span> · </span>}
            {showWaiting && <span>{t('home.waiting')}</span>}
          </div>
        )}
      </div>
      <span
        className={cn(
          'fsl-home__amount tabular-nums font-semibold shrink-0',
          amount > 0 ? 'text-success' : amount < 0 ? 'text-danger' : 'text-muted-foreground',
        )}
      >
        {amount > 0 ? '+' : amount < 0 ? '−' : ''}
        <Amount
          value={Math.abs(amount)}
          tone={amount > 0 ? 'success' : amount < 0 ? 'danger' : 'neutral'}
        />
      </span>
    </Link>
  );
}

interface GroupPersonEntry {
  person: PersonSummary;
  amount: number;
}

interface GroupBalanceSection {
  key: string;
  kind: 'group' | 'direct';
  tripId: string | null;
  name: string;
  net: number;
  people: GroupPersonEntry[];
}

const DIRECT_SECTION_KEY = '__direct__';

function buildGroupSections(
  people: PersonSummary[],
  quickLedgerName: string,
): GroupBalanceSection[] {
  const buckets = new Map<
    string,
    {
      kind: 'group' | 'direct';
      tripId: string | null;
      name: string;
      byPerson: Map<string, GroupPersonEntry>;
    }
  >();

  for (const person of people) {
    for (const item of person.items) {
      const isDirect = item.kind === 'direct';
      const bucketKey = isDirect ? DIRECT_SECTION_KEY : item.tripId;
      let bucket = buckets.get(bucketKey);
      if (!bucket) {
        bucket = {
          kind: item.kind,
          tripId: isDirect ? null : item.tripId,
          name: isDirect ? quickLedgerName : item.tripName,
          byPerson: new Map(),
        };
        buckets.set(bucketKey, bucket);
      }
      const existing = bucket.byPerson.get(person.key);
      if (existing) {
        existing.amount += item.amount;
      } else {
        bucket.byPerson.set(person.key, { person, amount: item.amount });
      }
    }
  }

  const sections: GroupBalanceSection[] = [];
  for (const [key, bucket] of buckets) {
    const activePeople = Array.from(bucket.byPerson.values())
      .filter((entry) => entry.amount !== 0 || entry.person.waiting.length > 0)
      .sort(
        (a, b) =>
          Math.abs(b.amount) - Math.abs(a.amount) ||
          a.person.name.localeCompare(b.person.name),
      );

    if (activePeople.length === 0) continue;

    const net = activePeople.reduce((acc, entry) => acc + entry.amount, 0);
    sections.push({
      key,
      kind: bucket.kind,
      tripId: bucket.tripId,
      name: bucket.name,
      net,
      people: activePeople,
    });
  }

  const rank = (net: number) => (net < 0 ? 0 : net > 0 ? 1 : 2);
  sections.sort(
    (a, b) =>
      rank(a.net) - rank(b.net) ||
      Math.abs(b.net) - Math.abs(a.net) ||
      a.name.localeCompare(b.name),
  );

  return sections;
}

export function PeopleByGroup(): JSX.Element {
  const t = useT();
  const { people, incomplete, isLoading, error, refetch } = usePeopleSummary();
  const { ledger } = useLedger();

  const quickLedgerName = t('people.quickLedger');
  const groups = useMemo(
    () => buildGroupSections(people ?? [], quickLedgerName),
    [people, quickLedgerName],
  );
  // A settled person can still have a payment waiting for me; the summary doesn't say which group it is in,
  // so they get their own list after the groups instead of disappearing.
  const waitingOnly = useMemo(() => {
    const placed = new Set(groups.flatMap((g) => g.people.map((e) => e.person.key)));
    return (people ?? []).filter((p) => p.waiting.length > 0 && !placed.has(p.key));
  }, [groups, people]);

  if (isLoading) {
    return <SkeletonList rows={3} />;
  }

  if (error) {
    return <InlineError error={error} onRetry={refetch} />;
  }

  if (groups.length === 0 && waitingOnly.length === 0) {
    return (
      <>
        <EmptyState
          icon="users"
          title={t('home.peopleEmptyTitle')}
          action={
            <p className="fsl-home__empty-body m-0 text-base text-muted-foreground">
              {t('home.peopleEmptyBody')}
            </p>
          }
        />
        {incomplete && (
          <p className="fsl-home__still-counting m-0 px-1 text-sm text-muted-foreground text-center">
            {t('home.stillCounting')}
          </p>
        )}
      </>
    );
  }

  return (
    <div className="fsl-home__by-group flex flex-col gap-4">
      {groups.map((group) => {
        const targetTripId = group.kind === 'direct' ? (ledger?.tripId ?? null) : group.tripId;
        const netText =
          group.net < 0
            ? t('people.groupNet', { label: t('home.youOwe'), amount: formatVnd(Math.abs(group.net)) })
            : group.net > 0
              ? t('people.groupNet', { label: t('home.owedToYou'), amount: formatVnd(group.net) })
              : null;
        const topRowContent = (
          <>
            <span
              aria-hidden="true"
              className="size-9 rounded-full bg-secondary text-secondary-foreground grid place-items-center shrink-0"
            >
              <Icon name={group.kind === 'direct' ? 'receipt' : 'users'} size={18} />
            </span>
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="fsl-home__group-name font-semibold text-base text-foreground truncate leading-snug">
                {group.name}
              </span>
              <span className="fsl-home__group-sub text-sm text-muted-foreground truncate leading-snug">
                {t('people.groupPeopleCount', { count: group.people.length })}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex flex-col items-end tabular-nums">
                {group.net < 0 ? (
                  <>
                    <span className="text-xs font-medium text-danger leading-tight">
                      {t('home.youOwe')}
                    </span>
                    <Amount value={Math.abs(group.net)} tone="danger" />
                  </>
                ) : group.net > 0 ? (
                  <>
                    <span className="text-xs font-medium text-success leading-tight">
                      {t('home.owedToYou')}
                    </span>
                    <Amount value={group.net} tone="success" />
                  </>
                ) : (
                  <Amount value={0} tone="neutral" />
                )}
              </div>
              {targetTripId && (
                <Icon
                  name="chevronRight"
                  size={18}
                  className="text-muted-foreground shrink-0"
                  aria-hidden="true"
                />
              )}
            </div>
          </>
        );

        return (
          <section key={group.key} className="fsl-home__group-section flex flex-col">
            <div className="fsl-home__list bg-card rounded-xl overflow-hidden">
              {targetTripId ? (
                <Link
                  to={`/t/${encodeURIComponent(targetTripId)}`}
                  data-testid={`people-group-${targetTripId}`}
                  aria-label={netText ? `${t('people.openGroup', { name: group.name })} · ${netText}` : t('people.openGroup', { name: group.name })}
                  className="fsl-home__group-row flex items-center gap-3 px-4 py-3 min-h-14 border-b border-border hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none text-foreground"
                >
                  {topRowContent}
                </Link>
              ) : (
                <div
                  data-testid="people-group-direct"
                  className="fsl-home__group-row flex items-center gap-3 px-4 py-3 min-h-14 border-b border-border text-foreground"
                >
                  {topRowContent}
                </div>
              )}
              {group.people.map(({ person, amount }) => (
                <PersonRow
                  key={person.key}
                  person={person}
                  amount={amount}
                  groupLabel={null}
                  showWaiting={person.waiting.length > 0}
                />
              ))}
            </div>
          </section>
        );
      })}
      {waitingOnly.length > 0 && (
        <section data-testid="people-group-waiting" className="fsl-home__group-section flex flex-col gap-2">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">{t('home.waiting')}</h2>
          <div className="fsl-home__list bg-card rounded-xl overflow-hidden">
            {waitingOnly.map((person) => (
              <PersonRow key={person.key} person={person} amount={person.total} groupLabel={null} showWaiting={false} />
            ))}
          </div>
        </section>
      )}
      <p
        data-testid="people-settled-hidden"
        className="fsl-home__settled-hidden m-0 px-1 text-sm text-muted-foreground text-center"
      >
        {t('people.settledHidden')}{' '}
        <Link
          to="/groups"
          data-testid="people-all-groups"
          className="inline-flex items-center min-h-11 font-semibold text-primary no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
        >
          {t('people.allGroups')}
        </Link>
      </p>
      {incomplete && (
        <p className="fsl-home__still-counting m-0 px-1 text-sm text-muted-foreground text-center">
          {t('home.stillCounting')}
        </p>
      )}
    </div>
  );
}

export function PeopleByPerson(): JSX.Element {
  const t = useT();
  const {
    owedToYou,
    youOwe,
    isEmpty,
    incomplete,
    isLoading,
    error,
    refetch,
  } = usePeopleTotals();

  const renderPersonRow = (p: PersonSummary) => (
    <PersonRow
      key={p.key}
      person={p}
      amount={p.total}
      groupLabel={p.groupLabel}
      showWaiting={p.waiting.length > 0}
    />
  );

  return (
    <div className="fsl-home__by-person flex flex-col gap-2">
      <h2 className="fsl-home__heading sr-only">
        {t('home.byPerson')}
      </h2>

      {isLoading ? (
        <SkeletonList rows={3} />
      ) : error ? (
        <InlineError error={error} onRetry={refetch} />
      ) : isEmpty ? (
        <>
          <EmptyState
            icon="users"
            title={t('home.peopleEmptyTitle')}
            action={
              <p className="fsl-home__empty-body m-0 text-base text-muted-foreground">
                {t('home.peopleEmptyBody')}
              </p>
            }
          />
          {incomplete && (
            <p className="fsl-home__still-counting m-0 px-1 text-sm text-muted-foreground text-center">
              {t('home.stillCounting')}
            </p>
          )}
        </>
      ) : (
        <div className="fsl-home__people-sections flex flex-col gap-4">
          {owedToYou.length > 0 && (
            <section className="fsl-home__section flex flex-col gap-2">
              <h3 className="fsl-home__section-label m-0 px-1 text-sm font-semibold text-muted-foreground">{t('home.owedToYou')}</h3>
              <div className="fsl-home__list bg-card rounded-xl overflow-hidden">
                {owedToYou.map(renderPersonRow)}
              </div>
            </section>
          )}
          {youOwe.length > 0 && (
            <section className="fsl-home__section flex flex-col gap-2">
              <h3 className="fsl-home__section-label m-0 px-1 text-sm font-semibold text-muted-foreground">{t('home.youOwe')}</h3>
              <div className="fsl-home__list bg-card rounded-xl overflow-hidden">
                {youOwe.map(renderPersonRow)}
              </div>
            </section>
          )}
          {incomplete && (
            <p className="fsl-home__still-counting m-0 px-1 text-sm text-muted-foreground text-center">
              {t('home.stillCounting')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function PeopleBalances(): JSX.Element {
  const [view, setView] = usePeopleView();
  const { isEmpty } = usePeopleTotals();

  // Nothing owed either way: the switch has nothing to switch, so show the empty state alone.
  if (isEmpty) {
    return (
      <div className="fsl-home__people-balances flex flex-col gap-3">
        <PeopleByPerson />
      </div>
    );
  }

  return (
    <div className="fsl-home__people-balances flex flex-col gap-3">
      <PeopleViewSwitch value={view} onChange={setView} group={<PeopleByGroup />} person={<PeopleByPerson />} />
    </div>
  );
}
