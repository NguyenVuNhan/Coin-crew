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

export interface LoanHistoryView {
  principal: number;
  revision: number;
  needsReview: boolean;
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
  if (!anchor) return 0;
  let principal = BigInt(anchor.principal);
  for (const draw of history.draws) {
    if (draw.date > anchor.date && draw.date <= date) principal += BigInt(draw.amount);
  }
  for (const payment of history.payments) {
    if (payment.date > anchor.date && payment.date <= date) principal -= BigInt(payment.amount);
  }
  return Number(principal < 0n ? 0n : principal);
}

/** Check the balance after each day's movements and after its bank figure. */
export function hasValidPrincipalHistory(history: LoanHistory, startingAfter: string): boolean {
  const movements = new Map<string, bigint>();
  for (const draw of history.draws) {
    if (draw.date > startingAfter) {
      movements.set(draw.date, (movements.get(draw.date) ?? 0n) + BigInt(draw.amount));
    }
  }
  for (const payment of history.payments) {
    if (payment.date > startingAfter) {
      movements.set(payment.date, (movements.get(payment.date) ?? 0n) - BigInt(payment.amount));
    }
  }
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
