import { useDeferredValue, useMemo } from 'react';
import {
  foldNote,
  suggestNotes,
  type GroupListQuery,
  type NoteSuggestion,
  type NoteUse,
} from '@cc/core';
import { useCopyGroupRows } from '@cc/web-data-access/txCopy/groupCopy';
import { useTxCopy } from '@cc/web-data-access/txCopy/hooks';
import { useT } from '@cc/web-i18n';
import { todayLocal } from '@cc/web-util/localDate';

const ALL_GROUP_ROWS_QUERY: GroupListQuery = {
  from: '1970-01-01',
  to: '9999-12-31',
  groups: 'show',
};

export interface UseNoteSuggestionsArgs {
  query: string;
  categoryId: string | null;
  categoryName: string | null;
  destinationId: string | null;
  destinationName: string | null;
  enabled: boolean;
  personalEnabled?: boolean;
  extraPool?: readonly NoteUse[];
}

export function useNoteSuggestions({
  query,
  categoryId,
  categoryName,
  destinationId,
  destinationName,
  enabled,
  personalEnabled,
  extraPool,
}: UseNoteSuggestionsArgs): { suggestions: NoteSuggestion[]; heading: string } {
  const t = useT();
  const personal = personalEnabled ?? enabled;
  const { status: txStatus, snapshot: txSnapshot } = useTxCopy({ enabled: personal });
  const { groupRows, ready: groupReady } = useCopyGroupRows(ALL_GROUP_ROWS_QUERY, { enabled: personal });
  const deferredQuery = useDeferredValue(query);

  const pool = useMemo<NoteUse[]>(() => {
    const uses: NoteUse[] = [];
    const seenIds = new Set<string>();
    const groupFallbackCounts = new Map<string, number>();
    const fallbackKey = (note: string, date: string, destId: string | null) =>
      `${foldNote(note)}\0${date}\0${destId ?? ''}`;

    if (txStatus === 'ready' && txSnapshot) {
      for (const entry of txSnapshot.entries) {
        if (!entry.note || !entry.note.trim()) continue;
        const idKey = entry.id ? `entry:${entry.id}` : `entry:${fallbackKey(entry.note, entry.date, null)}:${entry.amount}`;
        if (seenIds.has(idKey)) continue;
        seenIds.add(idKey);
        uses.push({
          note: entry.note,
          categoryId: entry.categoryId,
          destinationId: null,
          date: entry.date,
        });
      }
    }

    if (groupReady && groupRows) {
      for (const row of groupRows) {
        if (!row.title || !row.title.trim()) continue;
        // The caller's own pool (the group form's expenses) is the source for that group: its category keys
        // are the group's, not the Book's per-user ids, so a pick can fill the group's category.
        if (extraPool && destinationId && row.tripId === destinationId) continue;
        const sourceId = row.id || row.rootId;
        const idKey = sourceId
          ? `group:${sourceId}`
          : `group:${fallbackKey(row.title, row.date, row.tripId)}:${row.total}`;
        if (seenIds.has(idKey)) continue;
        seenIds.add(idKey);

        const fKey = fallbackKey(row.title, row.date, row.tripId);
        groupFallbackCounts.set(fKey, (groupFallbackCounts.get(fKey) ?? 0) + 1);

        uses.push({
          note: row.title,
          categoryId: row.link?.categoryId ?? null,
          destinationId: row.tripId,
          date: row.date,
        });
      }
    }

    if (extraPool) {
      for (const item of extraPool) {
        if (!item.note || !item.note.trim()) continue;
        const fKey = fallbackKey(item.note, item.date, item.destinationId);
        const remaining = groupFallbackCounts.get(fKey) ?? 0;
        if (remaining > 0) {
          groupFallbackCounts.set(fKey, remaining - 1);
          continue;
        }
        uses.push(item);
      }
    }

    return uses;
  }, [txStatus, txSnapshot, groupReady, groupRows, extraPool, destinationId]);

  const suggestions = useMemo<NoteSuggestion[]>(() => {
    if (!enabled) return [];
    return suggestNotes({
      pool,
      query: deferredQuery,
      categoryId,
      destinationId,
      today: todayLocal(),
    });
  }, [enabled, pool, deferredQuery, categoryId, destinationId]);

  const trimmedQuery = query.trim();
  const heading = trimmedQuery
    ? t('entry.noteSuggestMatch', { q: trimmedQuery })
    : destinationName
      ? t('entry.noteSuggestUsualGroup', { name: destinationName })
      : categoryName
        ? t('entry.noteSuggestUsualCategory', { name: categoryName })
        : t('entry.noteSuggestUsual');

  return { suggestions, heading };
}
