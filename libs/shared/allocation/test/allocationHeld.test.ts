import { describe, expect, it } from 'vitest';
import { ALLOC_TARGET_TYPES, parseAllocTargetKey } from '@cc/core';
import { allocTargetKey, nextDueDate, yearlyFundNeed } from '../src';

const need = (over: Partial<Parameters<typeof yearlyFundNeed>[0]> = {}) =>
  yearlyFundNeed({
    target: 12_000_000,
    saved: 0,
    dueMmdd: '12-31',
    today: '2026-01-01',
    paydaysLeft: 12,
    step: 10_000,
    ...over,
  });

describe('yearlyFundNeed & nextDueDate', () => {
  it('target 480M saved 440M one payday left → 40M', () => {
    expect(
      yearlyFundNeed({
        target: 480_000_000,
        saved: 440_000_000,
        dueMmdd: '12-31',
        today: '2026-12-01',
        paydaysLeft: 1,
        step: 10_000,
      }),
    ).toBe(40_000_000);
  });

  it('already full → 0', () => {
    expect(
      yearlyFundNeed({
        target: 480_000_000,
        saved: 480_000_000,
        dueMmdd: '12-31',
        today: '2026-11-29',
        paydaysLeft: 2,
        step: 10_000,
      }),
    ).toBe(0);
    expect(
      yearlyFundNeed({
        target: 480_000_000,
        saved: 500_000_000,
        dueMmdd: '12-31',
        today: '2026-11-29',
        paydaysLeft: 2,
        step: 10_000,
      }),
    ).toBe(0);
  });

  it("day after due → next year's cycle, saved carries", () => {
    expect(nextDueDate('12-15', '2026-12-15')).toBe('2026-12-15');
    expect(nextDueDate('12-15', '2026-12-16')).toBe('2027-12-15');

    // Day after due date: 40M still in wallet carries forward into next year's 12 paydays
    expect(
      yearlyFundNeed({
        target: 480_000_000,
        saved: 40_000_000,
        dueMmdd: '12-15',
        today: '2026-12-16',
        paydaysLeft: 12,
        step: 10_000,
      }),
    ).toBe(36_670_000);
  });

  it('rounds up to step', () => {
    expect(
      yearlyFundNeed({
        target: 10_000_000,
        saved: 0,
        dueMmdd: '12-31',
        today: '2026-10-01',
        paydaysLeft: 3,
        step: 10_000,
      }),
    ).toBe(3_340_000);
  });
});

describe('allocTargetKey', () => {
  it.each(ALLOC_TARGET_TYPES)('a %s key reads back as the same target, even when the id has a colon', (type) => {
    const target = { type, id: 'user1:w1' };
    expect(allocTargetKey(target)).toBe(`${type}:user1:w1`);
    expect(parseAllocTargetKey(allocTargetKey(target))).toEqual(target);
  });
});

describe('nextDueDate', () => {
  it('29 February falls on the 28th, except in a leap year', () => {
    expect(nextDueDate('02-29', '2026-01-10')).toBe('2026-02-28');
    expect(nextDueDate('02-29', '2028-01-10')).toBe('2028-02-29');
  });

  it('works out next year on its own calendar', () => {
    expect(nextDueDate('02-29', '2027-03-01')).toBe('2028-02-29');
    expect(nextDueDate('02-29', '2028-03-01')).toBe('2029-02-28');
  });

  it('on the shortened day itself, the fund is due today', () => {
    expect(nextDueDate('02-29', '2026-02-28')).toBe('2026-02-28');
  });

  it('crosses the new year', () => {
    expect(nextDueDate('01-01', '2026-12-31')).toBe('2027-01-01');
    expect(nextDueDate('12-31', '2027-01-01')).toBe('2027-12-31');
  });

  it('keeps a day or month outside the calendar inside it', () => {
    expect(nextDueDate('04-31', '2026-01-01')).toBe('2026-04-30');
    expect(nextDueDate('13-05', '2026-01-01')).toBe('2026-12-05');
    expect(nextDueDate('00-00', '2026-01-01')).toBe('2026-01-01');
  });
});

describe('yearlyFundNeed', () => {
  it('an even split needs no rounding', () => {
    expect(need()).toBe(1_000_000);
  });

  it('asks for the whole gap when no payday is left', () => {
    expect(need({ paydaysLeft: 0, saved: 9_000_000 })).toBe(3_000_000);
    expect(need({ paydaysLeft: -2, saved: 9_000_000 })).toBe(3_000_000);
  });

  it('counts only whole paydays', () => {
    expect(need({ paydaysLeft: 2.9 })).toBe(6_000_000);
  });

  it('an overdrawn wallet does not raise the target', () => {
    expect(need({ saved: -5_000_000 })).toBe(1_000_000);
  });

  it('a gap smaller than the step still asks for one step', () => {
    expect(need({ saved: 11_999_999, paydaysLeft: 1 })).toBe(10_000);
  });

  it('without a step, rounds up to the dong', () => {
    expect(need({ target: 100, paydaysLeft: 3, step: 0 })).toBe(34);
  });

  it('setting aside the need every payday always fills the fund in time', () => {
    for (const target of [1, 999_999, 7_777_777, 480_000_000]) {
      for (const paydays of [1, 5, 7, 12]) {
        let saved = 0;
        for (let left = paydays; left > 0; left--) saved += need({ target, saved, paydaysLeft: left });
        expect(saved).toBeGreaterThanOrEqual(target);
        expect(saved - target).toBeLessThan(10_000);
        expect(need({ target, saved, paydaysLeft: 1 })).toBe(0);
      }
    }
  });
});
