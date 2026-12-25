const EPS = 1e-9;

interface BreakpointEvent {
  lam: number;
  deltaSlope: number;
  deltaActive: number;
}

function finiteNonNegative(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, value);
}

function normalizeCap(rawCap: number | undefined, floor: number): number {
  if (rawCap === undefined || Number.isNaN(rawCap) || rawCap === Infinity) {
    return Infinity;
  }
  if (rawCap === -Infinity) {
    return floor;
  }
  return Math.max(floor, rawCap);
}

function distributeRemaining(
  exact: Map<string, number>,
  caps: Map<string, number>,
  weights: Map<string, number>,
  rest: number,
): number {
  let remaining = rest;

  while (remaining > EPS) {
    const withRoom: { key: string; room: number; weight: number }[] = [];
    for (const [k, v] of exact.entries()) {
      const cap = caps.get(k) ?? Infinity;
      const room = cap - v;
      if (room > EPS) {
        withRoom.push({ key: k, room, weight: weights.get(k) ?? 0 });
      }
    }
    if (withRoom.length === 0) break;

    let totalWeight = 0;
    for (const item of withRoom) {
      totalWeight += item.weight;
    }

    const useEqual = totalWeight <= 0;
    const effTotalWeight = useEqual ? withRoom.length : totalWeight;
    const roundRem = remaining;
    let usedThisRound = 0;
    let anyCapped = false;

    for (const item of withRoom) {
      const w = useEqual ? 1 : item.weight;
      if (w <= 0) continue;
      const add = roundRem * (w / effTotalWeight);
      if (add >= item.room - EPS) {
        const cap = caps.get(item.key) ?? Infinity;
        const prev = exact.get(item.key) ?? 0;
        const used = Math.max(0, cap - prev);
        exact.set(item.key, cap);
        usedThisRound += used;
        anyCapped = true;
      }
    }

    if (anyCapped) {
      remaining = Math.max(0, remaining - usedThisRound);
    } else {
      for (const item of withRoom) {
        const w = useEqual ? 1 : item.weight;
        if (w <= 0) continue;
        const add = remaining * (w / effTotalWeight);
        exact.set(item.key, (exact.get(item.key) ?? 0) + add);
      }
      remaining = 0;
      break;
    }
  }

  return Math.max(0, remaining);
}

export function boundShares(p: {
  weights: Map<string, number>;
  fallback: Map<string, number>;
  floors: Map<string, number>;
  caps: Map<string, number>;
  total: number;
}): { exact: Map<string, number>; pinned: Set<string>; leftover: number } {
  const total = finiteNonNegative(p.total);
  const exact = new Map<string, number>();
  const pinned = new Set<string>();

  if (p.weights.size === 0) {
    return { exact, pinned, leftover: total };
  }

  const normWeights = new Map<string, number>();
  const normFallback = new Map<string, number>();
  const normFloors = new Map<string, number>();
  const normCaps = new Map<string, number>();

  let floorSum = 0;
  const events: BreakpointEvent[] = [];

  for (const [key, rawWeight] of p.weights.entries()) {
    const weight = finiteNonNegative(rawWeight);
    const fb = finiteNonNegative(p.fallback.get(key));
    const floor = finiteNonNegative(p.floors.get(key));
    const cap = normalizeCap(p.caps.get(key), floor);

    normWeights.set(key, weight);
    normFallback.set(key, fb);
    normFloors.set(key, floor);
    normCaps.set(key, cap);
    floorSum += floor;

    if (weight > 0 && cap > floor) {
      events.push({ lam: floor / weight, deltaSlope: weight, deltaActive: 1 });
      if (Number.isFinite(cap)) {
        events.push({ lam: cap / weight, deltaSlope: -weight, deltaActive: -1 });
      }
    }
  }

  // Pass 1: find lambda so sum(clamp(lambda * weight, floor, cap)) === total
  let solutionLam = 0;
  if (total > floorSum + EPS) {
    events.sort((a, b) => a.lam - b.lam);
    let sum = floorSum;
    let slope = 0;
    let active = 0;
    let prevLam = 0;
    let solved = false;

    for (const ev of events) {
      if (ev.lam > prevLam && active > 0 && slope > 0) {
        const segGain = slope * (ev.lam - prevLam);
        if (sum + segGain >= total) {
          solutionLam = prevLam + (total - sum) / slope;
          solved = true;
          break;
        }
        sum += segGain;
      }
      prevLam = ev.lam;
      slope += ev.deltaSlope;
      active += ev.deltaActive;
      if (active <= 0) {
        active = 0;
        slope = 0;
      }
    }

    if (!solved) {
      if (active > 0 && slope > 0) {
        solutionLam = prevLam + (total - sum) / slope;
      } else {
        solutionLam = Infinity;
      }
    }
  }

  let placed = 0;
  for (const key of normWeights.keys()) {
    const weight = normWeights.get(key) ?? 0;
    const floor = normFloors.get(key) ?? 0;
    const cap = normCaps.get(key) ?? Infinity;

    let value = floor;
    if (!Number.isFinite(solutionLam)) {
      value = weight > 0 ? cap : floor;
    } else if (weight > 0 && cap > floor && solutionLam > 0) {
      if (solutionLam <= floor / weight) {
        value = floor;
      } else if (Number.isFinite(cap) && solutionLam >= cap / weight) {
        value = cap;
      } else {
        value = Math.min(cap, Math.max(floor, solutionLam * weight));
      }
    }

    if (!Number.isFinite(value)) {
      value = floor;
    }

    exact.set(key, value);
    placed += value;
  }

  // Pass 2: distribute anything remaining using fallback weights (or equally)
  let leftover = Math.max(0, total - placed);
  if (leftover > EPS) {
    leftover = distributeRemaining(exact, normCaps, normFallback, leftover);
  } else {
    leftover = 0;
  }

  // Determine pinned keys and snap boundary values cleanly
  for (const [key, value] of exact.entries()) {
    const floor = normFloors.get(key) ?? 0;
    const cap = normCaps.get(key) ?? Infinity;
    const atPositiveFloor = floor > 0 && Math.abs(value - floor) <= EPS;
    const atCap = Number.isFinite(cap) && Math.abs(value - cap) <= EPS;
    if (atPositiveFloor || atCap) {
      if (atCap) {
        exact.set(key, cap);
      } else if (atPositiveFloor) {
        exact.set(key, floor);
      }
      pinned.add(key);
    }
  }

  if (leftover <= EPS) {
    leftover = 0;
  }

  return { exact, pinned, leftover };
}
