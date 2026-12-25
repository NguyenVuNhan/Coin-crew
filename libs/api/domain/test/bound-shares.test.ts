import { describe, it, expect } from 'vitest';
import { boundShares } from '../src/boundShares';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('boundShares', () => {
  it('no limits = plain shares', () => {
    const res = boundShares({
      weights: new Map([
        ['a', 50],
        ['b', 30],
        ['c', 20],
      ]),
      fallback: new Map([
        ['a', 50],
        ['b', 30],
        ['c', 20],
      ]),
      floors: new Map(),
      caps: new Map(),
      total: 100,
    });

    expect(res.exact.get('a')).toBeCloseTo(50, 9);
    expect(res.exact.get('b')).toBeCloseTo(30, 9);
    expect(res.exact.get('c')).toBeCloseTo(20, 9);
    expect(res.pinned.size).toBe(0);
    expect(res.leftover).toBeCloseTo(0, 9);
  });

  it('a cap sends the rest on in proportion', () => {
    const res = boundShares({
      weights: new Map([
        ['a', 50],
        ['b', 30],
        ['c', 20],
      ]),
      fallback: new Map([
        ['a', 50],
        ['b', 30],
        ['c', 20],
      ]),
      floors: new Map(),
      caps: new Map([['c', 5]]),
      total: 100,
    });

    expect(res.exact.get('a')).toBeCloseTo(59.375, 9);
    expect(res.exact.get('b')).toBeCloseTo(35.625, 9);
    expect(res.exact.get('c')).toBeCloseTo(5, 9);
    expect(res.pinned).toEqual(new Set(['c']));
    expect(res.leftover).toBeCloseTo(0, 9);
  });

  it('floors and caps together', () => {
    const res = boundShares({
      weights: new Map([
        ['a', 50],
        ['b', 30],
        ['c', 20],
      ]),
      fallback: new Map([
        ['a', 50],
        ['b', 30],
        ['c', 20],
      ]),
      floors: new Map([['b', 40]]),
      caps: new Map([['a', 30]]),
      total: 100,
    });

    expect(res.exact.get('a')).toBeCloseTo(30, 9);
    expect(res.exact.get('b')).toBeCloseTo(42, 9);
    expect(res.exact.get('c')).toBeCloseTo(28, 9);
    expect(res.pinned).toEqual(new Set(['a']));
    expect(res.leftover).toBeCloseTo(0, 9);
  });

  it('all capped leaves a leftover', () => {
    const res = boundShares({
      weights: new Map([
        ['a', 50],
        ['b', 30],
        ['c', 20],
      ]),
      fallback: new Map([
        ['a', 50],
        ['b', 30],
        ['c', 20],
      ]),
      floors: new Map(),
      caps: new Map([
        ['a', 10],
        ['b', 10],
        ['c', 10],
      ]),
      total: 100,
    });

    expect(res.exact.get('a')).toBeCloseTo(10, 9);
    expect(res.exact.get('b')).toBeCloseTo(10, 9);
    expect(res.exact.get('c')).toBeCloseTo(10, 9);
    expect(res.pinned).toEqual(new Set(['a', 'b', 'c']));
    expect(res.leftover).toBeCloseTo(70, 9);
  });

  it('zero-weight keys take money the others cannot, by fallback', () => {
    const res = boundShares({
      weights: new Map([
        ['a', 1],
        ['b', 0],
      ]),
      fallback: new Map([
        ['a', 1],
        ['b', 1],
      ]),
      floors: new Map(),
      caps: new Map([['a', 10]]),
      total: 100,
    });

    expect(res.exact.get('a')).toBeCloseTo(10, 9);
    expect(res.exact.get('b')).toBeCloseTo(90, 9);
    expect(res.pinned).toEqual(new Set(['a']));
    expect(res.leftover).toBeCloseTo(0, 9);
  });

  it('property: 500 random inputs: floor <= share <= cap, and sum + leftover === total', () => {
    const rand = mulberry32(20261225);

    for (let i = 0; i < 500; i++) {
      const count = 1 + Math.floor(rand() * 8);
      const total = Math.floor(rand() * 1_000_000);
      const weights = new Map<string, number>();
      const fallback = new Map<string, number>();
      const floors = new Map<string, number>();
      const caps = new Map<string, number>();

      let floorBudget = total;
      const keys: string[] = [];

      for (let j = 0; j < count; j++) {
        const key = `k${j}`;
        keys.push(key);
        weights.set(key, rand() < 0.2 ? 0 : rand() * 100);
        fallback.set(key, rand() < 0.25 ? 0 : rand() * 100);

        const floor = rand() < 0.4 ? Math.floor(rand() * (floorBudget / 2 + 1)) : 0;
        if (floor > 0) {
          floors.set(key, floor);
          floorBudget -= floor;
        }

        if (rand() < 0.5) {
          const cap = floor + Math.floor(rand() * (total + 1));
          caps.set(key, cap);
        }
      }

      const res = boundShares({ weights, fallback, floors, caps, total });

      expect(res.exact.size).toBe(count);
      expect(Number.isFinite(res.leftover)).toBe(true);
      expect(res.leftover).toBeGreaterThanOrEqual(0);

      let sum = 0;
      for (const key of keys) {
        const share = res.exact.get(key)!;
        const floor = floors.get(key) ?? 0;
        const cap = caps.has(key) ? Math.max(floor, caps.get(key)!) : Infinity;

        expect(Number.isFinite(share)).toBe(true);
        expect(share).toBeGreaterThanOrEqual(floor - 1e-6);
        expect(share).toBeLessThanOrEqual(cap + 1e-6);
        sum += share;
      }

      expect(sum + res.leftover).toBeCloseTo(total, 5);
    }
  });

  it('total 0 gives 0 for all keys and 0 leftover', () => {
    const res = boundShares({
      weights: new Map([
        ['a', 50],
        ['b', 50],
      ]),
      fallback: new Map([
        ['a', 1],
        ['b', 1],
      ]),
      floors: new Map(),
      caps: new Map([['a', 20]]),
      total: 0,
    });

    expect(res.exact.get('a')).toBe(0);
    expect(res.exact.get('b')).toBe(0);
    expect(res.pinned).toEqual(new Set());
    expect(res.leftover).toBe(0);
  });

  it('empty map returns empty result with total as leftover', () => {
    const res = boundShares({
      weights: new Map(),
      fallback: new Map(),
      floors: new Map(),
      caps: new Map(),
      total: 100,
    });

    expect(res.exact.size).toBe(0);
    expect(res.pinned.size).toBe(0);
    expect(res.leftover).toBe(100);
  });

  it('cap 0 pins the key at 0 and sends all money elsewhere', () => {
    const res = boundShares({
      weights: new Map([
        ['a', 50],
        ['b', 30],
        ['c', 20],
      ]),
      fallback: new Map([
        ['a', 1],
        ['b', 1],
        ['c', 1],
      ]),
      floors: new Map(),
      caps: new Map([['a', 0]]),
      total: 100,
    });

    expect(res.exact.get('a')).toBe(0);
    expect(res.exact.get('b')).toBeCloseTo(60, 9);
    expect(res.exact.get('c')).toBeCloseTo(40, 9);
    expect(res.pinned).toEqual(new Set(['a']));
    expect(res.leftover).toBeCloseTo(0, 9);
  });

  it('all-zero weights and fallback splits equally among keys with room', () => {
    const res = boundShares({
      weights: new Map([
        ['a', 0],
        ['b', 0],
        ['c', 0],
      ]),
      fallback: new Map([
        ['a', 0],
        ['b', 0],
        ['c', 0],
      ]),
      floors: new Map(),
      caps: new Map([['a', 10]]),
      total: 100,
    });

    expect(res.exact.get('a')).toBeCloseTo(10, 9);
    expect(res.exact.get('b')).toBeCloseTo(45, 9);
    expect(res.exact.get('c')).toBeCloseTo(45, 9);
    expect(res.pinned).toEqual(new Set(['a']));
    expect(res.leftover).toBeCloseTo(0, 9);
  });
});
