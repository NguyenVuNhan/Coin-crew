import { afterEach, describe, expect, it } from 'vitest';
import {
  getHeldDateTime,
  holdDateTime,
  isTodayLocal,
  releaseHeldDateTime,
} from '../heldDate';

afterEach(() => {
  releaseHeldDateTime();
});

describe('heldDate', () => {
  it('starts null, holds a value, and clears on release', () => {
    expect(getHeldDateTime()).toBeNull();

    holdDateTime('2026-12-18T09:00');
    expect(getHeldDateTime()).toBe('2026-12-18T09:00');

    releaseHeldDateTime();
    expect(getHeldDateTime()).toBeNull();
  });

  it('checks whether a date or datetime string matches today', () => {
    expect(isTodayLocal('2026-12-18T09:00', '2026-12-19')).toBe(false);
    expect(isTodayLocal('2026-12-19', '2026-12-19')).toBe(true);
    expect(isTodayLocal('2026-12-19T23:59', '2026-12-19')).toBe(true);
  });

  it('keeps an absolute held datetime unchanged without shifting at midnight', () => {
    holdDateTime('2026-12-18T09:00');
    expect(getHeldDateTime()).toBe('2026-12-18T09:00');
  });
});
