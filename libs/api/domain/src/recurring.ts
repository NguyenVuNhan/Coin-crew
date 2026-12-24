import {
  addDaysUtc,
  daysInMonthUtc,
  formatYmd,
  isoWeekdayUtc,
  nextOccurrenceAfter,
  normalizedWeekdays,
  occurrencesBetween,
  parseYmd,
  type RecurringRuleView,
  type RecurringSchedule,
  shiftYearMonth,
} from '@cc/core';

export type CheckInPolicy =
  | { kind: 'every' }
  | {
      kind: 'after';
      askAfterDays: number;
      graceDays: number | null;
      graceOccurrences: number | null;
    };

export interface RunInput {
  rule: Pick<RecurringRuleView, 'schedule' | 'askMe' | 'status' | 'nextDueOn' | 'lastConfirmedOn'>;
  today: string;
  waitingOccurrences: number;
  openCheckIn: { createdOn: string; occurrencesSince: number } | null;
  maxOccurrences: number;
}

export interface RunPlan {
  record: string[];
  wait: string[];
  nextDueOn: string | null;
  openCheckIn: boolean;
  pause: 'checkin' | 'waiting' | null;
}
const MAX_WAITING_BEFORE_PAUSE = 3;

export function intervalDays(s: RecurringSchedule): number {
  const every = Math.max(1, Math.trunc(s.every));
  if (s.unit === 'day') return every;
  if (s.unit === 'week') {
    const count = normalizedWeekdays(s).length;
    return (7 * every) / count;
  }
  if (s.unit === 'month') return 30 * every;
  return 365 * every;
}

export function checkInPolicy(s: RecurringSchedule): CheckInPolicy {
  const days = intervalDays(s);
  if (days < 7) {
    return { kind: 'after', askAfterDays: 30, graceDays: 14, graceOccurrences: null };
  }
  if (days < 28) {
    return { kind: 'after', askAfterDays: 60, graceDays: null, graceOccurrences: 3 };
  }
  if (days < 365) {
    return { kind: 'after', askAfterDays: 182, graceDays: null, graceOccurrences: 3 };
  }
  return { kind: 'every' };
}

export function planRuleRun(input: RunInput): RunPlan {
  const { rule, today, waitingOccurrences, openCheckIn, maxOccurrences } = input;
  if (rule.status !== 'active' || rule.nextDueOn === null) {
    return {
      record: [],
      wait: [],
      nextDueOn: rule.nextDueOn,
      openCheckIn: false,
      pause: null,
    };
  }

  const allDue =
    rule.nextDueOn <= today ? occurrencesBetween(rule.schedule, rule.nextDueOn, today) : [];
  const dates = maxOccurrences > 0 ? allDue.slice(0, maxOccurrences) : [];
  const policy = checkInPolicy(rule.schedule);

  if (rule.askMe || policy.kind === 'every') {
    const slots = Math.max(0, MAX_WAITING_BEFORE_PAUSE - waitingOccurrences);
    const wait = dates.slice(0, slots);
    const pause: 'waiting' | null =
      waitingOccurrences + wait.length >= MAX_WAITING_BEFORE_PAUSE ? 'waiting' : null;
    const nextDueOn =
      wait.length > 0 ? nextOccurrenceAfter(rule.schedule, wait[wait.length - 1]!) : rule.nextDueOn;

    return {
      record: [],
      wait,
      nextDueOn,
      openCheckIn: false,
      pause,
    };
  }

  // Automatic rule with policy.kind === 'after'
  let record: string[] = dates;
  let pause: 'checkin' | null = null;
  let shouldOpenCheckIn = false;

  if (openCheckIn === null) {
    const checkInDueOn = addDaysUtc(rule.lastConfirmedOn, policy.askAfterDays);
    shouldOpenCheckIn = today >= checkInDueOn;
  } else {
    if (policy.graceDays !== null) {
      const graceDeadline = addDaysUtc(openCheckIn.createdOn, policy.graceDays);
      if (today >= graceDeadline) {
        record = dates.filter((d) => d < graceDeadline);
        pause = 'checkin';
      }
    }
    if (pause === null && policy.graceOccurrences !== null) {
      // "Pauses if unanswered after N more occurrences": N are recorded, the next one pauses.
      if (openCheckIn.occurrencesSince + dates.length > policy.graceOccurrences) {
        const maxBeforePause = Math.max(0, policy.graceOccurrences - openCheckIn.occurrencesSince);
        record = dates.slice(0, maxBeforePause);
        pause = 'checkin';
      }
    }
  }

  const nextDueOn =
    record.length > 0
      ? nextOccurrenceAfter(rule.schedule, record[record.length - 1]!)
      : rule.nextDueOn;

  return {
    record,
    wait: [],
    nextDueOn,
    openCheckIn: shouldOpenCheckIn,
    pause,
  };
}

export interface RepeatCandidateRow {
  date: string;
  amount: number;
}

function isWithin10Percent(amount: number, reference: number): boolean {
  return Math.abs(amount - reference) * 10 <= reference;
}

/** rows: same user, type, category and wallet, last 100 days, including the new one. */
export function detectRepeat(
  rows: RepeatCandidateRow[],
  latest: RepeatCandidateRow,
): { schedule: RecurringSchedule; amount: number } | null {
  if (latest.amount <= 0) return null;

  const matching = rows.filter((r) => isWithin10Percent(r.amount, latest.amount));
  const [ly, lm, ld] = parseYmd(latest.date);

  // Monthly: one row in each of the last 3 calendar months (including the latest's)
  // within ±3 days of the latest's day.
  let monthlyMatch = true;
  for (let delta = 0; delta >= -2; delta--) {
    const [ty, tm] = shiftYearMonth(ly, lm, delta);
    const targetDay = Math.min(ld, daysInMonthUtc(ty, tm));
    const found = matching.some((r) => {
      const [ry, rm, rd] = parseYmd(r.date);
      return ry === ty && rm === tm && Math.abs(rd - targetDay) <= 3;
    });
    if (!found) {
      monthlyMatch = false;
      break;
    }
  }

  if (monthlyMatch) {
    const [nextY, nextM] = shiftYearMonth(ly, lm, 1);
    const nextDay = Math.min(ld, daysInMonthUtc(nextY, nextM));
    return {
      schedule: {
        unit: 'month',
        every: 1,
        monthDay: ld,
        startDate: formatYmd(nextY, nextM, nextDay),
        end: { kind: 'never' },
      },
      amount: latest.amount,
    };
  }

  // Weekly: one row on the latest's weekday in each of the last 4 weeks.
  const matchingDates = new Set(matching.map((r) => r.date));
  let weeklyMatch = true;
  for (let w = 0; w < 4; w++) {
    if (!matchingDates.has(addDaysUtc(latest.date, -7 * w))) {
      weeklyMatch = false;
      break;
    }
  }

  if (weeklyMatch) {
    return {
      schedule: {
        unit: 'week',
        every: 1,
        weekdays: [isoWeekdayUtc(latest.date)],
        startDate: addDaysUtc(latest.date, 7),
        end: { kind: 'never' },
      },
      amount: latest.amount,
    };
  }

  return null;
}
