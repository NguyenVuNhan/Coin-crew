import { expect, it } from 'vitest';
import { matchingTerm, usualDepositTerms } from '../usualDepositTerms';

it('matches only exact clamped months from 1 through 120', () => {
  expect(matchingTerm('2024-01-31', '2024-02-29')).toBe(1);
  expect(matchingTerm('2024-01-31', '2024-02-28')).toBeNull();
  expect(matchingTerm('2024-01-31', null)).toBeNull();
  expect(matchingTerm('2024-01-31', '2024-01-31')).toBeNull();
  expect(matchingTerm('2024-01-31', '2034-01-31')).toBe(120);
  expect(matchingTerm('2024-01-31', '2034-02-28')).toBeNull();
});

it('orders by frequency then latest start, ignoring day terms and list order', () => {
  const deposits = [
    { startDate: '2024-01-31', endDate: '2024-02-29' },
    { startDate: '2023-01-01', endDate: '2023-02-01' },
    { startDate: '2026-02-05', endDate: '2026-05-05' },
    { startDate: '2026-01-31', endDate: '2027-01-31' },
    { startDate: '2026-03-01', endDate: '2026-12-01' },
    { startDate: '2026-04-01', endDate: '2026-05-02' },
  ];
  expect(usualDepositTerms(deposits)).toEqual([1, 9, 3]);
  expect(usualDepositTerms(deposits.reverse(), 4)).toEqual([1, 9, 3, 12]);
  expect(usualDepositTerms(deposits, 1)).toEqual([1]);
  expect(usualDepositTerms([])).toEqual([]);
});
