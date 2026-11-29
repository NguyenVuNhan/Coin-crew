export type LeanPreset = 'none' | 'gentle' | 'normal' | 'strong' | 'fastest';

export const LEAN_STRENGTH: Record<Exclude<LeanPreset, 'fastest'>, number> = {
  none: 0,
  gentle: 0.5,
  normal: 1,
  strong: 2,
};

export interface LeanInput {
  key: string;
  targetBps: number;
  held: number;
}

const MAX_ZERO_HELD_RATIO = 10;
const REM_EPSILON = 1e-9;

function plainSplit(
  entries: ReadonlyArray<{ key: string; target: number }>,
  amount: number,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    out.set(e.key, amount * e.target);
  }
  return out;
}

export function leanShares(
  items: LeanInput[],
  amount: number,
  preset: LeanPreset,
): Map<string, number> {
  const out = new Map<string, number>();
  if (items.length === 0) return out;

  if (amount <= 0) {
    for (const item of items) out.set(item.key, 0);
    return out;
  }

  const totalBps = items.reduce((sum, it) => sum + Math.max(0, it.targetBps), 0);
  if (totalBps <= 0) {
    for (const item of items) out.set(item.key, 0);
    return out;
  }

  const normalized = items.map((it) => ({
    key: it.key,
    target: Math.max(0, it.targetBps) / totalBps,
    held: Math.max(0, it.held),
  }));

  const totalHeld = normalized.reduce((sum, it) => sum + it.held, 0);
  if (preset === 'none' || totalHeld === 0) {
    return plainSplit(normalized, amount);
  }

  if (preset === 'fastest') {
    const afterTotal = totalHeld + amount;
    const gaps = normalized.map((it) => ({
      key: it.key,
      gap: Math.max(0, it.target * afterTotal - it.held),
    }));
    const sumGaps = gaps.reduce((sum, g) => sum + g.gap, 0);
    if (sumGaps <= 0) {
      return plainSplit(normalized, amount);
    }
    for (const g of gaps) {
      out.set(g.key, amount * (g.gap / sumGaps));
    }
    return out;
  }

  const strength = LEAN_STRENGTH[preset];
  const weighted = normalized.map((it) => {
    const actual = it.held / totalHeld;
    const ratio =
      actual === 0
        ? MAX_ZERO_HELD_RATIO
        : Math.min(MAX_ZERO_HELD_RATIO, it.target / actual);
    return {
      key: it.key,
      weight: it.target * Math.pow(ratio, strength),
    };
  });

  const sumW = weighted.reduce((sum, w) => sum + w.weight, 0);
  if (sumW <= 0) {
    return plainSplit(normalized, amount);
  }

  for (const w of weighted) {
    out.set(w.key, amount * (w.weight / sumW));
  }
  return out;
}

export function roundParts(
  exact: Map<string, number>,
  total: number,
  step: number,
  tieOrder: string[],
): Map<string, number> {
  const out = new Map<string, number>();
  const n = exact.size;
  if (n === 0) return out;

  const intTotal = Math.max(0, Math.round(total));
  if (intTotal === 0) {
    for (const key of exact.keys()) out.set(key, 0);
    return out;
  }

  let effStep = Math.max(1, Math.floor(step));
  if (intTotal < effStep * n && effStep > 1000) {
    effStep = 1000;
  }
  if (intTotal < effStep * n && effStep > 1) {
    effStep = 1;
  }

  const tieRank = new Map<string, number>();
  for (let i = 0; i < tieOrder.length; i++) {
    const key = tieOrder[i];
    if (key !== undefined && !tieRank.has(key)) {
      tieRank.set(key, i);
    }
  }

  const parts: Array<{ key: string; idx: number; amount: number; rem: number }> = [];
  let flooredSum = 0;
  let idx = 0;
  for (const [key, rawVal] of exact.entries()) {
    const clamped = Math.max(0, rawVal);
    const floored = Math.floor(clamped / effStep) * effStep;
    parts.push({
      key,
      idx: idx++,
      amount: floored,
      rem: clamped - floored,
    });
    flooredSum += floored;
  }

  const leftover = intTotal - flooredSum;

  if (leftover > 0) {
    const ranked = [...parts].sort((a, b) => {
      if (Math.abs(b.rem - a.rem) > REM_EPSILON) return b.rem - a.rem;
      const ra = tieRank.get(a.key) ?? Number.POSITIVE_INFINITY;
      const rb = tieRank.get(b.key) ?? Number.POSITIVE_INFINITY;
      if (ra !== rb) return ra - rb;
      return a.idx - b.idx;
    });

    const fullSteps = Math.floor(leftover / effStep);
    const subStep = leftover - fullSteps * effStep;

    for (let i = 0; i < fullSteps; i++) {
      const target = ranked[i % n];
      if (target) target.amount += effStep;
    }
    if (subStep > 0) {
      const target = ranked[fullSteps % n];
      if (target) target.amount += subStep;
    }
  } else if (leftover < 0) {
    let excess = -leftover;
    const ranked = [...parts].sort((a, b) => {
      if (Math.abs(a.rem - b.rem) > REM_EPSILON) return a.rem - b.rem;
      const ra = tieRank.get(a.key) ?? Number.POSITIVE_INFINITY;
      const rb = tieRank.get(b.key) ?? Number.POSITIVE_INFINITY;
      if (ra !== rb) return rb - ra;
      return b.idx - a.idx;
    });

    for (const p of ranked) {
      if (excess <= 0) break;
      const take = Math.min(p.amount, excess);
      p.amount -= take;
      excess -= take;
    }
  }

  for (const p of parts) {
    out.set(p.key, p.amount);
  }
  return out;
}
