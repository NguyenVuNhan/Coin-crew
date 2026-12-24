import { addMonthsClamped, type ObligationInput } from '@cc/core';

export interface RepeatInput extends Omit<ObligationInput, 'date'> {
  startDate: string;
  /** The actual date of the final occurrence after any month-end clamping. */
  lastDate: string;
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Expand from the original day each time so clamping does not move later occurrences. */
export function expandDues(input: RepeatInput): ObligationInput[] {
  const { type, startDate, lastDate, principal, interest } = input;
  if ((type !== 'monthly' && type !== 'annual') || !isCalendarDate(startDate) ||
      !isCalendarDate(lastDate) || lastDate < startDate ||
      !Number.isSafeInteger(principal) || principal < 0 ||
      !Number.isSafeInteger(interest) || interest < 0 ||
      (type === 'monthly' && principal !== 0) ||
      principal + interest === 0 || !Number.isSafeInteger(principal + interest)) {
    throw new RangeError('Invalid obligation repeat');
  }

  const monthsBetween = (Number(lastDate.slice(0, 4)) - Number(startDate.slice(0, 4))) * 12 +
    Number(lastDate.slice(5, 7)) - Number(startDate.slice(5, 7));
  const interval = type === 'monthly' ? 1 : 12;
  if (monthsBetween % interval !== 0 || addMonthsClamped(startDate, monthsBetween) !== lastDate) {
    throw new RangeError('Last date must match the final repeated obligation');
  }

  const dues: ObligationInput[] = [];
  for (let months = 0; months <= monthsBetween; months += interval) {
    dues.push({ type, date: addMonthsClamped(startDate, months), principal, interest });
  }
  return dues;
}
