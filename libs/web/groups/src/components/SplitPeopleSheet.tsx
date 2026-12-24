import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { JSX, KeyboardEvent, MouseEvent, ReactNode, RefObject } from 'react';
import { normalizeName, type PersonView } from '@cc/core';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '@cc/web-i18n';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Avatar } from '@cc/web-ui/components/Avatar';
import { Button } from '@cc/web-ui/components/Button';
import { Pill } from '@cc/web-ui/components/Pill';
import { Icon } from '@cc/web-ui/components/icons';
import { formatDay } from '@cc/web-util/time';
import { matchesWordStart } from '@cc/web-util/nameSearch';
import type { RecentGroup } from '@cc/web-util/recentGroups';

export interface SplitPeopleSheetProps {
  open: boolean;
  onClose(): void;
  people: readonly PersonView[];
  chosen: ReadonlySet<string>;
  onChange(next: Set<string>): void;
  me: string | null;
  recent: readonly RecentGroup[];
  /** Nobody chosen is allowed (the entry page's "Chia với ai?"): hides the empty-selection alert inside the sheet. */
  optional?: boolean;
  extra?: {
    candidates: readonly { id: string; name: string; meta: string }[];
    onPickCandidate(id: string): Promise<string>;
    onAddName(name: string): Promise<string>;
  };
  /** Optional slot rendered above the people list (below the search box), receiving the current search query. */
  aboveList?: (query: string) => ReactNode;
  /** Optional replacement for the default people list (and toolbar/add-new), receiving the current search query. */
  customList?: (query: string) => ReactNode;
  /** Optional slot rendered below the people list (e.g. "I'm part of this" switch on the entry page). */
  belowList?: ReactNode;
  /** Where focus moves when the sheet closes (overrides Radix's remembered opener). */
  finalFocusRef?: RefObject<HTMLElement | null>;
}

/** Tapping these must not move focus off the search box: on a phone that would close the keyboard and reopen it. */
const keepSearchFocus = (e: MouseEvent) => e.preventDefault();

/** The sheet behind the Split between line; every change applies at once, Done only closes it. */
export function SplitPeopleSheet({
  open,
  onClose,
  people,
  chosen,
  onChange,
  me,
  recent,
  optional = false,
  extra,
  aboveList,
  customList,
  belowList,
  finalFocusRef,
}: SplitPeopleSheetProps): JSX.Element {
  const t = useT();
  const [query, setQuery] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);

  const byId = new Map(people.map((p) => [p.id, p]));
  // Chips follow the order people were added (a Set keeps insertion order), so the newest sits next to the text box
  // and Backspace takes it off. Ids of people no longer offered are skipped.
  const chips = [...chosen].map((id) => byId.get(id)).filter((p): p is PersonView => p !== undefined);
  const n = chips.length;
  const total = people.length;

  const shown = (p: PersonView) => (p.id === me ? t('splitBetween.you') : p.name);

  const toggle = (id: string, on: boolean) => {
    const next = new Set(chosen);
    if (on) {
      next.add(id);
    } else {
      next.delete(id);
    }
    onChange(next);
  };

  const clearAll = () => onChange(new Set());
  const addEveryone = () => onChange(new Set([...chips.map((p) => p.id), ...people.map((p) => p.id)]));
  const applyGroup = (g: RecentGroup) => onChange(new Set(g.people));

  const typed = query.trim() !== '';
  const suggestions = people.filter((p) => !chosen.has(p.id) && matchesWordStart(query, p.name));
  const alreadyIn = typed ? chips.filter((p) => matchesWordStart(query, p.name)) : [];

  const matchingCandidates =
    extra && typed
      ? extra.candidates.filter((c) => matchesWordStart(query, c.name)).slice(0, 5)
      : [];

  const showAddName =
    extra &&
    typed &&
    !people.some((p) => normalizeName(p.name) === normalizeName(query));

  const handlePickCandidate = async (candidateId: string) => {
    if (isBusy || !extra) return;
    setIsBusy(true);
    setAddError(null);
    try {
      const newId = await extra.onPickCandidate(candidateId);
      onChange(new Set([...chosen, newId]));
      setQuery('');
      inputRef.current?.focus();
    } catch {
      setAddError(t('quick.addFailed'));
    } finally {
      setIsBusy(false);
    }
  };

  const handleAddName = async () => {
    if (isBusy || !extra) return;
    setIsBusy(true);
    setAddError(null);
    try {
      const newId = await extra.onAddName(query.trim());
      onChange(new Set([...chosen, newId]));
      setQuery('');
      inputRef.current?.focus();
    } catch {
      setAddError(t('quick.addFailed'));
    } finally {
      setIsBusy(false);
    }
  };

  const add = (id: string) => {
    toggle(id, true);
    setQuery('');
    inputRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (customList) {
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Only a typed name picks someone: Enter on an empty field is the phone keyboard closing, and Enter while a
      // Vietnamese input method is still composing a word is not a choice yet.
      if (typed && !e.nativeEvent.isComposing) {
        // The first row on screen: a match, else someone from a group, else "Add … as a new person".
        if (suggestions[0]) add(suggestions[0].id);
        else if (matchingCandidates[0]) void handlePickCandidate(matchingCandidates[0].id);
        else if (showAddName) void handleAddName();
      }
    } else if (e.key === 'Backspace' && query === '' && n > 0) {
      toggle(chips[n - 1]!.id, false);
    }
  };

  // A new search each time the sheet opens.
  useEffect(() => {
    if (!open) {
      setQuery('');
      setAddError(null);
    }
  }, [open]);

  // The text box comes after the chips in a field that stops at about three lines: keep it scrolled to the end so the
  // text box is always in view, on open and whenever a chip comes or goes.
  const chipKey = chips.map((p) => p.id).join(' ');
  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (field) field.scrollTop = field.scrollHeight;
  }, [open, chipKey]);

  // The sheet's content mounts a render after `open` turns true (Radix portal), so also scroll when the field attaches.
  const attachField = useCallback((field: HTMLDivElement | null) => {
    fieldRef.current = field;
    if (field) field.scrollTop = field.scrollHeight;
  }, []);

  const displayedRecent = recent.slice(0, 3);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('splitSheet.title')}
      className="fsl-split-sheet"
      finalFocusRef={finalFocusRef}
      footer={
        <div className="fsl-split-sheet__footer">
          <Button variant="primary" block onClick={onClose}>
            {t('splitSheet.done')}
          </Button>
        </div>
      }
    >
      {displayedRecent.length > 0 && (
        <section className={cn('fsl-split-sheet__recent', 'mb-4')}>
          <h3 className={cn('fsl-split-sheet__section-title', 'm-0 mb-2 text-xs leading-4 font-semibold tracking-wider uppercase text-muted-foreground')}>
            {t('splitSheet.recent')}
          </h3>
          <ul className={cn('fsl-split-sheet__recent-list', 'm-0 p-0 list-none flex flex-col gap-2')}>
            {displayedRecent.map((g) => {
              const groupPeople = g.people
                .map((id) => byId.get(id))
                .filter((p): p is PersonView => p !== undefined);
              const rest = groupPeople.length - 3;
              const names =
                groupPeople.slice(0, 3).map(shown).join(', ') +
                (rest > 0 ? ' ' + t('splitSheet.more', { n: rest }) : '');

              return (
                <li
                  key={g.expenseId}
                  className={cn(
                    'fsl-split-sheet__recent-row',
                    'flex items-center gap-3 min-h-14 px-3 py-2 border border-border rounded-xl bg-card',
                  )}
                >
                  <span className={cn('fsl-split-sheet__stack', 'flex shrink-0 -space-x-2')} aria-hidden="true">
                    {groupPeople.slice(0, 3).map((p) => (
                      <Avatar key={p.id} name={p.name} avatarUrl={p.avatarUrl} size="sm" className="ring-2 ring-card" />
                    ))}
                  </span>
                  <span className={cn('fsl-split-sheet__recent-text', 'flex flex-col flex-1 min-w-0')}>
                    <span className={cn('fsl-split-sheet__recent-title', 'text-base leading-normal font-medium text-foreground truncate')}>
                      {g.description}
                    </span>
                    <span className={cn('fsl-split-sheet__recent-meta', 'text-sm leading-5 text-muted-foreground truncate')}>
                      {t('splitSheet.recentMeta', {
                        date: formatDay(g.spentOn),
                        n: g.people.length,
                        names,
                      })}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    className={cn('fsl-split-sheet__use', 'shrink-0 min-h-11 px-4')}
                    aria-label={t('splitSheet.useAria', { description: g.description })}
                    onClick={() => applyGroup(g)}
                  >
                    {t('splitSheet.use')}
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className={cn('fsl-split-sheet__search', 'sticky top-[-1rem] z-1 -mx-4 px-4 py-2 bg-card')}>
        {!customList && (
          <div className={cn('fsl-split-sheet__toolbar', 'flex items-center justify-between gap-3 min-h-11 mb-2')}>
            <span className={cn('fsl-split-sheet__count', 'text-sm text-muted-foreground tabular-nums')}>
              {t('splitSheet.count', { n, total })}
            </span>
            <span className={cn('fsl-split-sheet__actions', 'flex gap-1')}>
              {n > 0 && (
                <button
                  type="button"
                  className={cn(
                    'fsl-split-sheet__link',
                    'min-h-11 px-2 border-0 rounded-sm bg-transparent text-primary text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                  )}
                  onClick={clearAll}
                >
                  {t('splitSheet.clearAll')}
                </button>
              )}
              {n < total && (
                <button
                  type="button"
                  className={cn(
                    'fsl-split-sheet__link',
                    'min-h-11 px-2 border-0 rounded-sm bg-transparent text-primary text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer',
                  )}
                  onClick={addEveryone}
                >
                  {t('splitSheet.addEveryone')}
                </button>
              )}
            </span>
          </div>
        )}

        <div
          ref={attachField}
          className={cn(
            'fsl-split-sheet__field',
            'flex flex-wrap items-center gap-2 min-h-12 max-h-[7.5rem] overflow-y-auto p-2 border border-border rounded-xl bg-card cursor-text focus-within:border-primary focus-within:ring-2 focus-within:ring-ring',
          )}
          onClick={() => inputRef.current?.focus()}
        >
          {!customList && chips.map((p) => (
            <span
              key={p.id}
              className={cn(
                'fsl-split-sheet__chip',
                'inline-flex items-center gap-1 max-w-full h-8 pl-1 pr-1 rounded-full bg-secondary text-secondary-foreground text-sm font-medium',
              )}
            >
              <Avatar name={p.name} avatarUrl={p.avatarUrl} size="sm" />
              <span className={cn('fsl-split-sheet__chip-name', 'truncate')}>{shown(p)}</span>
              <button
                type="button"
                className={cn(
                  'fsl-split-sheet__chip-remove',
                  'relative inline-flex items-center justify-center shrink-0 size-7 p-0 border-0 rounded-full bg-transparent text-inherit cursor-pointer hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                )}
                aria-label={t('splitSheet.remove', { name: p.name })}
                onMouseDown={keepSearchFocus}
                onClick={() => toggle(p.id, false)}
              >
                <Icon name="x" size={14} />
              </button>
            </span>
          ))}
          <input
            ref={inputRef}
            type="text"
            className={cn(
              'fsl-split-sheet__input',
              'flex-1 min-w-24 min-h-8 px-1 border-0 outline-none bg-transparent text-foreground text-base leading-normal placeholder:text-muted-foreground focus-visible:ring-0',
            )}
            aria-label={t('splitSheet.searchLabel')}
            placeholder={t('splitSheet.searchPlaceholder')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setAddError(null);
            }}
            onKeyDown={onKeyDown}
            autoComplete="off"
          />
        </div>

        {!customList && n === 0 && !optional && (
          <p role="alert" className={cn('fsl-split-sheet__error', 'mt-2 text-sm leading-5 text-danger')}>
            {t('splitError.NO_PARTICIPANTS')}
          </p>
        )}
      </div>

      {aboveList?.(query)}

      {customList ? (
        customList(query)
      ) : (
        <>
          <p role="status" aria-live="polite" className={cn('fsl-split-sheet__sr-only', 'sr-only')}>
            {typed ? t('splitSheet.matches', { n: suggestions.length }) : ''}
          </p>

      {suggestions.length > 0 ? (
        <ul className={cn('fsl-split-sheet__suggestions', 'mt-2 p-0 list-none divide-y divide-border')}>
          {suggestions.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className={cn(
                  'fsl-split-sheet__suggestion',
                  'flex items-center gap-3 w-full min-h-12 px-2 py-1 border-0 bg-transparent text-foreground text-left cursor-pointer hover:bg-muted/50 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                )}
                aria-label={t('splitSheet.add', { name: p.name })}
                onMouseDown={keepSearchFocus}
                onClick={() => add(p.id)}
              >
                <Avatar name={p.name} avatarUrl={p.avatarUrl} size="sm" />
                <span className={cn('fsl-split-sheet__name', 'flex-1 min-w-0 truncate text-foreground font-medium')}>{p.name}</span>
                {p.status === 'left' && <Pill tone="neutral">{t('people.leftBadge')}</Pill>}
                <Icon name="plus" size={18} className="text-primary shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      ) : alreadyIn.length > 0 ? (
        <p className={cn('fsl-split-sheet__empty', 'mt-3 text-sm leading-5 text-muted-foreground')}>
          {t('splitSheet.alreadyIn', { names: alreadyIn.map(shown).join(', ') })}
        </p>
      ) : n === total ? (
        <p className={cn('fsl-split-sheet__empty', 'mt-3 text-sm leading-5 text-muted-foreground')}>
          {t('splitSheet.allChosen')}
        </p>
      ) : !extra ? (
        <p className={cn('fsl-split-sheet__empty', 'mt-3 text-sm leading-5 text-muted-foreground')}>
          {t('splitSheet.noMatch', { q: query.trim() })}
        </p>
      ) : null}

      {extra && typed && (
        <div className="fsl-split-sheet__extra mt-4 flex flex-col gap-3">
          {matchingCandidates.length > 0 && (
            <section className={cn('fsl-split-sheet__groups')}>
              <h3 className={cn('fsl-split-sheet__section-title', 'm-0 mb-2 text-xs leading-4 font-semibold tracking-wider uppercase text-muted-foreground')}>
                {t('quick.fromGroups')}
              </h3>
              <ul className={cn('fsl-split-sheet__groups-list', 'm-0 p-0 list-none divide-y divide-border')}>
                {matchingCandidates.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      disabled={isBusy}
                      data-testid={`candidate-${c.id}`}
                      className={cn(
                        'fsl-split-sheet__candidate',
                        'flex items-center justify-between gap-3 w-full min-h-11 px-2 py-1 border-0 bg-transparent text-foreground text-left cursor-pointer hover:bg-muted/50 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed',
                      )}
                      onMouseDown={keepSearchFocus}
                      onClick={() => void handlePickCandidate(c.id)}
                    >
                      <span className={cn('fsl-split-sheet__candidate-name', 'font-medium truncate')}>{c.name}</span>
                      <span className={cn('fsl-split-sheet__candidate-meta', 'text-sm text-muted-foreground shrink-0')}>{c.meta}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {showAddName && (
            <button
              type="button"
              disabled={isBusy}
              data-testid="split-add-name"
              className={cn(
                'fsl-split-sheet__add-name',
                'flex items-center gap-2 w-full min-h-11 px-2 py-2 border-0 bg-transparent text-primary text-left text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
              )}
              onMouseDown={keepSearchFocus}
              onClick={() => void handleAddName()}
            >
              <Icon name="plus" size={18} className="shrink-0" />
              <span>{t('quick.addName', { name: query.trim() })}</span>
            </button>
          )}

          {addError && (
            <p role="alert" className={cn('fsl-split-sheet__add-error', 'm-0 text-sm text-danger')}>
              {addError}
            </p>
          )}
        </div>
      )}
        </>
      )}
      {belowList}
    </Sheet>
  );
}
