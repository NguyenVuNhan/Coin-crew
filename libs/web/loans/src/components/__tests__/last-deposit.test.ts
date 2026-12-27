import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetDeposit, lastDeposit, rememberDeposit, sameTermEnd } from '../lastDeposit';

const day = (d: number, month = 11) => vi.setSystemTime(new Date(2026, month, d, 10));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  day(11);
  forgetDeposit();
});
afterEach(() => vi.useRealTimers());

it('knows nothing until a deposit is saved', () => {
  expect(lastDeposit()).toBeNull();
});

it('gives back the same settings on the same day', () => {
  const settings = { rateText: '5,2', startDate: '2026-11-03', endDate: '2027-05-03' };
  rememberDeposit(settings);
  expect(lastDeposit()).toEqual(settings);
});

it('starts today with the same term when the app stayed open overnight', () => {
  rememberDeposit({ rateText: '5,2', startDate: '2026-12-11', endDate: '2027-06-11' });
  day(12);
  expect(lastDeposit()).toEqual({ rateText: '5,2', startDate: '2026-12-12', endDate: '2027-06-12' });
});

it('keeps whole months, also at the end of a month, and otherwise the number of days', () => {
  expect(sameTermEnd('2026-08-31', '2027-02-28', '2026-12-11')).toBe('2027-06-11');
  expect(sameTermEnd('2026-12-01', '2026-12-20', '2026-12-11')).toBe('2026-12-30');
});
