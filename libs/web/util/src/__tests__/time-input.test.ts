import { expect, it } from 'vitest';
import { finishTime, typeTime } from '../timeInput';

it.each([
  ['1230', '12:30'], ['930', '09:30'], ['9h30', '09:30'],
  ['9:30', '09:30'], ['09:30', '09:30'], ['1.30', '01:30'],
  ['25', '2'], ['246359', '23:59'], ['1260', '12:0'], ['23599', '23:59'],
  ['', ''],
])('accepts %s by paste and one character at a time', (raw, expected) => {
  expect(typeTime(raw)).toBe(expected);
  expect([...raw].reduce((text, c) => typeTime(text + c), '')).toBe(expected);
});

it.each([
  ['1', '01:00'], ['13', '13:00'], ['3', '03:00'], ['123', '12:30'],
  ['930', '09:30'], ['', null],
])('finishes "%s" on blur', (raw, expected) => {
  expect(finishTime(typeTime(raw))).toBe(expected);
});
