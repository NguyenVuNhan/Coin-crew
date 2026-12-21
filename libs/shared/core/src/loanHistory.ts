export interface LoanPrincipalAnchor {
  id: string;
  date: string;
  principal: number;
  kind: 'opening' | 'cutover' | 'correction';
  createdAt: string;
  supersedesAnchorId?: string | null;
  reversedAt?: string | null;
}

export interface LoanPrincipalMovement {
  date: string;
  amount: number;
}

export interface LoanHistory {
  anchors: readonly LoanPrincipalAnchor[];
  draws: readonly LoanPrincipalMovement[];
  /** Amounts here are paid principal, including extra principal. */
  payments: readonly LoanPrincipalMovement[];
  /** Original contract principal before the first dated balance on a migrated loan. */
  legacyOpeningPrincipal?: number;
}

export interface LoanHistoryCommand {
  requestId: string;
  revision: number;
  /** Reconfirmed end-of-day principal when changing activity on or before the baseline. */
  baselinePrincipal?: number;
}

export interface LoanHistoryPaymentParts {
  date: string;
  obligationId: string | null;
  principal: number;
  extraPrincipal: number;
  interest: number;
  fee: number;
}

export interface LoanHistoryPayment extends LoanHistoryPaymentParts {
  id: string;
  transactionId: string | null;
  source: 'wallet' | 'other';
  createdAt: string;
}

export interface LoanHistoryDraw extends LoanPrincipalMovement {
  id: string;
  transactionId: string | null;
  createdAt: string;
}

export type LoanMigrationReviewReason =
  | 'confirm-schedule' | 'confirm-monthly-target' | 'confirm-reservations'
  | 'bank-figure-conflict' | 'missing-legacy-estimate' | 'allocation-plan-links';

export interface LoanHistoryView {
  principal: number;
  revision: number;
  needsReview: boolean;
  reviewReasons?: LoanMigrationReviewReason[];
  affectedPlanIds?: string[];
  anchors: LoanPrincipalAnchor[];
  draws: LoanHistoryDraw[];
  payments: LoanHistoryPayment[];
}

function activeAnchors(history: LoanHistory): LoanPrincipalAnchor[] {
  const byId = new Map(history.anchors.map((anchor) => [anchor.id, anchor]));
  const active = history.anchors.filter((anchor) => !anchor.reversedAt);
  const superseded = new Set<string>();
  for (const anchor of active) {
    let previous = anchor.supersedesAnchorId;
    while (previous && !superseded.has(previous)) {
      superseded.add(previous);
      previous = byId.get(previous)?.supersedesAnchorId;
    }
  }
  return active.filter((anchor) => !superseded.has(anchor.id));
}

export function latestPrincipalAnchor(history: LoanHistory, date: string): LoanPrincipalAnchor | undefined {
  return activeAnchors(history)
    .filter((anchor) => anchor.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date) ||
      b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))[0];
}

/** Each bank figure is an end-of-day balance. Its own day's movements are already reflected. */
export function principalAt(history: LoanHistory, date: string): number {
  const anchor = latestPrincipalAnchor(history, date);
  const opening = anchor?.principal ?? history.legacyOpeningPrincipal;
  if (opening === undefined) return 0;
  let principal = BigInt(opening);
  const movements = principalMovements(history, anchor?.date, date);
  for (const day of [...movements.keys()].sort()) {
    principal += movements.get(day)!;
    if (principal < 0n) principal = 0n;
  }
  return Number(principal);
}

function principalMovements(history: LoanHistory, after?: string, through?: string): Map<string, bigint> {
  const within = (date: string) => (!after || date > after) && (!through || date <= through);
  const movements = new Map<string, bigint>();
  for (const draw of history.draws) {
    if (within(draw.date)) movements.set(draw.date, (movements.get(draw.date) ?? 0n) + BigInt(draw.amount));
  }
  for (const payment of history.payments) {
    if (within(payment.date)) movements.set(payment.date, (movements.get(payment.date) ?? 0n) - BigInt(payment.amount));
  }
  return movements;
}

/** Check the balance after each day's movements and after its bank figure. */
export function hasValidPrincipalHistory(history: LoanHistory, startingAfter: string): boolean {
  const movements = principalMovements(history, startingAfter);
  const anchors = new Map<string, LoanPrincipalAnchor>();
  const ordered = activeAnchors(history).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const anchor of ordered) {
    if (anchor.date > startingAfter) anchors.set(anchor.date, anchor);
  }
  const dates = [...new Set([...movements.keys(), ...anchors.keys()])].sort();
  let principal = BigInt(principalAt(history, startingAfter));
  for (const date of dates) {
    principal += movements.get(date) ?? 0n;
    if (principal < 0n || principal > BigInt(Number.MAX_SAFE_INTEGER)) return false;
    const anchor = anchors.get(date);
    if (anchor) principal = BigInt(anchor.principal);
  }
  return true;
}
