import { useMemo, useRef, useState, type JSX } from 'react';
import { computeShares } from '@cc/core-groups';
import { formatMoney, type PersonView } from '@cc/core';
import { useT } from '../../copy';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { cn } from '@cc/web-ui/lib/utils';
import { matchesWordStart } from '@cc/web-util/nameSearch';
import { SplitBetween, type SplitBetweenSummary } from '../SplitBetween';
import { SplitPeopleSheet } from '../SplitPeopleSheet';
import { formatOutcomeSentence } from './OutcomeSentence';
import type { QuickSplit, QuickSplitKind } from './useQuickSplit';

export interface GroupSplitOption {
  id: string;
  name: string;
  memberCount?: number;
}

export interface GroupSplitControl {
  groups: readonly GroupSplitOption[];
  selectedGroup: GroupSplitOption | null;
  onSelectGroup(groupId: string | null): void;
  /** Active members of the selected group, excluding me. */
  members: readonly PersonView[];
  /** Selected group's active people list (including me) for avatars on the row. */
  allPeople: readonly PersonView[];
  /** My participant ID in the selected group. */
  myParticipantId: string | null;
  /** Ticked member IDs (subset of `members`). */
  chosenMemberIds: ReadonlySet<string>;
  onToggleMember(memberId: string): void;
  onSelectAll(): void;
  onClearAll(): void;
  isLoading: boolean;
  error: unknown;
  onRetry(): void;
  amount: number | null;
  /** My share under the group's chosen split mode (null when it can't be worked out); equal split when omitted. */
  myShare?: number | null;
  /** Someone else in the group paid; the row then says what you owe them. */
  payerName?: string | null;
}

export interface SplitWithPeopleProps {
  split: QuickSplit;
  /** The heading: "Chia với ai? (không bắt buộc)" on Expense, "Ai cho bạn vay? (không bắt buộc)" on Income. */
  label: string;
  me: string | null;
  kind: QuickSplitKind;
  names?: ReadonlyMap<string, string>;
  /** Optional "I'm part of this" switch inside the people sheet (shown on Expense, hidden on Income). */
  partOfThis?: {
    checked: boolean;
    onChange(next: boolean): void;
    /** Locked on (e.g. someone else paid, so you're in it). */
    disabled?: boolean;
    /** Replaces the on/off hint. */
    hint?: string;
  };
  /** Optional controlled open state for the people sheet. */
  open?: boolean;
  onOpenChange?(open: boolean): void;
  /** One person only (Income: who lent you this). Picking someone replaces the previous pick. */
  singlePerson?: boolean;
  /** Optional group-split section inside the people sheet (Expense, VND, new entry only). */
  groupSplit?: GroupSplitControl;
  /** Hide the in-sheet group pills when an outer picker (e.g. ChoAiPicker) chooses the group. */
  hideGroupPills?: boolean;
  testId?: string;
}

/**
 * Who the money is with, as the group expense form shows it: the "Chia cho" line (`SplitBetween`) that opens
 * the same people sheet. On shared Chi you are counted in once anyone is picked; on a loan you are excluded.
 */
export function SplitWithPeople({
  split,
  label,
  me,
  kind,
  names,
  partOfThis,
  open,
  onOpenChange,
  singlePerson = false,
  groupSplit,
  hideGroupPills = false,
  testId = 'entry-people',
}: SplitWithPeopleProps): JSX.Element {
  const t = useT();
  const [internalOpen, setInternalOpen] = useState(false);
  const sheetOpen = open ?? internalOpen;
  const setSheetOpen = onOpenChange ?? setInternalOpen;
  const rowButtonRef = useRef<HTMLButtonElement>(null);

  // You first (for shared), then the people you used most recently; exclude yourself for loans.
  const people = useMemo(() => {
    const rank = new Map(split.chipIds.map((id, i) => [id, i]));
    const order = (id: string) => (id === me ? -1 : (rank.get(id) ?? Number.MAX_SAFE_INTEGER));
    const filtered = kind === 'loan' && me ? split.people.filter((p) => p.id !== me) : split.people;
    return [...filtered].sort((a, b) => order(a.id) - order(b.id));
  }, [split.people, split.chipIds, me, kind]);

  // Inside the sheet you are never a pick-able person; the "I'm part of this" switch controls your share.
  const sheetPeople = useMemo(
    () => (me ? people.filter((p) => p.id !== me) : people),
    [people, me],
  );

  const shown = useMemo(() => {
    if (kind === 'shared' && me && split.chosen.size > 0) return new Set([me, ...split.chosen]);
    return new Set(split.chosen);
  }, [kind, me, split.chosen]);

  const handleChange = (next: Set<string>) => {
    const chosen = new Set(next);
    if (me) chosen.delete(me);
    if (chosen.size > 0 && groupSplit?.selectedGroup) {
      groupSplit.onSelectGroup(null);
    }
    if (singlePerson && chosen.size > 1) {
      // Keep only the newest pick: a loan you received comes from one person.
      const added = [...chosen].find((id) => !split.chosen.has(id));
      split.setChosen(new Set(added ? [added] : [...chosen].slice(-1)));
      return;
    }
    split.setChosen(chosen);
  };

  const resolvedNames: ReadonlyMap<string, string> = (() => {
    if (names) return names;
    const map = new Map<string, string>();
    for (const p of split.people) {
      map.set(p.id, p.id === me ? t('entry.me') : p.name);
    }
    return map;
  })();

  const selectedGroup = groupSplit?.selectedGroup ?? null;
  const includeMeInGroup = (partOfThis?.checked ?? true) && Boolean(groupSplit?.myParticipantId);

  // Worked out on every render: it must follow a language switch.
  const summary: SplitBetweenSummary | null = (() => {
    if (groupSplit && selectedGroup) {
      if (groupSplit.isLoading) {
        return {
          primary: selectedGroup.name,
          secondary: t('entry.groupLoadingReason'),
          tone: 'neutral',
          singleLine: true,
          testId: 'entry-outcome',
        };
      }
      if (groupSplit.error) {
        return {
          primary: selectedGroup.name,
          secondary: t('entry.groupLoadFailedRetry'),
          tone: 'danger',
          secondaryTone: 'danger',
          singleLine: true,
          testId: 'entry-outcome',
        };
      }
      const othersCount = groupSplit.chosenMemberIds.size;
      const totalOthers = groupSplit.members.length;
      const n = othersCount + (includeMeInGroup ? 1 : 0);
      const total = totalOthers + (includeMeInGroup ? 1 : 0);
      const allTicked = totalOthers > 0 && othersCount === totalOthers;
      const primary = allTicked
        ? t('entry.groupSummaryEveryone', { group: selectedGroup.name, n })
        : t('entry.groupSummaryCount', { group: selectedGroup.name, n, total });

      let secondary: string | null = null;
      if (othersCount > 0 && groupSplit.amount !== null && groupSplit.amount > 0) {
        if (includeMeInGroup && groupSplit.myParticipantId) {
          const orderedOthers = groupSplit.members
            .filter((m) => groupSplit.chosenMemberIds.has(m.id))
            .map((m) => m.id);
          const participants = [groupSplit.myParticipantId, ...orderedOthers];
          const res =
            groupSplit.myShare !== undefined
              ? null
              : computeShares(
                  groupSplit.amount,
                  'equal',
                  participants.map((participantId) => ({ participantId, value: 1 })),
                );
          const myShare =
            groupSplit.myShare !== undefined
              ? groupSplit.myShare
              : res?.ok
                ? (res.shares.find((s) => s.participantId === groupSplit.myParticipantId)?.amount ?? 0)
                : null;
          if (myShare !== null && groupSplit.payerName) {
            secondary = t('entry.groupSummaryOwe', {
              name: groupSplit.payerName,
              mine: formatMoney(myShare, 'VND'),
            });
          } else if (myShare !== null) {
            const owed = groupSplit.amount - myShare;
            secondary = t('entry.groupSummaryShared', {
              mine: formatMoney(myShare, 'VND'),
              owed: formatMoney(owed, 'VND'),
            });
          }
        } else {
          secondary = t('entry.groupSummaryLoan', {
            amount: formatMoney(groupSplit.amount, 'VND'),
          });
        }
      }

      return {
        primary,
        secondary,
        tone: !includeMeInGroup && secondary ? 'success' : 'neutral',
        testId: 'entry-outcome',
      };
    }

    if (split.chosen.size === 0) return null;
    const sentence = formatOutcomeSentence(split, kind, resolvedNames);
    if (kind === 'loan') {
      const secondary = split.flipped ? t('entry.borrowedSubline') : t('entry.lentSubline');
      if (sentence) {
        return {
          primary: sentence,
          secondary,
          tone: split.flipped ? 'danger' : 'success',
          testId: 'entry-outcome',
        };
      }
      const chosenNames = [...split.chosen].map((id) => resolvedNames.get(id) ?? id).join(', ');
      return {
        primary: chosenNames,
        secondary,
        tone: 'neutral',
      };
    }
    if (sentence) {
      return {
        primary: sentence,
        secondary: t('splitBetween.count', { n: shown.size }),
        tone: 'neutral',
        testId: 'entry-outcome',
      };
    }
    return null;
  })();

  const partOfThisRow = partOfThis ? (
    <div className="fsl-split-sheet__part-of-this mt-3 mb-3 rounded-xl bg-muted px-3">
      <div className="w-full min-h-11 flex items-center justify-between gap-3 py-2">
        <div className="flex-1 min-w-0 flex flex-col items-start justify-center gap-0.5">
          <Label
            htmlFor="split-part-of-this-switch"
            className="text-base font-medium text-foreground leading-snug cursor-pointer"
          >
            {t('entry.partOfThis')}
          </Label>
          <span
            id="split-part-of-this-hint"
            className="text-sm font-normal text-muted-foreground leading-snug"
          >
            {partOfThis.hint ??
              (partOfThis.checked ? t('entry.partOfThisHintOn') : t('entry.partOfThisHintOff'))}
          </span>
        </div>
        <Switch
          id="split-part-of-this-switch"
          checked={partOfThis.checked}
          onCheckedChange={partOfThis.onChange}
          disabled={partOfThis.disabled}
          aria-describedby="split-part-of-this-hint"
          data-testid="split-part-of-this-switch"
        />
      </div>
    </div>
  ) : null;

  const renderAboveList = (query: string) => {
    const visibleGroups =
      !hideGroupPills && groupSplit && groupSplit.groups.length > 0
        ? groupSplit.groups.filter((g) => matchesWordStart(query, g.name))
        : [];
    if (!partOfThisRow && visibleGroups.length === 0) return null;
    return (
      <>
        {partOfThisRow}
        {visibleGroups.length > 0 && groupSplit && (
          <section className="fsl-split-sheet__my-groups mt-3 mb-3">
            <h3 className="fsl-split-sheet__section-title m-0 mb-2 text-xs leading-4 font-semibold tracking-wider uppercase text-muted-foreground">
              {t('entry.yourGroups')}
            </h3>
            <div className="flex flex-wrap gap-2">
              {visibleGroups.map((g) => {
                const pressed = selectedGroup?.id === g.id;
                const pillLabel =
                  g.memberCount !== undefined ? `${g.name} · ${g.memberCount}` : g.name;
                return (
                  <Button
                    key={g.id}
                    type="button"
                    variant={pressed ? 'primary' : 'secondary'}
                    aria-pressed={pressed}
                    data-testid="split-group-pill"
                    data-group-id={g.id}
                    title={pillLabel}
                    className="min-h-11 max-w-full px-4 rounded-full text-sm font-semibold tabular-nums"
                    onClick={() => groupSplit.onSelectGroup(pressed ? null : g.id)}
                  >
                    <span className="max-w-full truncate">{pillLabel}</span>
                  </Button>
                );
              })}
            </div>
          </section>
        )}
      </>
    );
  };

  const renderCustomList =
    groupSplit && selectedGroup
      ? (query: string) => {
          const totalOthers = groupSplit.members.length;
          const nOthers = groupSplit.chosenMemberIds.size;
          const allSelected = totalOthers > 0 && nOthers === totalOthers;
          const withYou = includeMeInGroup;
          const n = nOthers + (withYou ? 1 : 0);
          const total = totalOthers + (withYou ? 1 : 0);
          const heading = withYou
            ? t('entry.groupMembersWithYou', { n, total })
            : t('entry.groupMembers', { n, total });
          const visibleMembers = groupSplit.members.filter((m) => matchesWordStart(query, m.name));

          return (
            <section
              data-testid="split-group-members"
              className="fsl-split-sheet__group-members mt-2"
            >
              {groupSplit.isLoading ? (
                <SkeletonList rows={3} />
              ) : groupSplit.error ? (
                <InlineError error={groupSplit.error} onRetry={groupSplit.onRetry} />
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 min-h-11 mb-1">
                    <h3 className="fsl-split-sheet__section-title m-0 text-xs leading-4 font-semibold tracking-wider uppercase text-muted-foreground tabular-nums">
                      {heading}
                    </h3>
                    {totalOthers > 0 && (
                      <button
                        type="button"
                        data-testid="split-group-toggle-all"
                        onClick={allSelected ? groupSplit.onClearAll : groupSplit.onSelectAll}
                        className="fsl-split-sheet__link min-h-11 px-2 border-0 rounded-sm bg-transparent text-primary text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer shrink-0"
                      >
                        {allSelected ? t('entry.groupClearAll') : t('entry.groupSelectAll')}
                      </button>
                    )}
                  </div>
                  {visibleMembers.length > 0 ? (
                    <ul className="fsl-split-sheet__group-member-list m-0 p-0 list-none divide-y divide-border">
                      {visibleMembers.map((m) => {
                        const checked = groupSplit.chosenMemberIds.has(m.id);
                        return (
                          <li key={m.id}>
                            <button
                              type="button"
                              data-testid="split-group-member"
                              aria-pressed={checked}
                              onClick={() => groupSplit.onToggleMember(m.id)}
                              className="fsl-split-sheet__group-member flex items-center gap-3 w-full min-h-12 px-2 py-1 border-0 bg-transparent text-foreground text-left cursor-pointer hover:bg-muted/50 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <Avatar name={m.name} avatarUrl={m.avatarUrl} size="sm" />
                              <span className="flex-1 min-w-0 truncate text-base font-medium text-foreground">
                                {m.name}
                              </span>
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'inline-flex items-center justify-center size-6 rounded-full border transition-colors shrink-0',
                                  checked
                                    ? 'bg-primary border-primary text-primary-foreground'
                                    : 'bg-card border-input text-transparent',
                                )}
                              >
                                <Icon name="check" size={14} />
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : query.trim() !== '' ? (
                    <p className="fsl-split-sheet__empty mt-3 text-sm leading-5 text-muted-foreground">
                      {t('splitSheet.noMatch', { q: query.trim() })}
                    </p>
                  ) : null}
                </>
              )}
            </section>
          );
        }
      : undefined;

  const rowPeople = groupSplit && selectedGroup ? groupSplit.allPeople : people;
  const rowChosen =
    groupSplit && selectedGroup
      ? new Set([
          ...(includeMeInGroup && groupSplit.myParticipantId ? [groupSplit.myParticipantId] : []),
          ...groupSplit.chosenMemberIds,
        ])
      : shown;
  const rowMe = groupSplit && selectedGroup ? groupSplit.myParticipantId : me;

  return (
    <div data-testid={testId} className={cn('fsl-split-with flex flex-col gap-2')}>
      <h2 className={cn('fsl-section-heading text-sm font-semibold text-muted-foreground m-0')}>{label}</h2>
      <SplitBetween
        people={rowPeople}
        chosen={rowChosen}
        me={rowMe}
        onOpen={() => {
          if (groupSplit && selectedGroup && groupSplit.error) groupSplit.onRetry();
          setSheetOpen(true);
        }}
        optional
        summary={summary}
        useIconAction
        headingLabel={label}
        buttonRef={rowButtonRef}
      />
      <SplitPeopleSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        people={sheetPeople}
        chosen={split.chosen}
        onChange={handleChange}
        me={me}
        recent={[]}
        optional
        extra={split.splitExtra}
        aboveList={renderAboveList}
        customList={renderCustomList}
        finalFocusRef={rowButtonRef}
      />
    </div>
  );
}
