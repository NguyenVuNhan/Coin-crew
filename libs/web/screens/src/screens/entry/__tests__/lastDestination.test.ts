import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  readLastDestination,
  writeLastDestination,
  clearLastDestination,
} from '../lastDestination';

describe('lastDestination', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('returns null when nothing is stored', () => {
    expect(readLastDestination('u-1')).toBeNull();
  });

  it('writes, reads, and clears per user id under cc.add.lastDest.<userId>', () => {
    writeLastDestination('u-1', 't-trip-a');
    writeLastDestination('u-2', 't-trip-b');

    expect(localStorage.getItem('cc.add.lastDest.u-1')).toBe('t-trip-a');
    expect(localStorage.getItem('cc.add.lastDest.u-2')).toBe('t-trip-b');
    expect(readLastDestination('u-1')).toBe('t-trip-a');
    expect(readLastDestination('u-2')).toBe('t-trip-b');

    clearLastDestination('u-1');
    expect(readLastDestination('u-1')).toBeNull();
    expect(readLastDestination('u-2')).toBe('t-trip-b');
  });

  it('swallows localStorage errors on read, write, and clear', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    expect(() => writeLastDestination('u-1', 't-1')).not.toThrow();
    expect(readLastDestination('u-1')).toBeNull();
    expect(() => clearLastDestination('u-1')).not.toThrow();
  });
});
