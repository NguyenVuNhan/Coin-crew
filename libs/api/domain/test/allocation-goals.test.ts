import { describe, expect, it } from 'vitest';
import type { Suggestion } from '@cc/core-allocation';
import {
  AllocLockError,
  buildSuggestion,
  type SuggestGoal,
  type SuggestInput,
  type SuggestPlan,
} from '../src/allocationSuggest';

const M = 1_000_000;
type Kind = SuggestPlan['kinds'][number];

/** One plan line holding whole wallets, split evenly. */
const line = (kindId: string, pct: number, ...wallets: string[]): Kind => ({
  kindId,
  name: kindId,
  targetBps: pct * 100,
  services: wallets.map((walletId) => ({ walletId, bps: 10_000 / wallets.length })),
});

const fixed = (walletId: string, amount: number, ruleId: string | null = null) => ({
  id: `f-${walletId}`, walletId, amount, ruleId, label: walletId,
});

function suggest(
  amount: number,
  kinds: Kind[],
  goals: SuggestGoal[],
  rest: Partial<Omit<SuggestInput, 'plan'>> & { fixed?: SuggestPlan['fixed'] } = {},
  locks?: Record<string, number>,
): Suggestion {
  const { fixed: fixedLines = [], ...input } = rest;
  return buildSuggestion(
    {
      amount,
      plan: { leanPreset: 'none', roundStep: 10_000, priorityCapPct: 50, fixed: fixedLines, kinds },
      held: [],
      priorityFunds: [],
      yearlyFunds: [],
      bills: [],
      recurringToKinds: [],
      goals,
      ...input,
    },
    locks ? new Map(Object.entries(locks)) : undefined,
  );
}

const dated = (walletId: string, need: number, o: Partial<SuggestGoal> = {}): SuggestGoal => ({
  walletId, kindId: null, mode: 'dated', missing: 100 * M, need, dueOn: '2027-06-20', incoming: 0, ...o,
});
const undated = (walletId: string, missing: number, o: Partial<SuggestGoal> = {}): SuggestGoal => ({
  walletId, kindId: null, mode: 'undated', missing, need: 0, dueOn: null, incoming: 0, ...o,
});

const into = (s: Suggestion, walletId: string): number =>
  s.lines.filter((l) => l.walletId === walletId).reduce((sum, l) => sum + l.amount, 0);
const at = (s: Suggestion, key: string) => s.lines.find((l) => l.key === key);

const AB = [line('a', 50, 'A'), line('b', 50, 'B')];
const ABE = [line('a', 50, 'A'), line('b', 30, 'B'), line('e', 20, 'E')];

describe('saving goals in the payday suggestion', () => {
  it('sets a dated goal aside before the split', () => {
    const s = suggest(20 * M, AB, [dated('E', 2 * M)]);
    expect(at(s, 'goal:E')).toMatchObject({ section: 'fixed', amount: 2 * M, reason: 'goal' });
    expect([into(s, 'A'), into(s, 'B'), s.total, s.unallocated]).toEqual([9 * M, 9 * M, 20 * M, 0]);
  });

  it('gives an undated goal exactly what it is missing and passes the rest on', () => {
    const s = suggest(10 * M, ABE, [undated('E', 505_000)]);
    expect([into(s, 'E'), into(s, 'A'), into(s, 'B')]).toEqual([505_000, 5_935_000, 3_560_000]);
  });

  it('gives an undated goal its plain share while there is room', () => {
    expect(into(suggest(10 * M, ABE, [undated('E', 50 * M)]), 'E')).toBe(2 * M);
  });

  it('gives a full undated goal nothing', () => {
    const s = suggest(10 * M, ABE, [undated('E', 0)]);
    expect([into(s, 'E'), into(s, 'A'), into(s, 'B')]).toEqual([0, 6_250_000, 3_750_000]);
  });

  it('leaves the money a full goal holds out of the rebalancing', () => {
    const held = [{ kindId: 'a', walletId: 'A', vnd: 5 * M }, { kindId: 'b', walletId: 'B', vnd: 3 * M }];
    const plain = suggest(8 * M, [line('a', 50, 'A'), line('b', 30, 'B')], [], { held });
    const withFull = suggest(8 * M, ABE, [undated('E', 0)], {
      held: [...held, { kindId: 'e', walletId: 'E', vnd: 900 * M }],
    });
    expect([into(withFull, 'A'), into(withFull, 'B')]).toEqual([into(plain, 'A'), into(plain, 'B')]);
    expect(withFull.lines.some((l) => l.walletId === 'E')).toBe(false);
  });

  it('gives the whole line to the other wallet on it', () => {
    const s = suggest(10 * M, [line('ae', 50, 'A', 'E'), line('b', 50, 'B')], [undated('E', 0)]);
    expect([into(s, 'A'), into(s, 'E'), into(s, 'B')]).toEqual([5 * M, 0, 5 * M]);
  });

  it('does not overfill a goal wallet that is on two lines', () => {
    const s = suggest(10 * M, [line('ae', 50, 'A', 'E'), line('e', 50, 'E')], [undated('E', M)]);
    expect(into(s, 'E')).toBeLessThanOrEqual(M);
    expect(s.total + s.unallocated).toBe(10 * M);
  });

  it('leaves the money in place when nothing can take it', () => {
    const s = suggest(10 * M, [line('e', 100, 'E')], [undated('E', 0)]);
    expect([s.total, s.unallocated, s.transfers]).toEqual([0, 10 * M, []]);
  });

  it('fills the earliest date first when money is short', () => {
    const s = suggest(4 * M, AB, [dated('J', 3 * M, { dueOn: '2027-06-01' }), dated('E', 3 * M, { dueOn: '2027-03-01' })]);
    expect(at(s, 'goal:E')).toMatchObject({ amount: 3 * M, reason: 'goal' });
    expect(at(s, 'goal:J')).toMatchObject({ amount: M, reason: 'short' });
    expect(s.total).toBe(4 * M);
  });

  it('pays bills before goals', () => {
    const s = suggest(4 * M, AB, [dated('E', 3 * M)], { bills: [{ ruleId: 'r', label: 'Nhà', amount: 3 * M }] });
    expect([at(s, 'bill:r')!.amount, at(s, 'goal:E')!.amount]).toEqual([3 * M, M]);
  });

  it('keeps money for automatic transfers before goals', () => {
    const s = suggest(4 * M, AB, [dated('E', 3 * M)], {
      recurringToKinds: [{ ruleId: 'r', label: '', kindId: 'a', walletId: 'A', amount: 3 * M, dueOn: '2027-01-10' }],
    });
    expect([into(s, 'A'), at(s, 'goal:E')!.amount, s.total]).toEqual([3 * M, M, 4 * M]);
  });

  it('counts automatic money toward a dated goal', () => {
    expect(at(suggest(20 * M, AB, [dated('E', 2 * M, { incoming: 1_500_000 })]), 'goal:E')!.amount).toBe(500_000);

    const linked = suggest(20 * M, AB, [dated('E', 2 * M)], { fixed: [fixed('E', 1_500_000, 'rule')] });
    expect([at(linked, 'fixed:f-E')!.amount, at(linked, 'goal:E')!.amount]).toEqual([1_500_000, 500_000]);

    const recurring = suggest(20 * M, ABE, [dated('E', 2 * M)], {
      recurringToKinds: [{ ruleId: 'r', label: '', kindId: 'e', walletId: 'E', amount: 1_500_000, dueOn: '2027-01-10' }],
    });
    expect([at(recurring, 'recurring:r')!.amount, at(recurring, 'goal:E')!.amount, recurring.total])
      .toEqual([1_500_000, 500_000, 20 * M]);
  });

  it('replaces a typed fixed amount with the need of a dated goal', () => {
    const s = suggest(20 * M, AB, [dated('E', 2 * M)], { fixed: [fixed('E', 5 * M)] });
    expect([at(s, 'fixed:f-E'), into(s, 'E')]).toEqual([undefined, 2 * M]);
  });

  it('limits a typed fixed amount to what an undated goal is missing', () => {
    expect(into(suggest(20 * M, ABE, [undated('E', M)], { fixed: [fixed('E', 5 * M)] }), 'E')).toBe(M);
  });

  it('gives a dated or finished goal wallet no percentage share', () => {
    expect(into(suggest(20 * M, ABE, [dated('E', 2 * M)]), 'E')).toBe(2 * M);
    const s = suggest(10 * M, ABE, [dated('E', 0, { mode: 'finished', missing: 12 * M })]);
    expect([into(s, 'E'), into(s, 'A'), into(s, 'B')]).toEqual([0, 6_250_000, 3_750_000]);
  });

  it('lets a lock go past the goal', () => {
    const s = suggest(10 * M, ABE, [undated('E', 505_000)], {}, { 'split:e:E': M });
    expect([into(s, 'E'), s.total]).toEqual([M, 10 * M]);
  });

  it('keeps unlocked goals within their limit and leaves the rest in place', () => {
    const s = suggest(10 * M, [line('a', 50, 'A'), line('e', 50, 'E')], [undated('E', 505_000)], {}, { 'split:a:A': M });
    expect([into(s, 'A'), into(s, 'E'), s.unallocated]).toEqual([M, 505_000, 8_495_000]);
  });

  it('accepts locks below the amount and rejects locks above it', () => {
    const s = suggest(10 * M, AB, [], {}, { 'split:a:A': 4 * M, 'split:b:B': 2 * M });
    expect([s.total, s.unallocated]).toEqual([6 * M, 4 * M]);
    let caught: unknown;
    try {
      suggest(10 * M, AB, [], {}, { 'split:a:A': 7 * M, 'split:b:B': 5 * M });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(AllocLockError);
    expect((caught as AllocLockError).diff).toBe(2 * M);
  });

  it('property: whole amounts, nothing lost, no goal overfilled', () => {
    let seed = 20261225;
    const rand = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff);
    const int = (max: number) => Math.floor(rand() * max);
    const wallets = ['A', 'B', 'C', 'D', 'E', 'F'];
    const leans = ['none', 'gentle', 'normal', 'strong', 'fastest'] as const;
    for (let i = 0; i < 500; i++) {
      const kinds = Array.from({ length: 1 + int(4) }, (_, k) =>
        line(`k${k}`, 1 + int(60), ...wallets.filter(() => rand() < 0.4)),
      );
      const goals = wallets.filter(() => rand() < 0.5).map((w): SuggestGoal => {
        const mode = (['dated', 'undated', 'finished'] as const)[int(3)]!;
        return {
          walletId: w, kindId: null, mode, missing: int(9 * M), need: mode === 'dated' ? int(3 * M) : 0,
          dueOn: mode === 'dated' ? `2027-0${1 + int(9)}-01` : null, incoming: rand() < 0.2 ? int(M) : 0,
        };
      });
      const recurringToKinds = kinds.filter((k) => k.services.length > 0 && rand() < 0.3).map((k, n) => ({
        ruleId: `r${n}`, label: '', kindId: k.kindId, walletId: k.services[int(k.services.length)]!.walletId,
        amount: 1 + int(2 * M), dueOn: '2027-01-10',
      }));
      const fixedLines = rand() < 0.3 ? [fixed(wallets[int(6)]!, int(3 * M), rand() < 0.5 ? 'linked' : null)] : [];
      const amount = int(30 * M);
      const s = buildSuggestion({
        amount,
        plan: { leanPreset: leans[int(5)]!, roundStep: 10_000, priorityCapPct: 50, fixed: fixedLines, kinds },
        held: kinds.flatMap((k) => k.services.map((x) => ({ kindId: k.kindId, walletId: x.walletId, vnd: int(50 * M) }))),
        priorityFunds: [], yearlyFunds: [], bills: [], recurringToKinds, goals,
      });
      for (const l of s.lines) expect(Number.isInteger(l.amount) && l.amount >= 0, `case ${i} ${l.key} ${l.amount}`).toBe(true);
      expect(s.total + s.unallocated, `case ${i}`).toBe(amount);
      for (const g of goals.filter((x) => x.mode === 'undated')) {
        const automatic =
          fixedLines.filter((f) => f.ruleId && f.walletId === g.walletId).reduce((n, f) => n + f.amount, 0) +
          recurringToKinds.filter((r) => r.walletId === g.walletId).reduce((n, r) => n + r.amount, 0);
        expect(into(s, g.walletId), `case ${i} ${g.walletId}`).toBeLessThanOrEqual(Math.max(g.missing, automatic));
      }
    }
  });
});
