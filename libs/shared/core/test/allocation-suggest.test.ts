import { describe, it, expect } from 'vitest';
import {
  buildSuggestion,
  AllocLockError,
  type SuggestInput,
  type SuggestPlan,
} from '../src/allocationSuggest';

function makeOwnerPlan(overrides?: Partial<SuggestPlan>): SuggestPlan {
  return {
    leanPreset: 'normal',
    roundStep: 10_000,
    priorityCapPct: 50,
    fixed: [],
    kinds: [
      {
        kindId: 'sav',
        name: 'Tiết kiệm',
        targetBps: 5000,
        services: [{ walletId: 'w-sav', bps: 10_000 }],
      },
      {
        kindId: 'cry',
        name: 'Crypto',
        targetBps: 3000,
        services: [{ walletId: 'w-cry', bps: 10_000 }],
      },
      {
        kindId: 'stk',
        name: 'Cổ phiếu',
        targetBps: 2000,
        services: [{ walletId: 'w-stk', bps: 10_000 }],
      },
    ],
    ...overrides,
  };
}

const OWNER_HELD = [
  { kindId: 'sav', walletId: 'w-sav', vnd: 20_000_000 },
  { kindId: 'cry', walletId: 'w-cry', vnd: 60_000_000 },
  { kindId: 'stk', walletId: 'w-stk', vnd: 20_000_000 },
];

function makeBaseInput(overrides?: Partial<SuggestInput>): SuggestInput {
  return {
    amount: 1_000_000,
    plan: makeOwnerPlan(),
    held: OWNER_HELD,
    priorityFunds: [],
    yearlyFunds: [],
    bills: [],
    recurringToKinds: [],
    ...overrides,
  };
}

describe('buildSuggestion', () => {
  it('owner 1M: every kind > 0, crypto least, sum === 1_000_000', () => {
    const res = buildSuggestion(makeBaseInput({ amount: 1_000_000 }));
    expect(res.total).toBe(1_000_000);

    const split = res.lines.filter((l) => l.section === 'split');
    expect(split).toHaveLength(3);

    const byKind = new Map(split.map((l) => [l.kindId, l.amount]));
    expect(byKind.get('sav')).toBe(780_000);
    expect(byKind.get('cry')).toBe(90_000);
    expect(byKind.get('stk')).toBe(130_000);

    for (const l of split) {
      expect(l.amount).toBeGreaterThan(0);
    }
    expect(byKind.get('cry')!).toBeLessThan(byKind.get('stk')!);
    expect(byKind.get('cry')!).toBeLessThan(byKind.get('sav')!);
    expect(res.lines.reduce((s, l) => s + l.amount, 0)).toBe(1_000_000);
  });

  it('fixed 40M then split 10M', () => {
    const plan = makeOwnerPlan({
      fixed: [
        {
          id: 'f-house',
          walletId: 'w-house',
          amount: 40_000_000,
          ruleId: null,
          label: 'Trả nợ nhà',
        },
      ],
    });
    const res = buildSuggestion(makeBaseInput({ amount: 50_000_000, plan }));
    expect(res.total).toBe(50_000_000);

    const fixedLines = res.lines.filter((l) => l.section === 'fixed');
    expect(fixedLines).toHaveLength(1);
    expect(fixedLines[0]?.amount).toBe(40_000_000);
    expect(fixedLines[0]?.reason).toBe('fixed');
    expect(fixedLines[0]?.walletId).toBe('w-house');

    const splitLines = res.lines.filter((l) => l.section === 'split');
    expect(splitLines.reduce((s, l) => s + l.amount, 0)).toBe(10_000_000);

    const byKind = new Map(splitLines.map((l) => [l.kindId, l.amount]));
    expect(byKind.get('sav')).toBe(7_810_000);
    expect(byKind.get('cry')).toBe(940_000);
    expect(byKind.get('stk')).toBe(1_250_000);
  });

  it('yearlyFunds replaces fixed line amount', () => {
    const plan = makeOwnerPlan({
      fixed: [
        {
          id: 'f-house',
          walletId: 'w-house',
          amount: 10_000_000,
          ruleId: null,
          label: 'Trả nợ nhà',
        },
      ],
    });
    const res = buildSuggestion(
      makeBaseInput({
        amount: 50_000_000,
        plan,
        yearlyFunds: [{ fixedId: 'f-house', need: 40_000_000 }],
      }),
    );
    const fixedLine = res.lines.find((l) => l.section === 'fixed');
    expect(fixedLine?.amount).toBe(40_000_000);
    const splitSum = res.lines
      .filter((l) => l.section === 'split')
      .reduce((s, l) => s + l.amount, 0);
    expect(splitSum).toBe(10_000_000);
    expect(res.total).toBe(50_000_000);
  });

  it('fixed linked to a rule is not also a bill', () => {
    const plan = makeOwnerPlan({
      fixed: [
        {
          id: 'f-house',
          walletId: 'w-house',
          amount: 40_000_000,
          ruleId: 'rule-house',
          label: 'Trả nợ nhà',
        },
      ],
    });
    const res = buildSuggestion(
      makeBaseInput({
        amount: 50_000_000,
        plan,
        bills: [
          { ruleId: 'rule-house', label: 'Trả nợ nhà', amount: 40_000_000 },
          { ruleId: 'rule-net', label: 'Internet', amount: 400_000 },
        ],
      }),
    );

    const fixedLines = res.lines.filter((l) => l.section === 'fixed');
    expect(fixedLines).toHaveLength(1);
    expect(fixedLines[0]?.reason).toBe('fixed_rule');
    expect(fixedLines[0]?.amount).toBe(40_000_000);

    const billLines = res.lines.filter((l) => l.section === 'bills');
    expect(billLines).toHaveLength(1);
    expect(billLines[0]?.amount).toBe(400_000);
    expect(billLines[0]?.reason).toBe('bill');

    const splitSum = res.lines
      .filter((l) => l.section === 'split')
      .reduce((s, l) => s + l.amount, 0);
    expect(splitSum).toBe(9_600_000);
    expect(res.total).toBe(50_000_000);
  });

  it('bills set aside', () => {
    const res = buildSuggestion(
      makeBaseInput({
        amount: 10_000_000,
        bills: [
          { ruleId: 'b-elec', label: 'Điện', amount: 1_500_000 },
          { ruleId: 'b-net', label: 'Internet', amount: 900_000 },
        ],
      }),
    );

    const billLines = res.lines.filter((l) => l.section === 'bills');
    expect(billLines).toHaveLength(2);
    expect(billLines.every((l) => l.reason === 'bill' && l.walletId === null)).toBe(true);
    expect(billLines.reduce((s, l) => s + l.amount, 0)).toBe(2_400_000);

    const splitSum = res.lines
      .filter((l) => l.section === 'split')
      .reduce((s, l) => s + l.amount, 0);
    expect(splitSum).toBe(7_600_000);
    expect(res.total).toBe(10_000_000);
  });

  it('priority fund capped at 50%', () => {
    const res = buildSuggestion(
      makeBaseInput({
        amount: 10_000_000,
        priorityFunds: [{ walletId: 'w-emg', kindId: 'sav', missing: 30_000_000 }],
      }),
    );

    const pfLine = res.lines.find((l) => l.reason === 'priority_fund');
    expect(pfLine).toBeDefined();
    expect(pfLine?.amount).toBe(5_000_000);
    expect(pfLine?.walletId).toBe('w-emg');
    expect(pfLine?.kindId).toBe('sav');

    const splitSum = res.lines
      .filter((l) => l.section === 'split')
      .reduce((s, l) => s + l.amount, 0);
    expect(splitSum).toBe(5_000_000);
    expect(res.total).toBe(10_000_000);
  });

  it('recurring buy below share', () => {
    const plan: SuggestPlan = {
      leanPreset: 'none',
      roundStep: 10_000,
      priorityCapPct: 50,
      fixed: [],
      kinds: [
        {
          kindId: 'sav',
          name: 'Tiết kiệm',
          targetBps: 5000,
          services: [{ walletId: 'w-sav', bps: 10_000 }],
        },
        {
          kindId: 'stk',
          name: 'Cổ phiếu',
          targetBps: 3500,
          services: [{ walletId: 'w-ssi', bps: 10_000 }],
        },
        {
          kindId: 'etf',
          name: 'ETF',
          targetBps: 1500,
          services: [{ walletId: 'w-ssi', bps: 10_000 }],
        },
      ],
    };

    const res = buildSuggestion({
      amount: 10_000_000,
      plan,
      held: [],
      priorityFunds: [],
      yearlyFunds: [],
      bills: [],
      recurringToKinds: [
        {
          ruleId: 'r-etf',
          label: 'Mua ETF hàng tháng',
          kindId: 'etf',
          walletId: 'w-ssi',
          amount: 1_000_000,
          dueOn: '2026-12-05',
        },
      ],
    });

    const etfLine = res.lines.find((l) => l.kindId === 'etf');
    expect(etfLine?.amount).toBe(1_500_000);
    expect(res.advice).toEqual([]);
    expect(res.total).toBe(10_000_000);
  });

  it('recurring buy above share floors and others scale', () => {
    const plan: SuggestPlan = {
      leanPreset: 'none',
      roundStep: 10_000,
      priorityCapPct: 50,
      fixed: [],
      kinds: [
        {
          kindId: 'sav',
          name: 'Tiết kiệm',
          targetBps: 5000,
          services: [{ walletId: 'w-sav', bps: 10_000 }],
        },
        {
          kindId: 'stk',
          name: 'Cổ phiếu',
          targetBps: 3800,
          services: [{ walletId: 'w-ssi', bps: 10_000 }],
        },
        {
          kindId: 'etf',
          name: 'ETF',
          targetBps: 1200,
          services: [{ walletId: 'w-ssi', bps: 10_000 }],
        },
      ],
    };

    const res = buildSuggestion({
      amount: 10_000_000,
      plan,
      held: [],
      priorityFunds: [],
      yearlyFunds: [],
      bills: [],
      recurringToKinds: [
        {
          ruleId: 'r-etf',
          label: 'Mua ETF hàng tháng',
          kindId: 'etf',
          walletId: 'w-ssi',
          amount: 2_000_000,
          dueOn: '2026-12-05',
        },
      ],
    });

    const etfLine = res.lines.find((l) => l.kindId === 'etf');
    expect(etfLine?.amount).toBe(2_000_000);
    expect(etfLine?.reason).toBe('recurring');

    const otherSum = res.lines
      .filter((l) => l.kindId !== 'etf')
      .reduce((s, l) => s + l.amount, 0);
    expect(otherSum).toBe(8_000_000);
    expect(res.total).toBe(10_000_000);

    expect(res.advice).toEqual([
      {
        ruleId: 'r-etf',
        kindId: 'etf',
        current: 2_000_000,
        suggested: 1_200_000,
      },
    ]);
  });

  it('R floors exceed free money → paid by dueOn, rest short', () => {
    const plan: SuggestPlan = {
      leanPreset: 'none',
      roundStep: 10_000,
      priorityCapPct: 50,
      fixed: [],
      kinds: [
        {
          kindId: 'sav',
          name: 'Tiết kiệm',
          targetBps: 5000,
          services: [{ walletId: 'w-sav', bps: 10_000 }],
        },
        {
          kindId: 'etf',
          name: 'ETF',
          targetBps: 5000,
          services: [{ walletId: 'w-ssi', bps: 10_000 }],
        },
      ],
    };

    const res = buildSuggestion({
      amount: 2_500_000,
      plan,
      held: [],
      priorityFunds: [],
      yearlyFunds: [],
      bills: [],
      recurringToKinds: [
        {
          ruleId: 'r-late',
          label: 'Mua ETF 2',
          kindId: 'etf',
          walletId: 'w-ssi',
          amount: 2_000_000,
          dueOn: '2026-12-15',
        },
        {
          ruleId: 'r-early',
          label: 'Gửi tiết kiệm',
          kindId: 'sav',
          walletId: 'w-sav',
          amount: 2_000_000,
          dueOn: '2026-12-05',
        },
        {
          ruleId: 'r-last',
          label: 'Mua ETF 3',
          kindId: 'etf',
          walletId: 'w-ssi',
          amount: 1_000_000,
          dueOn: '2026-12-25',
        },
      ],
    });

    expect(res.total).toBe(2_500_000);
    expect(res.lines).toHaveLength(3);
    expect(res.lines[0]?.amount).toBe(2_000_000);
    expect(res.lines[0]?.reason).toBe('recurring');
    expect(res.lines[0]?.kindId).toBe('sav');

    expect(res.lines[1]?.amount).toBe(500_000);
    expect(res.lines[1]?.reason).toBe('short');
    expect(res.lines[1]?.kindId).toBe('etf');

    expect(res.lines[2]?.amount).toBe(0);
    expect(res.lines[2]?.reason).toBe('short');
    expect(res.lines[2]?.kindId).toBe('etf');
  });

  it('amount below fixed lines → later fixed lines short, no split lines, total === amount', () => {
    const plan = makeOwnerPlan({
      fixed: [
        { id: 'f1', walletId: 'w-house', amount: 20_000_000, ruleId: null, label: 'Nhà' },
        { id: 'f2', walletId: 'w-edu', amount: 20_000_000, ruleId: null, label: 'Học phí' },
        { id: 'f3', walletId: 'w-ins', amount: 5_000_000, ruleId: null, label: 'Bảo hiểm' },
      ],
    });

    // Partially covered
    const partial = buildSuggestion(makeBaseInput({ amount: 30_000_000, plan }));
    expect(partial.total).toBe(30_000_000);
    expect(partial.lines.filter((l) => l.section === 'split')).toHaveLength(0);
    expect(partial.lines.map((l) => ({ amount: l.amount, reason: l.reason }))).toEqual([
      { amount: 20_000_000, reason: 'fixed' },
      { amount: 10_000_000, reason: 'short' },
      { amount: 0, reason: 'short' },
    ]);

    // Zero amount
    const zero = buildSuggestion(makeBaseInput({ amount: 0, plan }));
    expect(zero.total).toBe(0);
    expect(zero.lines.filter((l) => l.section === 'split')).toHaveLength(0);
    expect(zero.lines.map((l) => ({ amount: l.amount, reason: l.reason }))).toEqual([
      { amount: 0, reason: 'short' },
      { amount: 0, reason: 'short' },
      { amount: 0, reason: 'short' },
    ]);
  });

  it('services lean inside a kind; wallet held but not in plan gets 0 with not_in_plan', () => {
    const plan: SuggestPlan = {
      leanPreset: 'normal',
      roundStep: 10_000,
      priorityCapPct: 50,
      fixed: [],
      kinds: [
        {
          kindId: 'stk',
          name: 'Cổ phiếu',
          targetBps: 10_000,
          services: [
            { walletId: 'w-ssi', bps: 5000 },
            { walletId: 'w-vcbf', bps: 5000 },
          ],
        },
      ],
    };

    const res = buildSuggestion({
      amount: 10_000_000,
      plan,
      held: [
        { kindId: 'stk', walletId: 'w-ssi', vnd: 80_000_000 },
        { kindId: 'stk', walletId: 'w-vcbf', vnd: 20_000_000 },
        { kindId: 'stk', walletId: 'w-old', vnd: 15_000_000 },
      ],
      priorityFunds: [],
      yearlyFunds: [],
      bills: [],
      recurringToKinds: [],
    });

    expect(res.total).toBe(10_000_000);
    const ssi = res.lines.find((l) => l.walletId === 'w-ssi');
    const vcbf = res.lines.find((l) => l.walletId === 'w-vcbf');
    const old = res.lines.find((l) => l.walletId === 'w-old');

    expect(ssi).toBeDefined();
    expect(vcbf).toBeDefined();
    expect(vcbf!.amount).toBeGreaterThan(ssi!.amount);
    expect(ssi!.amount + vcbf!.amount).toBe(10_000_000);

    expect(old).toBeDefined();
    expect(old?.amount).toBe(0);
    expect(old?.reason).toBe('not_in_plan');
  });

  it('transfers merge lines to the same wallet with parts per kind', () => {
    const plan: SuggestPlan = {
      leanPreset: 'none',
      roundStep: 10_000,
      priorityCapPct: 50,
      fixed: [],
      kinds: [
        {
          kindId: 'sav',
          name: 'Tiết kiệm',
          targetBps: 5000,
          services: [{ walletId: 'w-sav', bps: 10_000 }],
        },
        {
          kindId: 'stk',
          name: 'Cổ phiếu',
          targetBps: 3000,
          services: [{ walletId: 'w-ssi', bps: 10_000 }],
        },
        {
          kindId: 'etf',
          name: 'ETF',
          targetBps: 2000,
          services: [{ walletId: 'w-ssi', bps: 10_000 }],
        },
      ],
    };

    const res = buildSuggestion({
      amount: 10_000_000,
      plan,
      held: [],
      priorityFunds: [],
      yearlyFunds: [],
      bills: [],
      recurringToKinds: [],
    });

    expect(res.transfers).toHaveLength(2);
    const ssiTransfer = res.transfers.find((t) => t.walletId === 'w-ssi');
    expect(ssiTransfer).toEqual({
      walletId: 'w-ssi',
      amount: 5_000_000,
      parts: [
        { kindId: 'stk', amount: 3_000_000 },
        { kindId: 'etf', amount: 2_000_000 },
      ],
    });
  });

  it('locks: a locked line keeps its amount, other split lines rebalance proportionally, total unchanged', () => {
    const base = buildSuggestion(makeBaseInput({ amount: 1_000_000 }));
    const cryLine = base.lines.find((l) => l.kindId === 'cry')!;
    const locks = new Map<string, number>([[cryLine.key, 200_000]]);

    const locked = buildSuggestion(makeBaseInput({ amount: 1_000_000 }), locks);
    expect(locked.total).toBe(1_000_000);

    const newCry = locked.lines.find((l) => l.kindId === 'cry')!;
    const newSav = locked.lines.find((l) => l.kindId === 'sav')!;
    const newStk = locked.lines.find((l) => l.kindId === 'stk')!;

    expect(newCry.amount).toBe(200_000);
    expect(newCry.locked).toBe(true);
    expect(newSav.locked).toBe(false);
    expect(newStk.locked).toBe(false);
    expect(newSav.amount + newStk.amount).toBe(800_000);
    // sav (780k) and stk (130k) had ratio 6:1 → 800k split 6:1 ≈ 685.7k / 114.3k → 690k / 110k
    expect(newSav.amount).toBe(690_000);
    expect(newStk.amount).toBe(110_000);
  });

  it('locks: all locked with a difference throws AllocLockError with diff', () => {
    const base = buildSuggestion(makeBaseInput({ amount: 1_000_000 }));
    const allLocks = new Map<string, number>();
    for (const l of base.lines) {
      allLocks.set(l.key, l.amount + 50_000);
    }

    let caught: unknown;
    try {
      buildSuggestion(makeBaseInput({ amount: 1_000_000 }), allLocks);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(AllocLockError);
    expect((caught as AllocLockError).diff).toBe(150_000);
  });

  it('reason pctOff: under/over carry |actual−target| in whole percent', () => {
    const res = buildSuggestion(makeBaseInput({ amount: 1_000_000 }));
    const sav = res.lines.find((l) => l.kindId === 'sav')!;
    const cry = res.lines.find((l) => l.kindId === 'cry')!;
    const stk = res.lines.find((l) => l.kindId === 'stk')!;

    expect(sav.reason).toBe('under');
    expect(sav.pctOff).toBe(30);

    expect(cry.reason).toBe('over');
    expect(cry.pctOff).toBe(30);

    expect(stk.reason).toBe('on_target');
    expect(stk.pctOff).toBeUndefined();
  });

  it('normalizes kind targets when kinds sum below 10000 bps (e.g. 40/35/5 beside a 20% loan)', () => {
    const plan = makeOwnerPlan({
      leanPreset: 'none',
      kinds: [
        { kindId: 'k1', name: 'A', targetBps: 4000, services: [{ walletId: 'w1', bps: 10_000 }] },
        { kindId: 'k2', name: 'B', targetBps: 3500, services: [{ walletId: 'w2', bps: 10_000 }] },
        { kindId: 'k3', name: 'C', targetBps: 500, services: [{ walletId: 'w3', bps: 10_000 }] },
      ],
    });

    // Held matches 50% / 43.75% / 6.25% (normalized 40/35/5 out of 80) -> all on_target
    const balanced = buildSuggestion(
      makeBaseInput({
        amount: 80_000_000,
        plan,
        held: [
          { kindId: 'k1', walletId: 'w1', vnd: 50_000_000 },
          { kindId: 'k2', walletId: 'w2', vnd: 43_750_000 },
          { kindId: 'k3', walletId: 'w3', vnd: 6_250_000 },
        ],
      }),
    );
    const byKind = new Map(
      balanced.lines.filter((l) => l.section === 'split').map((l) => [l.kindId, l]),
    );
    expect(byKind.get('k1')).toMatchObject({ amount: 40_000_000, reason: 'on_target' });
    expect(byKind.get('k2')).toMatchObject({ amount: 35_000_000, reason: 'on_target' });
    expect(byKind.get('k3')).toMatchObject({ amount: 5_000_000, reason: 'on_target' });
    expect(byKind.get('k1')?.pctOff).toBeUndefined();
    expect(byKind.get('k2')?.pctOff).toBeUndefined();
    expect(byKind.get('k3')?.pctOff).toBeUndefined();

    // Held 30% / 50% / 20% -> compared against normalized 50% / 43.75% / 6.25%
    const offTarget = buildSuggestion(
      makeBaseInput({
        amount: 80_000_000,
        plan,
        held: [
          { kindId: 'k1', walletId: 'w1', vnd: 30_000_000 },
          { kindId: 'k2', walletId: 'w2', vnd: 50_000_000 },
          { kindId: 'k3', walletId: 'w3', vnd: 20_000_000 },
        ],
      }),
    );
    const offByKind = new Map(
      offTarget.lines.filter((l) => l.section === 'split').map((l) => [l.kindId, l]),
    );
    expect(offByKind.get('k1')).toMatchObject({ reason: 'under', pctOff: 20 });
    expect(offByKind.get('k2')).toMatchObject({ reason: 'over', pctOff: 6 });
    expect(offByKind.get('k3')).toMatchObject({ reason: 'over', pctOff: 14 });
  });
});
