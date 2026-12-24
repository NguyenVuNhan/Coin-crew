import { describe, it, expect } from 'vitest';
import { LEAN_STRENGTH, type LeanInput, leanShares, roundParts } from '../src/allocation';
import type { LeanPreset } from '@cc/core-allocation';

const OWNER_ITEMS: LeanInput[] = [
  { key: 'sav', targetBps: 5000, held: 20_000_000 },
  { key: 'cry', targetBps: 3000, held: 60_000_000 },
  { key: 'stk', targetBps: 2000, held: 20_000_000 },
];

describe('leanShares and roundParts', () => {
  it('owner case 10M, normal lean', () => {
    const ex = leanShares(OWNER_ITEMS, 10_000_000, 'normal');
    expect(ex.get('sav')).toBeCloseTo(7_812_500);
    expect(ex.get('cry')).toBeCloseTo(937_500);
    expect(ex.get('stk')).toBeCloseTo(1_250_000);
    const r = roundParts(ex, 10_000_000, 10_000, ['sav', 'cry', 'stk']);
    expect([...r.values()]).toEqual([7_810_000, 940_000, 1_250_000]);
  });

  it('owner case 1M rounds to 780k/90k/130k', () => {
    const ex = leanShares(OWNER_ITEMS, 1_000_000, 'normal');
    expect(ex.get('sav')).toBeCloseTo(781_250);
    expect(ex.get('cry')).toBeCloseTo(93_750);
    expect(ex.get('stk')).toBeCloseTo(125_000);
    const r = roundParts(ex, 1_000_000, 10_000, ['sav', 'cry', 'stk']);
    expect([...r.values()]).toEqual([780_000, 90_000, 130_000]);
  });

  it('none = plain split', () => {
    const ex = leanShares(OWNER_ITEMS, 1_000_000, 'none');
    expect(ex.get('sav')).toBeCloseTo(500_000);
    expect(ex.get('cry')).toBeCloseTo(300_000);
    expect(ex.get('stk')).toBeCloseTo(200_000);
    const r = roundParts(ex, 1_000_000, 10_000, ['sav', 'cry', 'stk']);
    expect([...r.values()]).toEqual([500_000, 300_000, 200_000]);
  });

  it('already on target = plain split at any preset', () => {
    const onTarget: LeanInput[] = [
      { key: 'sav', targetBps: 5000, held: 50_000_000 },
      { key: 'cry', targetBps: 3000, held: 30_000_000 },
      { key: 'stk', targetBps: 2000, held: 20_000_000 },
    ];
    const presets: LeanPreset[] = ['none', 'gentle', 'normal', 'strong', 'fastest'];
    for (const preset of presets) {
      const ex = leanShares(onTarget, 1_000_000, preset);
      expect(ex.get('sav')).toBeCloseTo(500_000);
      expect(ex.get('cry')).toBeCloseTo(300_000);
      expect(ex.get('stk')).toBeCloseTo(200_000);
    }
  });

  it('held 0 for one kind caps ratio at 10', () => {
    const items: LeanInput[] = [
      { key: 'a', targetBps: 5000, held: 0 },
      { key: 'b', targetBps: 5000, held: 100_000_000 },
    ];
    // For normal (s=1):
    // a: t=0.5, a=0 -> ratio capped at 10 -> w_a = 0.5 * 10 = 5
    // b: t=0.5, a=1 -> ratio = 0.5 -> w_b = 0.5 * 0.5 = 0.25
    // share_a = 5 / 5.25, share_b = 0.25 / 5.25
    const ex = leanShares(items, 5_250_000, 'normal');
    expect(ex.get('a')).toBeCloseTo(5_000_000);
    expect(ex.get('b')).toBeCloseTo(250_000);
    expect(LEAN_STRENGTH.normal).toBe(1);
  });

  it('nothing held anywhere = plain split', () => {
    const empty: LeanInput[] = [
      { key: 'sav', targetBps: 5000, held: 0 },
      { key: 'cry', targetBps: 3000, held: 0 },
      { key: 'stk', targetBps: 2000, held: 0 },
    ];
    const presets: LeanPreset[] = ['none', 'gentle', 'normal', 'strong', 'fastest'];
    for (const preset of presets) {
      const ex = leanShares(empty, 1_000_000, preset);
      expect(ex.get('sav')).toBeCloseTo(500_000);
      expect(ex.get('cry')).toBeCloseTo(300_000);
      expect(ex.get('stk')).toBeCloseTo(200_000);
    }
  });

  it('fastest gives over-target kinds 0 and fills gaps proportionally', () => {
    const ex = leanShares(OWNER_ITEMS, 10_000_000, 'fastest');
    // H + amount = 110M; targets: 55M, 33M, 22M; held: 20M, 60M, 20M
    // gaps: sav=35M, cry=0, stk=2M -> total gap 37M
    expect(ex.get('cry')).toBe(0);
    expect(ex.get('sav')).toBeCloseTo((10_000_000 * 35) / 37);
    expect(ex.get('stk')).toBeCloseTo((10_000_000 * 2) / 37);
    const r = roundParts(ex, 10_000_000, 10_000, ['sav', 'cry', 'stk']);
    expect(r.get('cry')).toBe(0);
    expect([...r.values()].reduce((a, b) => a + b, 0)).toBe(10_000_000);
  });

  it('tiny amount: step falls to 1000 then 1', () => {
    const ex = new Map<string, number>([
      ['a', 1_250],
      ['b', 750],
      ['c', 500],
    ]);
    const r = roundParts(ex, 2_500, 10_000, ['a', 'b', 'c']);
    const vals = [...r.values()];
    expect(vals.every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
    expect(vals.reduce((a, b) => a + b, 0)).toBe(2_500);
    expect(vals).toEqual([1_250, 750, 500]);

    // Also verify intermediate drop to 1000 when 3_000 <= total < 30_000
    const exMid = new Map<string, number>([
      ['a', 5_400],
      ['b', 3_300],
      ['c', 1_300],
    ]);
    const rMid = roundParts(exMid, 10_000, 10_000, ['a', 'b', 'c']);
    expect([...rMid.values()]).toEqual([6_000, 3_000, 1_000]);
  });

  it('property: 500 random inputs → integers, sum === total, none negative', () => {
    // Deterministic LCG PRNG for reproducible tests
    let seed = 42;
    const rand = (): number => {
      seed = (seed * 1_664_525 + 1_013_904_223) >>> 0;
      return seed / 0x1_0000_0000;
    };

    const presets: LeanPreset[] = ['none', 'gentle', 'normal', 'strong', 'fastest'];
    const steps = [1, 1_000, 10_000, 50_000, 100_000];

    for (let trial = 0; trial < 500; trial++) {
      const count = 1 + Math.floor(rand() * 6);
      // Partition 10_000 bps across `count` items
      const rawWeights = Array.from({ length: count }, () => 1 + Math.floor(rand() * 100));
      const rawSum = rawWeights.reduce((a, b) => a + b, 0);
      const bpsList = rawWeights.map((w) => Math.floor((w * 10_000) / rawSum));
      bpsList[0] = (bpsList[0] ?? 0) + (10_000 - bpsList.reduce((a, b) => a + b, 0));

      const items: LeanInput[] = bpsList.map((targetBps, i) => ({
        key: `k${i}`,
        targetBps,
        // Include 0 and negative held values to test clamping
        held: rand() < 0.2 ? 0 : rand() < 0.05 ? -Math.floor(rand() * 1_000_000) : Math.floor(rand() * 200_000_000),
      }));

      const amount = Math.floor(rand() * 100_000_000);
      const preset = presets[trial % presets.length] ?? 'normal';
      const step = steps[trial % steps.length] ?? 10_000;
      const tieOrder = items.map((it) => it.key);

      const ex = leanShares(items, amount, preset);
      const rounded = roundParts(ex, amount, step, tieOrder);

      let sum = 0;
      for (const v of rounded.values()) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        sum += v;
      }
      expect(sum).toBe(amount);
    }
  });
});
