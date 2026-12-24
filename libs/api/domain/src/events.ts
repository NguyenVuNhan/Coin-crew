import { type EventDef, eventMatchEnd, foldForSearch } from '@cc/core';

function formatDdmmyy(ymd: string): string {
  const [y = '', m = '', d = ''] = ymd.split('-');
  return `${d}${m}${y.slice(-2)}`;
}

/**
 * Returns every event whose `groupIds` include `share.tripId`, `countsFrom <= date`,
 * and (`matchEnd === null || date <= matchEnd`), sorted by `start` ascending.
 */
export function eventsForShare(
  events: EventDef[],
  share: { tripId: string; date: string },
): EventDef[] {
  return events
    .filter((e) => {
      if (!e.groupIds.includes(share.tripId)) return false;
      if (share.date < e.countsFrom) return false;
      const matchEnd = eventMatchEnd(e);
      return matchEnd === null || share.date <= matchEnd;
    })
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

/** Builds a generated tag name from an event's name and dates: `<slug>-<ddmmyy>[-<ddmmyy>]`. */
export function eventTagName(name: string, start: string, end: string | null): string {
  const folded = foldForSearch(name).replace(/[^a-z0-9]/g, '');
  const base = folded.length > 0 ? folded : 'event';
  const startPart = formatDdmmyy(start);
  if (end === null) {
    return `${base}-${startPart}`;
  }
  return `${base}-${startPart}-${formatDdmmyy(end)}`;
}

/** Returns `base` if not in `taken` (case-insensitively), else `base-2`, `base-3`, etc. */
export function uniqueTagName(base: string, taken: Iterable<string>): string {
  const takenLower = new Set<string>();
  for (const name of taken) {
    takenLower.add(name.toLowerCase());
  }
  if (!takenLower.has(base.toLowerCase())) {
    return base;
  }
  let n = 2;
  while (takenLower.has(`${base}-${n}`.toLowerCase())) {
    n++;
  }
  return `${base}-${n}`;
}
