import { describe, it, expect } from 'vitest';
import { addCarryState, readAddCarry, type AddCarry } from '../addCarry';

describe('addCarry', () => {
  it('round-trips a full carry payload', () => {
    const carry: AddCarry = {
      amountText: '250000',
      currency: 'USD',
      note: 'taxi sân bay',
      date: '2026-12-18',
    };
    const state = addCarryState(carry);
    expect(state).toEqual({ addCarry: carry });
    expect(readAddCarry(state)).toEqual(carry);
  });

  it('round-trips null currency and date', () => {
    const carry: AddCarry = {
      amountText: '',
      currency: null,
      note: '',
      date: null,
    };
    expect(readAddCarry(addCarryState(carry))).toEqual(carry);
  });

  it('returns null when state is absent or malformed', () => {
    expect(readAddCarry(null)).toBeNull();
    expect(readAddCarry(undefined)).toBeNull();
    expect(readAddCarry('invalid')).toBeNull();
    expect(readAddCarry({})).toBeNull();
    expect(readAddCarry({ addCarry: null })).toBeNull();
    expect(readAddCarry({ addCarry: 'bad' })).toBeNull();
    expect(
      readAddCarry({
        addCarry: { amountText: 250000, currency: null, note: 'taxi', date: null },
      }),
    ).toBeNull();
    expect(
      readAddCarry({
        addCarry: { amountText: '250000', currency: 'FAKE', note: 'taxi', date: null },
      }),
    ).toBeNull();
    expect(
      readAddCarry({
        addCarry: { amountText: '250000', currency: 'VND', note: null, date: null },
      }),
    ).toBeNull();
    expect(
      readAddCarry({
        addCarry: { amountText: '250000', currency: 'VND', note: 'taxi', date: 12345 },
      }),
    ).toBeNull();
  });
});
