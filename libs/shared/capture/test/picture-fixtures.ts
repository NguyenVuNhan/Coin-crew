// Made-up pictures as the reader would return them: one box per printed line.
import type { PictureText, TextBox } from '../src';

export type MadeUpCard =
  | string
  | { text: string; unsure?: { part: string; certainty: number } };

export interface PictureOptions {
  wrap?: number; // characters per line
  top?: number; // moves everything up or down; lines outside the picture are cut off
  height?: number;
  header?: boolean; // a small header line above each card, as the trial pictures have
}

const LINE = 40;
const CHAR = 15;
export const WIDTH = 920;

function wrapText(text: string, wrap: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + word.length + 1 > wrap) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

const box = (text: string, x: number, y: number, certainty = 0.99): TextBox => ({
  x,
  y,
  w: text.length * CHAR,
  h: LINE - 4,
  text,
  certainty: Array<number>(text.length).fill(certainty),
});

export function pictureOf(cards: MadeUpCard[], opts: PictureOptions = {}): PictureText {
  const { wrap = 52, top = 0, header = true } = opts;
  const boxes: TextBox[] = [box('Thong bao', 30, 40 + top)];
  let y = 160 + top;
  cards.forEach((card, i) => {
    const { text, unsure } = typeof card === 'string' ? { text: card, unsure: undefined } : card;
    if (header) {
      boxes.push(box(`VCB Digibank · bien dong so du #${i + 1}`, 48, y));
      y += LINE;
    }
    for (const line of wrapText(text, wrap)) {
      const made = box(line, 48, y);
      const at = unsure ? line.indexOf(unsure.part) : -1;
      if (at >= 0) made.certainty.fill(unsure!.certainty, at, at + unsure!.part.length);
      boxes.push(made);
      y += LINE;
    }
    y += 64;
  });
  const height = opts.height ?? y + top + 200;
  return { width: WIDTH, height, boxes: boxes.filter((b) => b.y >= 0 && b.y + b.h <= height) };
}

/** Rows of text exactly as given, one box each, without gaps between them. */
export function rowsOf(rows: string[]): PictureText {
  const boxes = rows.map((text, i) => box(text, 48, 160 + i * LINE));
  return { width: WIDTH, height: 160 + rows.length * LINE + 200, boxes };
}

const message = (amount: string, date: string, time: string, balance: string, ref: string, from: string, to: string, account: string) =>
  `Số dư TK VCB ${account} ${amount} VND lúc ${date} ${time}. Số dư ${balance} VND. Ref ${ref}.CT tu ${account} ${from} toi ${to}`;

// The five messages of the trial's bank-light picture.
export const FIVE = [
  message('-38,000', '31-08-2026', '10:55:03', '153,587', 'MBVCB.12345678901.123456.ABC', 'NGUYEN VAN A', 'CONG TY B', '1234567890'),
  message('+5,563,900', '30-08-2026', '18:36:58', '5,589,656', 'MBVCB.93856658395.589365.XYZ', 'TRAN THI C', 'NGUYEN VAN A', '9836553689'),
  message('-865,333', '28-08-2026', '09:05:39', '3,335,998', 'MBVCB.35583338855.868583.DEF', 'LE VAN D', 'CUA HANG E', '0358866935'),
  message('-1,398,500', '26-08-2026', '23:38:56', '8,683,353', 'MBVCB.66859935386.399856.GHI', 'PHAM THI F', 'QUAN COM G', '5566889933'),
  message('+685,000', '25-08-2026', '06:53:35', '9,953,865', 'MBVCB.83533968566.933586.KLM', 'HO VAN H', 'CONG TY K', '3989566835'),
];
