// Made-up pictures as the reader would return them, and the check the server would answer with.
import type { BankCheckView, CheckedLine, PictureText } from '@cc/core-capture';

const message = (amount: string, time: string, balance: string, ref: string) =>
  `So du TK VCB 1234567890 ${amount} VND luc 31-08-2026 ${time}. So du ${balance} VND. Ref ${ref}.CT tu 1234567890 NGUYEN VAN A toi CONG TY B`;

export const CARDS = [
  message('-38,000', '10:55:03', '153,587', 'MBVCB.111.ABC'),
  message('-15,000', '09:05:39', '191,587', 'MBVCB.222.DEF'),
];

/** One box for each card, well apart. */
export function pictureText(cards: string[] = CARDS): PictureText {
  return {
    width: 900,
    height: cards.length * 200 + 400,
    boxes: cards.map((text, i) => ({
      x: 40,
      y: 100 + i * 200,
      w: 800,
      h: 36,
      text,
      certainty: Array<number>(text.length).fill(0.99),
    })),
  };
}

export const pictureFile = (name: string) => new File([name], name, { type: 'image/png' });

export function checkView(over: Partial<BankCheckView> = {}, id = 'check-1'): BankCheckView {
  return {
    import: {
      id, provider: 'sheet', kind: 'pictures', firstDate: '2026-08-31', lastDate: '2026-08-31', rowCount: 2, sentCount: 0,
      unreadableCount: 0, status: 'done', createdAt: '2026-09-01T00:00:00.000Z', waiting: 0, confirmed: 0,
      check: { read: 2, missing: 0, waiting: 0, keptUntil: '2099-11-30T05:00:00.000Z', removed: false },
    },
    lines: [], gaps: [], differences: [], unreadCards: 0, unknownPictures: 0, checkedUpTo: [],
    keptUntil: '2099-11-30T05:00:00.000Z', removed: false, allowance: { userLeft: 2500, appLeft: 6000 },
    ...over,
  };
}

/** A line of a check as the server would answer with it: missing, in a known wallet. */
export function checkedLine(id: string, over: Partial<CheckedLine> = {}): CheckedLine {
  return {
    id, refKey: `bank:VCB:7890:${id}`, kind: 'account', last4: '7890', date: '2026-08-31', time: '10:55:03',
    direction: 'out', amount: 38_000, currency: 'VND', code: `MBVCB.${id}`, words: `SHOP ${id}`, doubts: [],
    walletId: 'w1', state: 'missing', match: null, options: [], added: false, corrected: false, usual: null, before: null, nearby: [],
    ...over,
  };
}
