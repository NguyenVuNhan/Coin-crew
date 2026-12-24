import type { RecurringRuleView } from './api-types';
import { addDaysUtc, daysInMonthUtc, diffDaysUtc, formatYmd, parseYmd, shiftYearMonth } from './ymd';
export type { RecurringRuleView, PlannedKind, PlannedItemView } from './api-types';

export type RepeatUnit = 'day' | 'week' | 'month' | 'year';

export type RepeatEnd =
  | { kind: 'never' }
  | { kind: 'count'; count: number }
  | { kind: 'date'; date: string };

export interface RecurringSchedule {
  unit: RepeatUnit;
  every: number;
  weekdays?: number[];
  monthDay?: number | 'last';
  startDate: string;
  end: RepeatEnd;
}

export type RecurringType = 'expense' | 'income' | 'transfer' | 'buy';

export interface RecurringDraft {
  type: RecurringType;
  walletId: string;
  toWalletId?: string;
  amount: number;
  amountReceived?: number;
  categoryId?: string;
  assetId?: string;
  tags: string[];
  note: string | null;
  excludeFromReports?: boolean;
}

export interface UpcomingItem {
  ruleId: string;
  date: string;
  draft: RecurringDraft;
  approximate: boolean;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

// --- Pure UTC Date Helpers ---

/** ISO weekday: 1 = Mon ... 7 = Sun. */
export function isoWeekdayUtc(ymd: string): number {
  const [y, m, d] = parseYmd(ymd);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

export function normalizedWeekdays(s: RecurringSchedule): number[] {
  if (s.weekdays && s.weekdays.length > 0) {
    const unique = Array.from(
      new Set(s.weekdays.map((w) => Math.trunc(w)).filter((w) => w >= 1 && w <= 7)),
    );
    if (unique.length > 0) {
      unique.sort((a, b) => a - b);
      return unique;
    }
  }
  return [isoWeekdayUtc(s.startDate)];
}

// --- Public Functions ---

/** UTC+7 (Vietnam) calendar date in YYYY-MM-DD. */
export function vnDate(now: Date): string {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  return formatYmd(vn.getUTCFullYear(), vn.getUTCMonth() + 1, vn.getUTCDate());
}

function collectOccurrences(
  s: RecurringSchedule,
  from: string,
  upper: string | null,
  limit: number | null,
): string[] {
  if (limit !== null && limit <= 0) return [];
  if (s.end.kind === 'count' && s.end.count <= 0) return [];

  const effectiveUpper =
    s.end.kind === 'date'
      ? upper === null || s.end.date < upper
        ? s.end.date
        : upper
      : upper;

  if (effectiveUpper !== null && (effectiveUpper < from || effectiveUpper < s.startDate)) {
    return [];
  }

  const every = Math.max(1, Math.trunc(s.every));
  const maxCount = s.end.kind === 'count' ? Math.trunc(s.end.count) : null;
  const out: string[] = [];

  if (s.unit === 'day') {
    let k = from <= s.startDate ? 0 : Math.ceil(diffDaysUtc(s.startDate, from) / every);
    while (true) {
      if (maxCount !== null && k >= maxCount) break;
      const cand = addDaysUtc(s.startDate, k * every);
      if (effectiveUpper !== null && cand > effectiveUpper) break;
      if (cand >= from) {
        out.push(cand);
        if (limit !== null && out.length >= limit) break;
      }
      k++;
    }
    return out;
  }

  if (s.unit === 'week') {
    const weekdays = normalizedWeekdays(s);
    const startWd = isoWeekdayUtc(s.startDate);
    const week0Monday = addDaysUtc(s.startDate, -(startWd - 1));
    const week0ValidCount = weekdays.filter((wd) => wd >= startWd).length;
    const perWeek = weekdays.length;

    const daysFromWeek0 = diffDaysUtc(week0Monday, from);
    let w = daysFromWeek0 <= 0 ? 0 : Math.floor(daysFromWeek0 / (every * 7));

    while (true) {
      const monday = addDaysUtc(week0Monday, w * every * 7);
      let week0Index = 0;
      for (let j = 0; j < perWeek; j++) {
        const wd = weekdays[j]!;
        const cand = addDaysUtc(monday, wd - 1);
        if (cand < s.startDate) continue;

        const occNum = w === 0 ? ++week0Index : week0ValidCount + (w - 1) * perWeek + (j + 1);
        if (maxCount !== null && occNum > maxCount) return out;
        if (effectiveUpper !== null && cand > effectiveUpper) return out;

        if (cand >= from) {
          out.push(cand);
          if (limit !== null && out.length >= limit) return out;
        }
      }
      w++;
    }
  }

  if (s.unit === 'month') {
    const [y0, m0, d0] = parseYmd(s.startDate);
    const monthDate = (k: number): string => {
      const [yk, mk] = shiftYearMonth(y0, m0, k * every);
      const maxD = daysInMonthUtc(yk, mk);
      const day =
        s.monthDay === 'last'
          ? maxD
          : Math.min(Math.max(1, Math.trunc(s.monthDay ?? d0)), maxD);
      return formatYmd(yk, mk, day);
    };

    const firstK = monthDate(0) < s.startDate ? 1 : 0;
    const [yf, mf] = parseYmd(from);
    const monthsDiff = (yf - y0) * 12 + (mf - m0);
    let k = monthsDiff <= 0 ? firstK : Math.max(firstK, Math.floor(monthsDiff / every));

    while (true) {
      const occNum = k - firstK + 1;
      if (maxCount !== null && occNum > maxCount) break;
      const cand = monthDate(k);
      if (effectiveUpper !== null && cand > effectiveUpper) break;
      if (cand >= from) {
        out.push(cand);
        if (limit !== null && out.length >= limit) break;
      }
      k++;
    }
    return out;
  }

  // unit === 'year'
  const [y0, m0, d0] = parseYmd(s.startDate);
  const [yf] = parseYmd(from);
  const yearsDiff = yf - y0;
  let k = yearsDiff <= 0 ? 0 : Math.floor(yearsDiff / every);

  while (true) {
    if (maxCount !== null && k + 1 > maxCount) break;
    const yk = y0 + k * every;
    const day = Math.min(d0, daysInMonthUtc(yk, m0));
    const cand = formatYmd(yk, m0, day);
    if (effectiveUpper !== null && cand > effectiveUpper) break;
    if (cand >= from) {
      out.push(cand);
      if (limit !== null && out.length >= limit) break;
    }
    k++;
  }
  return out;
}

export function occurrencesBetween(s: RecurringSchedule, from: string, to: string): string[] {
  if (from > to) return [];
  return collectOccurrences(s, from, to, null);
}

export function nextOccurrenceAfter(s: RecurringSchedule, date: string): string | null {
  const res = collectOccurrences(s, addDaysUtc(date, 1), null, 1);
  return res[0] ?? null;
}

export function upcomingOccurrences(
  rules: RecurringRuleView[],
  today: string,
  days: number,
): UpcomingItem[] {
  if (days <= 0) return [];
  const windowFrom = addDaysUtc(today, 1);
  const windowTo = addDaysUtc(today, days);
  const items: UpcomingItem[] = [];

  for (const rule of rules) {
    if (rule.status !== 'active' || rule.nextDueOn === null) continue;
    const from = rule.nextDueOn > windowFrom ? rule.nextDueOn : windowFrom;
    if (from > windowTo) continue;

    for (const date of occurrencesBetween(rule.schedule, from, windowTo)) {
      items.push({
        ruleId: rule.id,
        date,
        draft: rule.draft,
        approximate: rule.askMe,
      });
    }
  }

  items.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.ruleId.localeCompare(b.ruleId);
  });

  return items;
}
