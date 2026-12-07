import { leanShares, roundParts, type LeanInput, type LeanPreset } from './allocation';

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

export interface SuggestInput {
  amount: number;
  plan: SuggestPlan;
  held: { kindId: string; walletId: string; vnd: number }[];
  priorityFunds: { walletId: string; kindId: string | null; missing: number }[];
  yearlyFunds: { fixedId: string; need: number }[];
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

export type ReasonCode =
  | 'fixed'
  | 'fixed_rule'
  | 'bill'
  | 'priority_fund'
  | 'on_target'
  | 'under'
  | 'over'
  | 'recurring'
  | 'not_in_plan'
  | 'short';

export interface SuggestLine {
  key: string;
  section: 'fixed' | 'bills' | 'split';
  kindId: string | null;
  walletId: string | null;
  amount: number;
  reason: ReasonCode;
  pctOff?: number;
  locked: boolean;
}

export interface RuleAdvice {
  ruleId: string;
  kindId: string;
  current: number;
  suggested: number;
}

export interface Suggestion {
  total: number;
  lines: SuggestLine[];
  transfers: {
    walletId: string;
    amount: number;
    parts: { kindId: string | null; amount: number }[];
  }[];
  advice: RuleAdvice[];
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

function applyFloors(
  rawExact: Map<string, number>,
  floors: Map<string, number>,
  total: number,
): { exact: Map<string, number>; floored: Set<string> } {
  const floored = new Set<string>();
  const exact = new Map<string, number>();

  while (true) {
    let flooredSum = 0;
    for (const k of floored) {
      flooredSum += floors.get(k) ?? 0;
    }
    const remaining = Math.max(0, total - flooredSum);

    const unflooredKeys: string[] = [];
    let unflooredRawSum = 0;
    for (const [k, v] of rawExact.entries()) {
      if (!floored.has(k)) {
        unflooredKeys.push(k);
        unflooredRawSum += v;
      }
    }

    let newlyFloored = false;
    for (const k of unflooredKeys) {
      const scaled =
        unflooredRawSum > 0
          ? remaining * ((rawExact.get(k) ?? 0) / unflooredRawSum)
          : unflooredKeys.length > 0
            ? remaining / unflooredKeys.length
            : 0;
      const floor = floors.get(k) ?? 0;
      if (floor > 0 && scaled < floor - FLOAT_EPSILON) {
        floored.add(k);
        newlyFloored = true;
      }
    }

    if (!newlyFloored) {
      for (const k of floored) {
        exact.set(k, floors.get(k) ?? 0);
      }
      for (const k of unflooredKeys) {
        const scaled =
          unflooredRawSum > 0
            ? remaining * ((rawExact.get(k) ?? 0) / unflooredRawSum)
            : unflooredKeys.length > 0
              ? remaining / unflooredKeys.length
              : 0;
        exact.set(k, scaled);
      }
      break;
    }
  }

  return { exact, floored };
}

function roundWithFloors(
  exact: Map<string, number>,
  floored: Set<string>,
  total: number,
  step: number,
  tieOrder: string[],
): Map<string, number> {
  if (floored.size === 0) {
    return roundParts(exact, total, step, tieOrder);
  }

  const out = new Map<string, number>();
  let flooredSum = 0;
  const unflooredExact = new Map<string, number>();

  for (const [k, v] of exact.entries()) {
    if (floored.has(k)) {
      const intFloor = Math.max(0, Math.round(v));
      out.set(k, intFloor);
      flooredSum += intFloor;
    } else {
      unflooredExact.set(k, v);
    }
  }

  const remaining = Math.max(0, total - flooredSum);
  if (unflooredExact.size > 0) {
    const unflooredTie = tieOrder.filter((k) => unflooredExact.has(k));
    const roundedRest = roundParts(unflooredExact, remaining, step, unflooredTie);
    for (const [k, v] of roundedRest.entries()) {
      out.set(k, v);
    }
  }

  return out;
}

function applyLocks(
  lines: SuggestLine[],
  totalAmount: number,
  step: number,
  locks: Map<string, number>,
): void {
  if (locks.size === 0) return;

  for (const line of lines) {
    if (locks.has(line.key)) {
      line.amount = Math.max(0, Math.round(locks.get(line.key)!));
      line.locked = true;
    }
  }

  const eligible = lines.filter(
    (l) => l.section === 'split' && !l.locked && l.reason !== 'not_in_plan',
  );

  let nonEligibleSum = 0;
  for (const line of lines) {
    if (!eligible.includes(line)) {
      nonEligibleSum += line.amount;
    }
  }

  const targetForEligible = totalAmount - nonEligibleSum;

  if (eligible.length === 0) {
    const diff = nonEligibleSum - totalAmount;
    if (diff !== 0) {
      throw new AllocLockError(diff);
    }
    return;
  }

  if (targetForEligible < 0) {
    throw new AllocLockError(nonEligibleSum - totalAmount);
  }

  if (targetForEligible === 0) {
    for (const line of eligible) {
      line.amount = 0;
    }
    return;
  }

  const eligibleSum = eligible.reduce((s, l) => s + l.amount, 0);
  const exactMap = new Map<string, number>();
  for (const line of eligible) {
    const share =
      eligibleSum > 0
        ? targetForEligible * (line.amount / eligibleSum)
        : targetForEligible / eligible.length;
    exactMap.set(line.key, share);
  }

  const rounded = roundParts(
    exactMap,
    targetForEligible,
    step,
    eligible.map((l) => l.key),
  );
  for (const line of eligible) {
    line.amount = rounded.get(line.key) ?? 0;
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

  // 1. Fixed lines (in order; stop at 0, later lines shown as 'short')
  for (const f of plan.fixed) {
    if (f.ruleId !== null) {
      linkedRuleIds.add(f.ruleId);
    }
    const requested = yearlyNeedByFixedId.has(f.id)
      ? yearlyNeedByFixedId.get(f.id)!
      : Math.max(0, Math.round(f.amount));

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

  // 4. Split the rest by kind (§8.1, §8.3, §8.4) and service (§8.1, §8.5)
  if (free > 0 && plan.kinds.length > 0) {
    const planKindIds = new Set(plan.kinds.map((k) => k.kindId));

    const heldByKind = new Map<string, number>();
    const heldByKindWallet = new Map<string, Map<string, number>>();
    for (const h of input.held) {
      const vnd = Math.max(0, h.vnd);
      heldByKind.set(h.kindId, (heldByKind.get(h.kindId) ?? 0) + vnd);
      let walletMap = heldByKindWallet.get(h.kindId);
      if (!walletMap) {
        walletMap = new Map<string, number>();
        heldByKindWallet.set(h.kindId, walletMap);
      }
      walletMap.set(h.walletId, (walletMap.get(h.walletId) ?? 0) + vnd);
    }

    const totalHeldInPlan = plan.kinds.reduce(
      (s, k) => s + (heldByKind.get(k.kindId) ?? 0),
      0,
    );

    const totalKindBps = plan.kinds.reduce((s, k) => s + Math.max(0, k.targetBps), 0);
    const kindReasonInfo = new Map<
      string,
      { reason: 'on_target' | 'under' | 'over'; pctOff?: number }
    >();
    for (const k of plan.kinds) {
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

    const activeRecurring = input.recurringToKinds.filter(
      (r) => !linkedRuleIds.has(r.ruleId) && r.amount > 0 && planKindIds.has(r.kindId),
    );

    const kindFloors = new Map<string, number>();
    const recurringByKind = new Map<string, typeof activeRecurring>();
    let totalRecurringFloor = 0;

    for (const r of activeRecurring) {
      const amt = Math.round(r.amount);
      totalRecurringFloor += amt;
      kindFloors.set(r.kindId, (kindFloors.get(r.kindId) ?? 0) + amt);
      const list = recurringByKind.get(r.kindId) ?? [];
      list.push(r);
      recurringByKind.set(r.kindId, list);
    }

    const kindInputs: LeanInput[] = plan.kinds.map((k) => ({
      key: k.kindId,
      targetBps: k.targetBps,
      held: heldByKind.get(k.kindId) ?? 0,
    }));

    const kindTieOrder = [...plan.kinds]
      .sort((a, b) => {
        if (b.targetBps !== a.targetBps) return b.targetBps - a.targetBps;
        return a.name.localeCompare(b.name);
      })
      .map((k) => k.kindId);

    const rawKindExact = leanShares(kindInputs, free, plan.leanPreset);
    const rawKindRounded = roundParts(rawKindExact, free, step, kindTieOrder);

    // Advice (§8.4): when R_i > unconstrained share_i
    for (const k of plan.kinds) {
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

    if (totalRecurringFloor > free) {
      // §8.3: R floors exceed free money -> pay in dueOn order, rest 'short'
      const sorted = activeRecurring
        .map((r, idx) => ({ r, idx }))
        .sort((a, b) => {
          const cmp = a.r.dueOn.localeCompare(b.r.dueOn);
          return cmp !== 0 ? cmp : a.idx - b.idx;
        });

      let rem = free;
      for (const { r } of sorted) {
        const req = Math.round(r.amount);
        if (rem >= req) {
          rem -= req;
          lines.push({
            key: `recurring:${r.ruleId}`,
            section: 'split',
            kindId: r.kindId,
            walletId: r.walletId,
            amount: req,
            reason: 'recurring',
            locked: false,
          });
        } else {
          const alloc = rem;
          rem = 0;
          lines.push({
            key: `recurring:${r.ruleId}`,
            section: 'split',
            kindId: r.kindId,
            walletId: r.walletId,
            amount: alloc,
            reason: 'short',
            locked: false,
          });
        }
      }
      free = 0;
    } else {
      const { exact: kindExact, floored: flooredKinds } = applyFloors(
        rawKindExact,
        kindFloors,
        free,
      );
      const kindRounded = roundWithFloors(
        kindExact,
        flooredKinds,
        free,
        step,
        kindTieOrder,
      );

      for (const k of plan.kinds) {
        const kindAmount = kindRounded.get(k.kindId) ?? 0;
        const info = kindReasonInfo.get(k.kindId) ?? { reason: 'on_target' as const };
        const isKindFloored = flooredKinds.has(k.kindId);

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

        const svcFloors = new Map<string, number>();
        const kindRules = recurringByKind.get(k.kindId) ?? [];
        for (const r of kindRules) {
          svcFloors.set(
            r.walletId,
            (svcFloors.get(r.walletId) ?? 0) + Math.round(r.amount),
          );
        }

        const rawSvcExact = leanShares(svcInputs, kindAmount, plan.leanPreset);
        const { exact: svcExact, floored: flooredSvcs } = applyFloors(
          rawSvcExact,
          svcFloors,
          kindAmount,
        );
        const svcRounded = roundWithFloors(
          svcExact,
          flooredSvcs,
          kindAmount,
          step,
          svcTieOrder,
        );

        const plannedWallets = new Set<string>();
        for (const s of k.services) {
          plannedWallets.add(s.walletId);
          const isSvcFloored = isKindFloored || flooredSvcs.has(s.walletId);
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

      free = 0;
    }
  }

  // 5. Apply manual locks (§9)
  if (locks && locks.size > 0) {
    applyLocks(lines, amount, step, locks);
  }

  const total = lines.reduce((s, l) => s + l.amount, 0);
  const transfers = buildTransfers(lines);

  return {
    total,
    lines,
    transfers,
    advice,
  };
}
