/**
 * Attendance reliability scores for sport groups (#87).
 * Pure functions: presence (regular ↔ rare), reliability (no-shows), guests brought,
 * labels, and the plan-form turnout estimate. Spec: docs/superpowers/specs/2026-11-13-attendance-reliability-design.md
 */

export const ATTENDANCE = {
  joinBase: 0.08,
  joinStep: 0.04,
  joinCap: 0.35,
  skipBase: 0.2,
  skipGrowth: 1.5,
  skipCap: 0.6,
  presenceStart: 30,
  reliabilityStart: 80,
  guestDecay: 0.8,
  regularAt: 75,
  rareAt: 20,
  flakyAt: 50,
  minSessions: 5,
  newcomerChance: 0.8,
} as const;

export interface AttendanceScore {
  participantId: string;
  presence: number;
  reliability: number;
  guest: number;
  presenceJoinStreak: number;
  presenceSkipStreak: number;
  reliabilityJoinStreak: number;
  reliabilitySkipStreak: number;
  sessionsSeen: number;
  sessionsPlanned: number;
  timesPlayed: number;
  guestsTotal: number;
  lastPlayedOn: string | null;
  lastSessionRoot: string | null;
  lastBack: boolean;
  lastReturnGap: number;
  lastEndedNoShowStreak: number;
}

export type AttendanceLabel = 'new' | 'regular' | 'rare' | 'flaky' | 'topGuest' | 'back';

export function newScore(participantId: string): AttendanceScore {
  return {
    participantId,
    presence: ATTENDANCE.presenceStart,
    reliability: ATTENDANCE.reliabilityStart,
    guest: 0,
    presenceJoinStreak: 0,
    presenceSkipStreak: 0,
    reliabilityJoinStreak: 0,
    reliabilitySkipStreak: 0,
    sessionsSeen: 0,
    sessionsPlanned: 0,
    timesPlayed: 0,
    guestsTotal: 0,
    lastPlayedOn: null,
    lastSessionRoot: null,
    lastBack: false,
    lastReturnGap: 0,
    lastEndedNoShowStreak: 0,
  };
}

export const isNewcomer = (s: AttendanceScore) => s.sessionsSeen < ATTENDANCE.minSessions;

/** Slots weighted by reliability ÷ 100 (newcomers at `newcomerChance`); buckets count slots. */
export function turnoutEstimate(
  entries: { participantId: string; slots: number }[],
  scores: ReadonlyMap<string, AttendanceScore>,
): { likely: number; total: number; sure: number; unsure: number; flaky: number } {
  let likely = 0;
  let total = 0;
  let sure = 0;
  let unsure = 0;
  let flaky = 0;
  for (const e of entries) {
    const s = scores.get(e.participantId);
    total += e.slots;
    if (!s || isNewcomer(s)) {
      likely += e.slots * ATTENDANCE.newcomerChance;
      sure += e.slots;
      continue;
    }
    likely += e.slots * (s.reliability / 100);
    if (s.reliability >= ATTENDANCE.regularAt) sure += e.slots;
    else if (s.reliability <= ATTENDANCE.flakyAt && s.sessionsPlanned >= ATTENDANCE.minSessions) flaky += e.slots;
    else unsure += e.slots;
  }
  return { likely: Math.round(likely), total, sure, unsure, flaky };
}
