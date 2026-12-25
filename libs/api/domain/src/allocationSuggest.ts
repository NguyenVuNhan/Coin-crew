import type { GoalMode, LeanPreset, RuleAdvice, Suggestion, SuggestLine } from '@cc/core-allocation';
import { type LeanInput, leanShares, roundParts } from './allocation';
import { boundShares } from './boundShares';

export interface SuggestPlan {
  leanPreset: LeanPreset;
  roundStep: number;
  priorityCapPct: number;
  fixed: {
    id: string;
    walletId: string;
    amount: number;
    ruleId: string | null;
    label: string;
  }[];
  kinds: {
    kindId: string;
    name: string;
    targetBps: number;
    services: { walletId: string; bps: number }[];
  }[];
}

/** A saving wallet's goal, in whole VND. */
export interface SuggestGoal {
  walletId: string;
  kindId: string | null;
  mode: GoalMode;
  missing: number;
  /** What a dated goal asks for this payday; 0 for the other modes. */
  need: number;
  dueOn: string | null;
  /** Automatic transfers into this wallet that are not in `plan.fixed` or `recurringToKinds`. */
  incoming: number;
}

export interface SuggestInput {
  amount: number;
  plan: SuggestPlan;
  held: { kindId: string; walletId: string; vnd: number }[];
  priorityFunds: { walletId: string; kindId: string | null; missing: number }[];
  yearlyFunds: { fixedId: string; need: number }[];
  goals?: SuggestGoal[];
  bills: { ruleId: string; label: string; amount: number }[];
  recurringToKinds: {
    ruleId: string;
    label: string;
    kindId: string;
    walletId: string;
    amount: number;
    dueOn: string;
  }[];
}

export class AllocLockError extends Error {
  readonly diff: number;

  constructor(diff: number) {
    super(`Locked lines differ from total by ${diff}`);
    this.name = 'AllocLockError';
    this.diff = diff;
  }
}

const FLOAT_EPSILON = 1e-6;

function roundToStep(raw: number, step: number, maxAllowed: number): number {
  if (raw <= 0 || maxAllowed <= 0) return 0;
  let effStep = Math.max(1, Math.floor(step));
  if (raw < effStep && effStep > 1000) effStep = 1000;
  if (raw < effStep && effStep > 1) effStep = 1;
  const rounded = Math.round(raw / effStep) * effStep;
  return Math.max(0, Math.min(maxAllowed, rounded));
}

/** Rounds shares to the step. Amounts pinned at a limit stay exact, and nothing is rounded past its cap. */
function roundBounded(
  exact: Map<string, number>,
  pinned: Set<string>,
  caps: Map<string, number>,
  total: number,
  step: number,
  tieOrder: string[],
): { amounts: Map<string, number>; leftover: number } {
  const amounts = new Map<string, number>();
  const free = new Map<string, number>();
  let rest = total;
  for (const [key, value] of exact) {
    if (pinned.has(key)) {
      const amount = Math.max(0, Math.round(value));
      amounts.set(key, amount);
      rest -= amount;
    } else {
      free.set(key, value);
    }
  }
  if (free.size === 0) return { amounts, leftover: Math.max(0, rest) };

  let excess = 0;
  for (const [key, value] of roundParts(free, rest, step, tieOrder.filter((k) => free.has(k)))) {
    const amount = Math.min(value, caps.get(key) ?? Infinity);
    amounts.set(key, amount);
    excess += value - amount;
  }
  for (const key of [...tieOrder.filter((k) => free.has(k)), ...pinned]) {
    if (excess <= 0) break;
    const current = amounts.get(key);
    if (current === undefined) continue;
    const add = Math.min(excess, (caps.get(key) ?? Infinity) - current);
    if (add <= 0) continue;
    amounts.set(key, current + add);
    excess -= add;
  }
  return { amounts, leftover: excess };
}

function applyLocks(
  lines: SuggestLine[],
  totalAmount: number,
  step: number,
  locks: Map<string, number>,
  caps: Map<string, number>,
  automatic: Set<string>,
): void {
  if (locks.size === 0) return;

  for (const line of lines) {
    if (locks.has(line.key)) {
      line.amount = Math.max(0, Math.round(locks.get(line.key)!));
      line.locked = true;
    }
  }

  const eligible = lines.filter(
    (l) =>
      l.section === 'split' && !l.locked && l.reason !== 'not_in_plan' && !automatic.has(l.key),
  );

  let nonEligibleSum = 0;
  for (const line of lines) {
    if (!eligible.includes(line)) {
      nonEligibleSum += line.amount;
    }
  }

  const targetForEligible = totalAmount - nonEligibleSum;

  if (targetForEligible < 0) {
    throw new AllocLockError(nonEligibleSum - totalAmount);
  }

  // Unlocked lines take the difference up to their goals; the rest stays in the source wallet.
  const keys = eligible.map((l) => l.key);
  const shares = boundShares({
    weights: new Map(eligible.map((l) => [l.key, l.amount])),
    fallback: new Map(keys.map((k) => [k, 1])),
    floors: new Map(),
    caps,
    total: targetForEligible,
  });
  const { amounts } = roundBounded(shares.exact, shares.pinned, caps, targetForEligible, step, keys);
  for (const line of eligible) {
    line.amount = amounts.get(line.key) ?? 0;
  }
}

function buildTransfers(
  lines: SuggestLine[],
): {
  walletId: string;
  amount: number;
  parts: { kindId: string | null; amount: number }[];
}[] {
  const byWallet = new Map<
    string,
    {
      walletId: string;
      amount: number;
      parts: { kindId: string | null; amount: number }[];
    }
  >();

  for (const line of lines) {
    if (line.walletId === null || line.amount <= 0) continue;

    let entry = byWallet.get(line.walletId);
    if (!entry) {
      entry = { walletId: line.walletId, amount: 0, parts: [] };
      byWallet.set(line.walletId, entry);
    }

    entry.amount += line.amount;
    const existingPart = entry.parts.find((p) => p.kindId === line.kindId);
    if (existingPart) {
      existingPart.amount += line.amount;
    } else {
      entry.parts.push({ kindId: line.kindId, amount: line.amount });
    }
  }

  return [...byWallet.values()];
}

export function buildSuggestion(
  input: SuggestInput,
  locks?: Map<string, number>,
): Suggestion {
  const amount = Math.max(0, Math.round(input.amount));
  const { plan } = input;
  const step = Math.max(1, Math.floor(plan.roundStep || 10_000));

  const lines: SuggestLine[] = [];
  const advice: RuleAdvice[] = [];
  let free = amount;

  const yearlyNeedByFixedId = new Map<string, number>();
  for (const yf of input.yearlyFunds) {
    yearlyNeedByFixedId.set(yf.fixedId, Math.max(0, Math.round(yf.need)));
  }

  const linkedRuleIds = new Set<string>();
  for (const f of plan.fixed) {
    if (f.ruleId !== null) linkedRuleIds.add(f.ruleId);
  }

  const planKindIds = new Set(plan.kinds.map((k) => k.kindId));
  const activeRecurring = input.recurringToKinds.filter(
    (r) => !linkedRuleIds.has(r.ruleId) && r.amount > 0 && planKindIds.has(r.kindId),
  );

  // Saving goals. A dated or finished goal's wallet is out of the split; an undated one may take
  // what it is still missing after the money that arrives on its own.
  const goals = new Map((input.goals ?? []).map((g) => [g.walletId, g]));
  const outOfSplit = new Set<string>();
  const automaticInto = new Map<string, number>();
  const roomOf = new Map<string, number>();
  for (const g of goals.values()) {
    let automatic = g.incoming;
    for (const f of plan.fixed) {
      if (f.ruleId !== null && f.walletId === g.walletId) automatic += Math.max(0, Math.round(f.amount));
    }
    for (const r of activeRecurring) {
      if (r.walletId === g.walletId) automatic += Math.round(r.amount);
    }
    automaticInto.set(g.walletId, automatic);
    if (g.mode === 'undated') roomOf.set(g.walletId, Math.max(0, g.missing - automatic));
    else outOfSplit.add(g.walletId);
  }

  // 1. Fixed lines (in order; stop at 0, later lines shown as 'short')
  for (const f of plan.fixed) {
    const typed = f.ruleId === null;
    if (typed && outOfSplit.has(f.walletId)) continue;
    let requested = yearlyNeedByFixedId.has(f.id)
      ? yearlyNeedByFixedId.get(f.id)!
      : Math.max(0, Math.round(f.amount));
    const room = typed ? roomOf.get(f.walletId) : undefined;
    if (room !== undefined) {
      requested = Math.min(requested, room);
      roomOf.set(f.walletId, room - Math.min(requested, free));
    }

    if (free >= requested) {
      free -= requested;
      lines.push({
        key: `fixed:${f.id}`,
        section: 'fixed',
        kindId: null,
        walletId: f.walletId,
        amount: requested,
        reason: f.ruleId !== null ? 'fixed_rule' : 'fixed',
        locked: false,
      });
    } else {
      const alloc = free;
      free = 0;
      lines.push({
        key: `fixed:${f.id}`,
        section: 'fixed',
        kindId: null,
        walletId: f.walletId,
        amount: alloc,
        reason: 'short',
        locked: false,
      });
    }
  }

  // 2. Priority funds (§8.2)
  if (free > 0 && input.priorityFunds.length > 0) {
    const capFraction = Math.max(0, Math.min(100, plan.priorityCapPct)) / 100;
    let priorityBudget = Math.floor(free * capFraction);

    for (const pf of input.priorityFunds) {
      if (free <= 0 || priorityBudget <= 0) break;
      const missing = Math.max(0, Math.round(pf.missing));
      if (missing <= 0) continue;

      const maxTake = Math.min(priorityBudget, free);
      const raw = Math.min(missing, maxTake);
      const take = roundToStep(raw, step, maxTake);
      if (take <= 0) continue;

      free -= take;
      priorityBudget -= take;
      lines.push({
        key: `priority:${pf.walletId}`,
        section: 'fixed',
        kindId: pf.kindId,
        walletId: pf.walletId,
        amount: take,
        reason: 'priority_fund',
        locked: false,
      });
    }
  }

  // 3. Bills due before next payday (§8.3)
  if (free > 0 && input.bills.length > 0) {
    for (const b of input.bills) {
      if (linkedRuleIds.has(b.ruleId)) continue;
      const req = Math.max(0, Math.round(b.amount));
      if (req <= 0) continue;

      if (free >= req) {
        free -= req;
        lines.push({
          key: `bill:${b.ruleId}`,
          section: 'bills',
          kindId: null,
          walletId: null,
          amount: req,
          reason: 'bill',
          locked: false,
        });
      } else {
        const alloc = free;
        free = 0;
        lines.push({
          key: `bill:${b.ruleId}`,
          section: 'bills',
          kindId: null,
          walletId: null,
          amount: alloc,
          reason: 'short',
          locked: false,
        });
      }
    }
  }

  // 4. Transfers and buys that happen on their own come before goals (§8.3).
  const automaticLines = new Set<string>();
  const pushRecurring = (r: (typeof activeRecurring)[number], paid: number): void => {
    lines.push({
      key: `recurring:${r.ruleId}`,
      section: 'split',
      kindId: r.kindId,
      walletId: r.walletId,
      amount: paid,
      reason: paid < Math.round(r.amount) ? 'short' : 'recurring',
      locked: false,
    });
  };
  const recurringTotal = activeRecurring.reduce((s, r) => s + Math.round(r.amount), 0);
  let splitFloor = 0;
  if (free > 0 && recurringTotal > free) {
    // They exceed the free money: pay in dueOn order, the rest is 'short'.
    const byDate = [...activeRecurring].sort((a, b) => a.dueOn.localeCompare(b.dueOn));
    for (const r of byDate) {
      const paid = Math.min(free, Math.round(r.amount));
      free -= paid;
      pushRecurring(r, paid);
    }
  } else if (free > 0) {
    for (const r of activeRecurring) {
      const amt = Math.round(r.amount);
      if (outOfSplit.has(r.walletId)) {
        free -= amt;
        automaticLines.add(`recurring:${r.ruleId}`);
        pushRecurring(r, amt);
      } else {
        splitFloor += amt;
      }
    }
  }

  // 5. Dated goals, earliest date first
  const datedGoals = [...goals.values()]
    .filter((g) => g.mode === 'dated')
    .sort((a, b) => (a.dueOn ?? '').localeCompare(b.dueOn ?? ''));
  for (const g of datedGoals) {
    const ask = Math.max(0, Math.min(g.need, g.missing) - (automaticInto.get(g.walletId) ?? 0));
    if (ask <= 0) continue;
    const take = Math.min(ask, Math.max(0, free - splitFloor));
    free -= take;
    lines.push({
      key: `goal:${g.walletId}`,
      section: 'fixed',
      kindId: g.kindId,
      walletId: g.walletId,
      amount: take,
      reason: take < ask ? 'short' : 'goal',
      locked: false,
    });
  }

  // 6. Split the rest by kind (§8.1, §8.3, §8.4) and service (§8.1, §8.5)
  const lineCaps = new Map<string, number>();
  const splitRecurring = activeRecurring.filter((r) => !outOfSplit.has(r.walletId));
  for (const [walletId, room] of roomOf) {
    if (room <= 0 && !splitRecurring.some((r) => r.walletId === walletId)) outOfSplit.add(walletId);
  }
  const kinds = plan.kinds.flatMap((k) => {
    if (k.services.length === 0) return [k];
    const services = k.services.filter((s) => !outOfSplit.has(s.walletId));
    return services.length > 0 ? [{ ...k, services }] : [];
  });
  if (free > 0 && kinds.length > 0) {
    const heldByKind = new Map<string, number>();
    const heldByKindWallet = new Map<string, Map<string, number>>();
    for (const h of input.held) {
      if (outOfSplit.has(h.walletId)) continue;
      const vnd = Math.max(0, h.vnd);
      heldByKind.set(h.kindId, (heldByKind.get(h.kindId) ?? 0) + vnd);
      let walletMap = heldByKindWallet.get(h.kindId);
      if (!walletMap) {
        walletMap = new Map<string, number>();
        heldByKindWallet.set(h.kindId, walletMap);
      }
      walletMap.set(h.walletId, (walletMap.get(h.walletId) ?? 0) + vnd);
    }

    const totalHeldInPlan = kinds.reduce(
      (s, k) => s + (heldByKind.get(k.kindId) ?? 0),
      0,
    );

    const totalKindBps = kinds.reduce((s, k) => s + Math.max(0, k.targetBps), 0);
    const kindReasonInfo = new Map<
      string,
      { reason: 'on_target' | 'under' | 'over'; pctOff?: number }
    >();
    for (const k of kinds) {
      if (totalHeldInPlan === 0) {
        kindReasonInfo.set(k.kindId, { reason: 'on_target' });
      } else {
        const targetPct =
          totalKindBps > 0 ? (Math.max(0, k.targetBps) / totalKindBps) * 100 : 0;
        const actualPct = ((heldByKind.get(k.kindId) ?? 0) / totalHeldInPlan) * 100;
        const diffPct = actualPct - targetPct;
        const absDiff = Math.round(Math.abs(diffPct));
        if (absDiff === 0) {
          kindReasonInfo.set(k.kindId, { reason: 'on_target' });
        } else if (diffPct < 0) {
          kindReasonInfo.set(k.kindId, { reason: 'under', pctOff: absDiff });
        } else {
          kindReasonInfo.set(k.kindId, { reason: 'over', pctOff: absDiff });
        }
      }
    }

    const kindFloors = new Map<string, number>();
    const recurringByKind = new Map<string, typeof activeRecurring>();
    for (const r of splitRecurring) {
      kindFloors.set(r.kindId, (kindFloors.get(r.kindId) ?? 0) + Math.round(r.amount));
      const list = recurringByKind.get(r.kindId) ?? [];
      list.push(r);
      recurringByKind.set(r.kindId, list);
    }

    const svcFloorsOf = (kindId: string): Map<string, number> => {
      const floors = new Map<string, number>();
      for (const r of recurringByKind.get(kindId) ?? []) {
        floors.set(r.walletId, (floors.get(r.walletId) ?? 0) + Math.round(r.amount));
      }
      return floors;
    };

    // A goal wallet on several lines shares its room between them by plan weight, so they cannot overfill it.
    const svcCaps = new Map<string, Map<string, number>>(kinds.map((k) => [k.kindId, new Map()]));
    for (const [walletId, room] of roomOf) {
      if (outOfSplit.has(walletId)) continue;
      const uses = kinds.flatMap((k) => {
        const svc = k.services.find((x) => x.walletId === walletId);
        return svc ? [{ kindId: k.kindId, weight: Math.max(0, k.targetBps) * Math.max(0, svc.bps) }] : [];
      });
      const weightSum = uses.reduce((sum, u) => sum + u.weight, 0);
      let rest = room;
      uses.forEach((u, i) => {
        const part =
          i === uses.length - 1 ? rest : weightSum > 0 ? Math.floor((room * u.weight) / weightSum) : 0;
        rest -= part;
        const cap = part + (svcFloorsOf(u.kindId).get(walletId) ?? 0);
        svcCaps.get(u.kindId)!.set(walletId, cap);
        lineCaps.set(`split:${u.kindId}:${walletId}`, cap);
      });
    }
    const kindCaps = new Map<string, number>();
    for (const k of kinds) {
      const caps = svcCaps.get(k.kindId)!;
      if (k.services.length > 0 && k.services.every((x) => caps.has(x.walletId))) {
        kindCaps.set(k.kindId, [...caps.values()].reduce((sum, c) => sum + c, 0));
      }
    }

    const kindInputs: LeanInput[] = kinds.map((k) => ({
      key: k.kindId,
      targetBps: k.targetBps,
      held: heldByKind.get(k.kindId) ?? 0,
    }));

    const kindTieOrder = [...kinds]
      .sort((a, b) => {
        if (b.targetBps !== a.targetBps) return b.targetBps - a.targetBps;
        return a.name.localeCompare(b.name);
      })
      .map((k) => k.kindId);

    const rawKindExact = leanShares(kindInputs, free, plan.leanPreset);
    const rawKindRounded = roundParts(rawKindExact, free, step, kindTieOrder);

    // Advice (§8.4): when R_i > unconstrained share_i
    for (const k of kinds) {
      const kindFloor = kindFloors.get(k.kindId) ?? 0;
      if (kindFloor <= 0) continue;
      const baseShare = rawKindExact.get(k.kindId) ?? 0;
      if (kindFloor > baseShare + FLOAT_EPSILON) {
        const baseShareRounded = rawKindRounded.get(k.kindId) ?? 0;
        const rules = recurringByKind.get(k.kindId) ?? [];
        for (const r of rules) {
          const ruleAmt = Math.round(r.amount);
          const suggested =
            rules.length === 1
              ? baseShareRounded
              : Math.round(baseShareRounded * (ruleAmt / kindFloor));
          advice.push({
            ruleId: r.ruleId,
            kindId: k.kindId,
            current: ruleAmt,
            suggested,
          });
        }
      }
    }

    const kindShares = boundShares({
      weights: rawKindExact,
      fallback: new Map(kinds.map((k) => [k.kindId, Math.max(0, k.targetBps)])),
      floors: kindFloors,
      caps: kindCaps,
      total: free,
    });
    const { amounts: kindRounded } = roundBounded(
      kindShares.exact,
      kindShares.pinned,
      kindCaps,
      free,
      step,
      kindTieOrder,
    );

    for (const k of kinds) {
      const kindAmount = kindRounded.get(k.kindId) ?? 0;
      const info = kindReasonInfo.get(k.kindId) ?? { reason: 'on_target' as const };
      const kindFloor = kindFloors.get(k.kindId) ?? 0;
      const isKindFloored = kindFloor > 0 && kindAmount === kindFloor;

      if (k.services.length === 0) {
        const line: SuggestLine = {
          key: `split:${k.kindId}`,
          section: 'split',
          kindId: k.kindId,
          walletId: null,
          amount: kindAmount,
          reason: isKindFloored ? 'recurring' : info.reason,
          locked: false,
        };
        if (!isKindFloored && info.pctOff !== undefined) {
          line.pctOff = info.pctOff;
        }
        lines.push(line);
        continue;
      }

      const svcHeldMap = heldByKindWallet.get(k.kindId);
      const svcInputs: LeanInput[] = k.services.map((s) => ({
        key: s.walletId,
        targetBps: s.bps,
        held: svcHeldMap?.get(s.walletId) ?? 0,
      }));

      const svcTieOrder = [...k.services]
        .sort((a, b) => {
          if (b.bps !== a.bps) return b.bps - a.bps;
          return a.walletId.localeCompare(b.walletId);
        })
        .map((s) => s.walletId);

      const svcFloors = svcFloorsOf(k.kindId);
      const caps = svcCaps.get(k.kindId)!;
      const rawSvcExact = leanShares(svcInputs, kindAmount, plan.leanPreset);
      const svcShares = boundShares({
        weights: rawSvcExact,
        fallback: new Map(k.services.map((x) => [x.walletId, Math.max(0, x.bps)])),
        floors: svcFloors,
        caps,
        total: kindAmount,
      });
      const { amounts: svcRounded } = roundBounded(
        svcShares.exact,
        svcShares.pinned,
        caps,
        kindAmount,
        step,
        svcTieOrder,
      );

      const plannedWallets = new Set<string>();
      for (const s of k.services) {
        plannedWallets.add(s.walletId);
        const svcFloor = svcFloors.get(s.walletId) ?? 0;
        const isSvcFloored =
          isKindFloored || (svcFloor > 0 && svcRounded.get(s.walletId) === svcFloor);
        const line: SuggestLine = {
          key: `split:${k.kindId}:${s.walletId}`,
          section: 'split',
          kindId: k.kindId,
          walletId: s.walletId,
          amount: svcRounded.get(s.walletId) ?? 0,
          reason: isSvcFloored ? 'recurring' : info.reason,
          locked: false,
        };
        if (!isSvcFloored && info.pctOff !== undefined) {
          line.pctOff = info.pctOff;
        }
        lines.push(line);
      }

      // Held wallets for this kind not in plan.services -> 0 with 'not_in_plan'
      if (svcHeldMap) {
        for (const [walletId, vnd] of svcHeldMap.entries()) {
          if (vnd > 0 && !plannedWallets.has(walletId)) {
            lines.push({
              key: `split:${k.kindId}:${walletId}`,
              section: 'split',
              kindId: k.kindId,
              walletId,
              amount: 0,
              reason: 'not_in_plan',
              locked: false,
            });
          }
        }
      }
    }

  }

  // 7. Apply manual locks (§9)
  if (locks && locks.size > 0) {
    applyLocks(lines, amount, step, locks, lineCaps, automaticLines);
  }

  const total = lines.reduce((s, l) => s + l.amount, 0);
  const transfers = buildTransfers(lines);

  return {
    total,
    unallocated: Math.max(0, amount - total),
    lines,
    transfers,
    advice,
  };
}
