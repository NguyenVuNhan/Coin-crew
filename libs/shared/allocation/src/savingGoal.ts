import { occurrencesBetween, type CurrencyCode, type RecurringSchedule } from '@cc/core';

export interface GoalFacts {
  targetAmount: number;
  targetDate: string | null;
  reached: boolean;
  saved: number;
}

export interface GoalWalletRate {
  currency: CurrencyCode;
  balance: number;
  vndValue: number | null;
}

export interface GoalTrigger {
  schedule: RecurringSchedule | null;
  dayOfMonth: number | null;
}

export type GoalMode = 'finished' | 'dated' | 'undated';

export type GoalPaydayState =
  | { kind: 'finished' | 'full' | 'no_plan' | 'no_rate' | 'in_plan' | 'not_in_plan' | 'date_passed' }
  | { kind: 'dated'; amount: number; date: string };

function estimateMonthlyPaydaysLeft(today: string, dueDate: string): number {
  const [ty, tm, td] = today.split('-').map(Number);
  const [dy, dm, dd] = dueDate.split('-').map(Number);
  const months = ((dy ?? 1970) - (ty ?? 1970)) * 12 + ((dm ?? 1) - (tm ?? 1));
  return Math.max(1, months + ((dd ?? 1) >= (td ?? 1) ? 1 : 0));
}

export function goalMissing(goal: GoalFacts): number {
  return Math.max(0, goal.targetAmount - goal.saved);
}

export function goalMode(goal: GoalFacts, today: string): GoalMode {
  if (goal.targetDate === null) return 'undated';
  if (goal.reached || goalMissing(goal) === 0) return 'finished';
  return today <= goal.targetDate ? 'dated' : 'undated';
}

export function toVnd(amount: number, rate: GoalWalletRate): number | null {
  if (rate.currency === 'VND') return amount;
  if (rate.vndValue === null || rate.balance <= 0) return null;
  return Math.round((amount * rate.vndValue) / rate.balance);
}

export function paydaysUntil(trigger: GoalTrigger, today: string, until: string): number {
  if (trigger.schedule !== null) {
    return Math.max(1, occurrencesBetween(trigger.schedule, today, until).length);
  }
  if (trigger.dayOfMonth !== null) {
    if (today > until) return 1;
    const [ty, tm] = today.split('-').map(Number);
    const [uy, um] = until.split('-').map(Number);
    const day = Math.min(28, Math.max(1, Math.trunc(trigger.dayOfMonth)));
    const dayStr = String(day).padStart(2, '0');
    let y = ty ?? 1970;
    let m = tm ?? 1;
    const endY = uy ?? 1970;
    const endM = um ?? 1;
    let count = 0;
    while (y < endY || (y === endY && m <= endM)) {
      const cand = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${dayStr}`;
      if (cand >= today && cand <= until) {
        count++;
      }
      if (m === 12) {
        y++;
        m = 1;
      } else {
        m++;
      }
    }
    return Math.max(1, count);
  }
  return estimateMonthlyPaydaysLeft(today, until);
}

export function goalNeed(p: { missing: number; paydaysLeft: number; step: number }): number {
  if (p.missing <= 0) return 0;
  const paydays = Math.max(1, Math.floor(p.paydaysLeft));
  const raw = Math.ceil(p.missing / paydays);
  const effStep = Math.max(1, Math.floor(p.step));
  return Math.min(p.missing, Math.ceil(raw / effStep) * effStep);
}

export function goalPaydayState(p: {
  goal: GoalFacts;
  rate: GoalWalletRate;
  today: string;
  plan: { roundStep: number; trigger: GoalTrigger; includesWallet: boolean } | null;
}): GoalPaydayState {
  const mode = goalMode(p.goal, p.today);
  const missing = goalMissing(p.goal);
  if (mode === 'finished') return { kind: 'finished' };
  if (missing === 0) return { kind: 'full' };
  if (p.plan === null) return { kind: 'no_plan' };
  const missingVnd = toVnd(missing, p.rate);
  if (missingVnd === null) return { kind: 'no_rate' };
  if (mode === 'dated' && p.goal.targetDate !== null) {
    const paydaysLeft = paydaysUntil(p.plan.trigger, p.today, p.goal.targetDate);
    const amount = goalNeed({ missing: missingVnd, paydaysLeft, step: p.plan.roundStep });
    return { kind: 'dated', amount, date: p.goal.targetDate };
  }
  if (!p.plan.includesWallet) return { kind: 'not_in_plan' };
  if (p.goal.targetDate !== null && p.today > p.goal.targetDate) return { kind: 'date_passed' };
  return { kind: 'in_plan' };
}
