// Which lines of a check the result page lists, and what still keeps it from "All agree".
import type { BankCheckView, CheckedLine } from '@cc/core-capture';

export const matchesRecord = (line: CheckedLine) => line.match !== null || line.options.length > 0;

export interface LineGroups {
  /** Lines the person can answer or save here: missing ones and every one with an open doubt. */
  open: CheckedLine[];
  /** Open lines that match no record, and missing ones: "{n} missing". */
  missing: number;
  /** Lines that look different or unsure (excluding lines whose only missing piece is a wallet). */
  differ: number;
  /** Lines with no wallet and no doubts that matched a record, waiting for a wallet choice. */
  uncompared: number;
  waiting: CheckedLine[];
}

export function groupLines(lines: CheckedLine[]): LineGroups {
  const waiting = lines.filter((l) => l.state === 'waiting');
  const rest = lines.filter((l) => l.state !== 'waiting');
  const missing = rest.filter((l) => l.state === 'missing' || (l.doubts.length > 0 && !matchesRecord(l)));
  const uncompared = rest.filter((l) => l.walletId === null && l.state === 'unsure' && l.doubts.length === 0);
  const differ = rest.filter((l) => l.state !== 'matched' && !missing.includes(l) && !uncompared.includes(l));
  const open = rest.filter((l) => missing.includes(l) || l.doubts.length > 0 || Boolean(l.unlinkedPayments?.length));
  return { open, missing: missing.length, differ: differ.length, uncompared: uncompared.length, waiting };
}

/** "All agree": nothing missing, different, unsure, uncompared, waiting, unread, unknown or in a gap. */
export function allAgree(view: BankCheckView, groups: LineGroups): boolean {
  return (
    !view.removed &&
    !groups.missing &&
    !groups.differ &&
    !groups.uncompared &&
    !groups.waiting.length &&
    !view.unreadCards &&
    !view.unknownPictures &&
    view.lines.every((l) => !l.unlinkedPayments?.length) &&
    view.gaps.every((g) => g.accepted)
  );
}

/** Whether leaving the check moves anything to the inbox (the server moves the same lines). */
export function movesOnLeave(line: CheckedLine): boolean {
  if (line.state === 'missing') return true;
  return line.doubts.length === 1 && line.doubts[0] === 'amount' && !matchesRecord(line) && line.state !== 'waiting';
}

/** A line saved with one tap: wallet and category known, no doubt of any kind. */
export function looksFine(line: CheckedLine, categoryIds: ReadonlySet<string>): boolean {
  return (
    line.state === 'missing' &&
    line.currency === 'VND' &&
    line.direction !== null &&
    line.walletId !== null &&
    line.usual !== null &&
    categoryIds.has(line.usual.categoryId) &&
    line.doubts.length === 0
  );
}
