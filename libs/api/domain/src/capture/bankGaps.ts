// Gaps in a kept bank check, and how far each wallet is checked.
import type { BankGap, BankLineInput, SavedGap } from '@cc/core-capture';
import type { PairResult } from './bankPair';

const moment = (l: BankLineInput) => `${l.date}T${l.time}`;
const signed = (l: BankLineInput) => (l.direction === 'out' ? -l.amount : l.amount);

/** `complete`: the device still has every picture. Otherwise `lines` are the newly added ones. */
export function settleGaps(saved: SavedGap[], incoming: BankGap[], lines: BankLineInput[], complete: boolean): SavedGap[] {
  if (complete) {
    return incoming.map((g) => ({
      ...g,
      accepted: saved.some((s) => s.accepted && s.hint === g.hint && s.last4 === g.last4 && s.from === g.from && s.to === g.to),
    }));
  }
  const rest = saved.flatMap((gap) => {
    const amount = lines
      .filter(
        (l) =>
          l.direction !== null &&
          l.last4 === gap.last4 &&
          l.kind === (gap.hint ? 'card' : 'account') &&
          moment(l) > gap.from &&
          moment(l) < gap.to,
      )
      .reduce((left, l) => left - signed(l), gap.amount);
    return amount === 0 ? [] : [{ ...gap, amount }];
  });
  const added = incoming.filter((g) => !saved.some((s) => s.hint === g.hint && s.last4 === g.last4 && g.from >= s.from && g.to <= s.to));
  return [...rest, ...added.map((g) => ({ ...g, accepted: false }))];
}

export function checkedUpTo(
  lines: (PairResult & { line: BankLineInput; walletId: string | null; done: boolean })[],
  gaps: SavedGap[],
  unread: number,
): { walletId: string; at: string }[] {
  if (unread > 0) return [];
  const open = (l: (typeof lines)[number]) => !l.done && l.state !== 'matched';
  const wallets = new Set(lines.flatMap((l) => l.walletId ?? []));
  return [...wallets].flatMap((walletId) => {
    // An open line of an unknown wallet could belong to any of them.
    const theirs = lines.filter((l) => l.walletId === walletId || (l.walletId === null && open(l)));
    const accounts = new Set(theirs.map((l) => l.line.kind + '|' + l.line.last4));
    const firstOpen = theirs.filter(open).map((l) => moment(l.line)).sort()[0];
    const gapStart = gaps
      .filter((g) => !g.accepted && accounts.has((g.hint ? 'card|' : 'account|') + g.last4))
      .map((g) => g.from).sort()[0];
    const checked = theirs
      .map((l) => moment(l.line))
      .filter((at) => (!firstOpen || at < firstOpen) && (!gapStart || at <= gapStart))
      .sort();
    const at = checked[checked.length - 1];
    return at ? [{ walletId, at }] : [];
  });
}
