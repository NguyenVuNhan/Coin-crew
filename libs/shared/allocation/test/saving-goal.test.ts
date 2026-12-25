import { describe, expect, it } from 'vitest';
import type { RecurringSchedule } from '@cc/core';
import {
  goalMissing,
  goalMode,
  goalNeed,
  goalPaydayState,
  paydaysUntil,
  toVnd,
  type GoalFacts,
  type GoalWalletRate,
} from '../src';

const goal = (o: Partial<GoalFacts> = {}): GoalFacts => ({
  targetAmount: 12_000_000,
  targetDate: '2027-06-20',
  reached: false,
  saved: 0,
  ...o,
});
const vnd: GoalWalletRate = { currency: 'VND', balance: 0, vndValue: 0 };
const noRateUsd: GoalWalletRate = { currency: 'USD', balance: 0, vndValue: 0 };
const noTrigger = { schedule: null, dayOfMonth: null };
const plan = { roundStep: 10_000, trigger: { schedule: null, dayOfMonth: 5 }, includesWallet: true };

describe('savingGoal rules', () => {
  it('missing never goes below 0', () => expect(goalMissing(goal({ saved: 13_000_000 }))).toBe(0));

  it('mode', () => {
    expect(goalMode(goal(), '2027-01-01')).toBe('dated');
    expect(goalMode(goal(), '2027-06-20')).toBe('dated');
    expect(goalMode(goal(), '2027-06-21')).toBe('undated');
    expect(goalMode(goal({ reached: true }), '2027-01-01')).toBe('finished');
    expect(goalMode(goal({ saved: 12_000_000 }), '2027-01-01')).toBe('finished');
    expect(goalMode(goal({ targetDate: null, saved: 12_000_000 }), '2027-01-01')).toBe('undated');
  });

  it('counts fixed-day paydays, both ends included', () => {
    expect(paydaysUntil({ schedule: null, dayOfMonth: 5 }, '2027-01-05', '2027-06-05')).toBe(6);
    expect(paydaysUntil({ schedule: null, dayOfMonth: 5 }, '2027-01-06', '2027-01-20')).toBe(1);
  });

  it('schedule wins when both schedule and dayOfMonth are set', () => {
    const schedule: RecurringSchedule = {
      unit: 'month',
      every: 2,
      monthDay: 5,
      startDate: '2027-01-05',
      end: { kind: 'never' },
    };
    expect(paydaysUntil({ schedule, dayOfMonth: 5 }, '2027-01-05', '2027-06-05')).toBe(3);
  });

  it('estimates monthly with no trigger', () =>
    expect(paydaysUntil(noTrigger, '2027-01-10', '2027-06-20')).toBe(6));

  it('need rounds up to the step but never past missing', () => {
    expect(goalNeed({ missing: 12_000_000, paydaysLeft: 6, step: 10_000 })).toBe(2_000_000);
    expect(goalNeed({ missing: 1_000_001, paydaysLeft: 3, step: 10_000 })).toBe(340_000);
    expect(goalNeed({ missing: 5_000, paydaysLeft: 1, step: 10_000 })).toBe(5_000);
    expect(goalNeed({ missing: 0, paydaysLeft: 3, step: 10_000 })).toBe(0);
  });

  it('converts with the wallet rate, or null when there is none', () => {
    expect(toVnd(500, vnd)).toBe(500);
    expect(toVnd(10_000, { currency: 'USD', balance: 20_000, vndValue: 5_000_000 })).toBe(2_500_000);
    expect(toVnd(10_000, { currency: 'USD', balance: 0, vndValue: 0 })).toBeNull();
    expect(toVnd(10_000, { currency: 'USD', balance: 20_000, vndValue: null })).toBeNull();
  });
});

describe('goalPaydayState', () => {
  it('returns finished for a reached dated goal, even with no plan or no rate', () => {
    expect(
      goalPaydayState({
        goal: goal({ reached: true }),
        rate: noRateUsd,
        today: '2027-01-05',
        plan: null,
      }),
    ).toEqual({ kind: 'finished' });
  });

  it('returns full for an undated goal with nothing missing, even with no plan or no rate', () => {
    expect(
      goalPaydayState({
        goal: goal({ targetDate: null, saved: 12_000_000 }),
        rate: noRateUsd,
        today: '2027-01-05',
        plan: null,
      }),
    ).toEqual({ kind: 'full' });
  });

  it('returns no_plan before no_rate when there is no plan', () => {
    expect(
      goalPaydayState({
        goal: goal(),
        rate: noRateUsd,
        today: '2027-01-05',
        plan: null,
      }),
    ).toEqual({ kind: 'no_plan' });
  });

  it('returns no_rate when conversion returns null', () => {
    expect(
      goalPaydayState({
        goal: goal(),
        rate: noRateUsd,
        today: '2027-01-05',
        plan,
      }),
    ).toEqual({ kind: 'no_rate' });
  });

  it('returns dated with goalNeed in VND on 2027-01-05', () => {
    expect(
      goalPaydayState({
        goal: goal(),
        rate: vnd,
        today: '2027-01-05',
        plan,
      }),
    ).toEqual({ kind: 'dated', amount: 2_000_000, date: '2027-06-20' });
  });

  it('returns dated even when includesWallet is false', () => {
    expect(
      goalPaydayState({
        goal: goal(),
        rate: vnd,
        today: '2027-01-05',
        plan: { ...plan, includesWallet: false },
      }),
    ).toEqual({ kind: 'dated', amount: 2_000_000, date: '2027-06-20' });
  });

  it('returns not_in_plan for an undated goal outside the plan', () => {
    expect(
      goalPaydayState({
        goal: goal({ targetDate: null }),
        rate: vnd,
        today: '2027-01-05',
        plan: { ...plan, includesWallet: false },
      }),
    ).toEqual({ kind: 'not_in_plan' });
  });

  it('returns not_in_plan for a passed date when includesWallet is false', () => {
    expect(
      goalPaydayState({
        goal: goal({ targetDate: '2027-01-04' }),
        rate: vnd,
        today: '2027-01-05',
        plan: { ...plan, includesWallet: false },
      }),
    ).toEqual({ kind: 'not_in_plan' });
  });

  it('returns date_passed for a passed date when includesWallet is true', () => {
    expect(
      goalPaydayState({
        goal: goal({ targetDate: '2027-01-04' }),
        rate: vnd,
        today: '2027-01-05',
        plan,
      }),
    ).toEqual({ kind: 'date_passed' });
  });

  it('returns in_plan for an undated goal in the plan', () => {
    expect(
      goalPaydayState({
        goal: goal({ targetDate: null }),
        rate: vnd,
        today: '2027-01-05',
        plan,
      }),
    ).toEqual({ kind: 'in_plan' });
  });
});
