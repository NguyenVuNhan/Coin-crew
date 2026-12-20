const MS_PER_DAY = 86_400_000;
const RECENT_DAYS = 90;
const DEFAULT_LIMIT = 5;

export interface NoteUse {
  note: string;
  categoryId: string | null;
  destinationId: string | null; // group trip id, person key, or null for personal
  date: string; // 'YYYY-MM-DD'
}

export interface NoteSuggestion {
  note: string;
  uses: number;
  categoryId: string | null;
}

/** Normalise a note for accent-insensitive, whitespace-collapsed matching. */
export function foldNote(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function parseUtcDayMs(yyyyMmDd: string): number {
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return Number.NaN;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return Number.NaN;
  return Date.UTC(y, m - 1, d);
}

function daysBetween(a: string, b: string): number {
  const msA = parseUtcDayMs(a);
  const msB = parseUtcDayMs(b);
  if (Number.isNaN(msA) || Number.isNaN(msB)) return Number.POSITIVE_INFINITY;
  return Math.abs(msB - msA) / MS_PER_DAY;
}

interface CategoryStats {
  count: number;
  latestDate: string;
  latestIndex: number;
}

interface MergedNote {
  folded: string;
  note: string;
  latestDate: string;
  uses: number;
  score: number;
  matchesEmptyFilter: boolean;
  categories: Map<string, CategoryStats>;
}

function pickCategory(categories: Map<string, CategoryStats>): string | null {
  let bestId: string | null = null;
  let best: CategoryStats | null = null;

  for (const [id, stats] of categories) {
    if (
      !best ||
      stats.count > best.count ||
      (stats.count === best.count &&
        (stats.latestDate > best.latestDate ||
          (stats.latestDate === best.latestDate && stats.latestIndex > best.latestIndex)))
    ) {
      bestId = id;
      best = stats;
    }
  }

  return bestId;
}

/** Suggest previously used notes ranked by frequency, recency, category, and destination. */
export function suggestNotes(args: {
  pool: readonly NoteUse[];
  query: string;
  categoryId: string | null;
  destinationId: string | null;
  today: string; // 'YYYY-MM-DD'
  limit?: number; // default 5
}): NoteSuggestion[] {
  const limit = args.limit ?? DEFAULT_LIMIT;
  if (limit <= 0) return [];

  const q = foldNote(args.query);
  const hasEmptyFilter = args.categoryId !== null || args.destinationId !== null;
  const groups = new Map<string, MergedNote>();

  for (let i = 0; i < args.pool.length; i++) {
    const use = args.pool[i];
    if (!use) continue;
    const trimmed = use.note.trim();
    if (!trimmed) continue;

    const folded = foldNote(trimmed);
    if (!folded) continue;

    const recencyWeight = daysBetween(use.date, args.today) <= RECENT_DAYS ? 2 : 1;
    const categoryMatch = args.categoryId !== null && use.categoryId === args.categoryId;
    const destinationMatch = args.destinationId !== null && use.destinationId === args.destinationId;
    const weight = recencyWeight * (categoryMatch ? 2 : 1) * (destinationMatch ? 2 : 1);
    const matchesUseFilter = !hasEmptyFilter || categoryMatch || destinationMatch;

    let group = groups.get(folded);
    if (!group) {
      group = {
        folded,
        note: trimmed,
        latestDate: use.date,
        uses: 0,
        score: 0,
        matchesEmptyFilter: false,
        categories: new Map(),
      };
      groups.set(folded, group);
    }

    group.uses += 1;
    group.score += weight;
    if (matchesUseFilter) group.matchesEmptyFilter = true;

    if (use.date >= group.latestDate) {
      group.latestDate = use.date;
      group.note = trimmed;
    }

    if (use.categoryId !== null) {
      const prev = group.categories.get(use.categoryId);
      if (!prev) {
        group.categories.set(use.categoryId, { count: 1, latestDate: use.date, latestIndex: i });
      } else {
        prev.count += 1;
        if (use.date >= prev.latestDate) {
          prev.latestDate = use.date;
          prev.latestIndex = i;
        }
      }
    }
  }

  const matched: MergedNote[] = [];
  for (const group of groups.values()) {
    if (!q) {
      if (group.matchesEmptyFilter) matched.push(group);
    } else {
      if (group.folded === q) continue;
      if (group.folded.startsWith(q) || group.folded.includes(' ' + q)) {
        matched.push(group);
      }
    }
  }

  matched.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.uses !== a.uses) return b.uses - a.uses;
    return a.note.localeCompare(b.note, 'vi');
  });

  return matched.slice(0, limit).map((g) => ({
    note: g.note,
    uses: g.uses,
    categoryId: pickCategory(g.categories),
  }));
}
