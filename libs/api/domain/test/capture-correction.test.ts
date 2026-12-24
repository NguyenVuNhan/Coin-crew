import { describe, expect, it } from 'vitest';
import { correctedFields } from '../src/capture/correction';
import type { CaptureRead } from '@cc/core';

const base: CaptureRead = {
  amount: 85_000,
  direction: 'out',
  merchant: 'Grab Food',
  occurredAt: '2026-11-29T12:40:00.000Z',
};

describe('correctedFields', () => {
  it('filling a null is not a correction', () => {
    const read: CaptureRead = { amount: null, direction: null, merchant: null, occurredAt: null };
    expect(correctedFields(read, base)).toEqual([]);
  });

  it('changing the amount is a correction', () => {
    expect(correctedFields(base, { ...base, amount: 58_000 })).toEqual(['amount']);
  });

  it('a merchant differing only by case or spaces is not a correction', () => {
    expect(correctedFields(base, { ...base, merchant: '  GRAB FOOD ' })).toEqual([]);
  });

  it('compares occurredAt by date only', () => {
    expect(correctedFields(base, { ...base, occurredAt: '2026-11-29T15:00:00.000Z' })).toEqual([]);
    expect(correctedFields(base, { ...base, occurredAt: '2026-11-30T12:40:00.000Z' })).toEqual([
      'occurredAt',
    ]);
  });
});
