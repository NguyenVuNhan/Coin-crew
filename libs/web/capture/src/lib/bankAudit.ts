// The bank's last balance beside CoinCrew's, and the difference in words. The balances stay here.
import type { BankCheckView, CheckedLine, JoinedLines, SavedDifference } from '@cc/core-capture';
import { matchesRecord } from './lineGroups';

export interface AuditReason { kind: 'gap' | 'missing' | 'wallet' | 'unexplained'; amount: number }
export interface AuditSummary {
  last4: string;
  bank: number;
  coinCrew: number;
  difference: number;
  reasons: AuditReason[];
  at: string; // YYYY-MM-DDTHH:MM:SS
}

const momentOf = (l: { date: string; time: string }) => `${l.date}T${l.time}`;
const signed = (l: CheckedLine) => (l.direction === 'out' ? -l.amount : l.amount);

/** The last four digits of every bank account in the check: a card has a limit, not a balance. */
export function accountsOf(view: BankCheckView): string[] {
  return [...new Set(view.lines.flatMap((l) => (l.kind === 'account' && l.last4 ? [l.last4] : [])))];
}

/** The one wallet of an account, or null when unknown or not one. */
export function walletOf(view: BankCheckView, last4: string): string | null {
  const wallets = new Set(
    view.lines.flatMap((l) => (l.kind === 'account' && l.last4 === last4 && l.walletId ? [l.walletId] : [])),
  );
  return wallets.size === 1 ? [...wallets][0]! : null;
}

/** The newest balance of an account in the pictures; null when they stop before the check's newest line. */
export function lastBalance(view: BankCheckView, joined: JoinedLines, last4: string): { balance: number; at: string } | null {
  const read = joined.lines.filter((l) => l.kind === 'account' && l.last4 === last4);
  const newest = read.reduce((at, l) => (momentOf(l) > at ? momentOf(l) : at), '');
  const kept = view.lines.filter((l) => l.kind === 'account' && l.last4 === last4);
  if (kept.some((l) => momentOf(l) > newest)) return null;
  const found = read
    .filter((l) => l.balanceAfter !== null)
    .sort((a, b) => momentOf(b).localeCompare(momentOf(a)))[0];
  return found ? { balance: found.balanceAfter!, at: momentOf(found) } : null;
}

/** What explains the difference from the kept lines and gaps, up to `at`; signed, bank minus CoinCrew. */
export function explained(view: BankCheckView, last4: string, at: string): AuditReason[] {
  const lines = view.lines.filter((l) => l.kind === 'account' && l.last4 === last4 && momentOf(l) <= at);
  // No record, or one still waiting: the money moved at the bank and in no wallet.
  const unsaved = (l: CheckedLine) =>
    l.state === 'missing' || l.state === 'waiting' || (l.doubts.length > 0 && !matchesRecord(l));
  const elsewhere = (l: CheckedLine) => !unsaved(l) && l.match !== null && l.match.walletId !== l.walletId;
  const total = (list: CheckedLine[]) => list.reduce((sum, l) => sum + signed(l), 0);
  const gaps = view.gaps
    .filter((g) => !g.hint && g.last4 === last4 && g.to <= at)
    .reduce((sum, g) => sum + g.amount, 0);
  const reasons: AuditReason[] = [
    { kind: 'gap', amount: gaps },
    { kind: 'missing', amount: total(lines.filter(unsaved)) },
    { kind: 'wallet', amount: total(lines.filter(elsewhere)) },
  ];
  return reasons.filter((r) => r.amount !== 0);
}

/** For the first account of `view.lines`; give it one account at a time. Null without a balance. */
export function auditSummary(
  view: BankCheckView,
  joined: JoinedLines,
  balanceNow: number,
  laterEntries: number,
): AuditSummary | null {
  const last4 = accountsOf(view)[0];
  const last = last4 ? lastBalance(view, joined, last4) : null;
  if (!last4 || !last) return null;
  const coinCrew = balanceNow - laterEntries;
  const difference = last.balance - coinCrew;
  const reasons = explained(view, last4, last.at);
  const unexplained = difference - reasons.reduce((sum, r) => sum + r.amount, 0);
  if (unexplained !== 0) reasons.push({ kind: 'unexplained', amount: unexplained });
  return { last4, bank: last.balance, coinCrew, difference, reasons, at: last.at };
}

/** What is kept of a summary: the difference, never a balance. */
export function differenceToSave(summary: AuditSummary): SavedDifference {
  return {
    last4: summary.last4,
    at: summary.at,
    amount: summary.difference,
    unexplained: summary.reasons.find((r) => r.kind === 'unexplained')?.amount ?? 0,
  };
}

/** The reasons of a difference saved earlier, shown without the balances. */
export function savedReasons(view: BankCheckView, saved: SavedDifference): AuditReason[] {
  const reasons: AuditReason[] = saved.reasons
    ? saved.reasons.filter((r) => r.amount !== 0)
    : [
        ...explained(view, saved.last4, saved.at),
        ...(saved.unexplained !== 0 ? [{ kind: 'unexplained' as const, amount: saved.unexplained }] : []),
      ];
  const total = reasons.reduce((sum, r) => sum + r.amount, 0);
  return total === saved.amount ? reasons : [];
}
