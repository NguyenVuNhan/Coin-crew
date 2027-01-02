import { describe, expect, it } from 'vitest';
import { parseVcbList, type BankLine } from '../src';
import { FIVE, pictureOf, rowsOf } from './picture-fixtures';

const read = (cards: Parameters<typeof pictureOf>[0], opts?: Parameters<typeof pictureOf>[1]) =>
  parseVcbList(pictureOf(cards, opts), 0);
const one = (text: string): BankLine => {
  const { lines } = read([text]);
  expect(lines).toHaveLength(1);
  return lines[0]!;
};
const signed = (l: BankLine) => (l.direction === 'out' ? -l.amount : l.amount);
const noAccents = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const shop =
  'Thẻ VCB MasterCard 222806...9672 sử dụng tại Netflix.com Los Gatos SGP số tiền 260,000 VND lúc 01-02-2023 02:44:24. Số dư TK trích nợ tạm tính 1027959072: 17,704,287VND';

describe('parseVcbList', () => {
  it('reads five cards: amounts, signs, dates, times, balances, codes', () => {
    const { known, lines, unread } = read(FIVE);
    expect(known).toBe(true);
    expect(unread).toEqual([]);
    expect(lines.map(signed)).toEqual([-38000, 5563900, -865333, -1398500, 685000]);
    expect(lines.map((l) => `${l.date} ${l.time}`)).toEqual([
      '2026-08-31 10:55:03', '2026-08-30 18:36:58', '2026-08-28 09:05:39', '2026-08-26 23:38:56', '2026-08-25 06:53:35',
    ]);
    expect(lines.map((l) => l.balanceAfter)).toEqual([153587, 5589656, 3335998, 8683353, 9953865]);
    expect(lines.map((l) => l.code)).toEqual([
      'MBVCB.··78901.123456.ABC', 'MBVCB.93856658395.589365.XYZ', 'MBVCB.35583338855.868583.DEF',
      'MBVCB.66859935386.399856.GHI', 'MBVCB.83533968566.933586.KLM',
    ]);
    expect(lines[0]).toMatchObject({
      id: '0:0', bank: 'VCB', kind: 'account', last4: '7890', currency: 'VND', doubts: [],
      words: 'CT tu ··7890 NGUYEN VAN A toi CONG TY B',
    });
    expect(lines[1]!.id).toBe('0:1');
    expect(lines[0]!.seen).toHaveLength(1);
    const { card, amount, picture } = lines[0]!.seen[0]!;
    expect(picture).toBe(0);
    expect(amount.y).toBeGreaterThanOrEqual(card.y);
    expect(amount.y + amount.h).toBeLessThanOrEqual(card.y + card.h);
    expect(card.y + card.h).toBeLessThan(lines[1]!.seen[0]!.card.y);
  });

  it('reads the same with accents lost and "S6 du" for "Số dư"', () => {
    const lost = FIVE.map((m) => noAccents(m).replace(/So du/g, 'S6 du').replace('luc', 'lc'));
    expect(read(lost).lines.map(signed)).toEqual([-38000, 5563900, -865333, -1398500, 685000]);
    expect(read(lost).lines.map((l) => l.balanceAfter)).toEqual([153587, 5589656, 3335998, 8683353, 9953865]);
  });

  // Rows copied from the trial reader on the made-up pictures: wrapped mid-card, letters and spaces lost.
  it('reads rows as the trial reader returns them', () => {
    const { lines } = parseVcbList(
      rowsOf([
        'Thông báo',
        'VCB Digibank · bién dng só du #1',
        'Só du TK VCB 1234567890 -38,000 VND lúc 31-08-2026',
        '10:55:03. Só du 153,587 VND. Ref',
        'MBVCB.12345678901.123456.ABC.CTtu',
        '1234567890 NGUYEN VAN A toi CONG TY B',
        'Sô du TK VCB 9836553689 +5,563,900 VND lúC',
        '30-08-2026 18:36:58. S du 5,589,656 VND. Ref',
        'MBVCB.93856658395.589365.XYZ.CT tu 9836553689',
      ]),
      0,
    );
    expect(lines.map(signed)).toEqual([-38000, 5563900]);
    expect(lines.map((l) => l.code)).toEqual(['MBVCB.··78901.123456.ABC', 'MBVCB.93856658395.589365.XYZ']);
    expect(lines[0]!.words).toBe('CTtu ··7890 NGUYEN VAN A toi CONG TY B');
  });

  it('takes the first part as the code when there is no ".CT"', () => {
    const line = one('Số dư TK VCB 0011000123456 -150,000 VND lúc 27-10-2026 12:30:05. Số dư 1,200,000 VND. Ref 5123IBT1aW12345.Thanh toan QR. ND: PHO HOA');
    expect(line.code).toBe('5123IBT1aW12345');
    expect(line.words).toBe('Thanh toan QR. ND: PHO HOA');
  });

  it('reads a card message with a shop name, last four 9672, no code', () => {
    for (const text of [shop, shop.normalize('NFD'), noAccents(shop)]) {
      expect(one(text)).toMatchObject({
        kind: 'card', last4: '9672', direction: 'out', amount: 260000, code: null, doubts: [],
        date: '2023-02-01', time: '02:44:24', balanceAfter: 17704287,
      });
      expect(one(text).words).toBe('Netflix.com Los Gatos SGP');
    }
  });

  it('a card number that shows three digits gives last4 null', () => {
    const line = one('The VCB Visa 428310...814 su dung tai BRANCH OF CJ BAKERY so tien 180,000 VND luc 05-04-2020 10:15:12');
    expect(line).toMatchObject({ kind: 'card', last4: null, amount: 180000, balanceAfter: null, words: 'BRANCH OF CJ BAKERY' });
  });

  it('drops cards cut off at the top and bottom edge', () => {
    const whole = pictureOf(FIVE);
    const third = read(FIVE).lines[2]!.seen[0]!.card;
    const fourth = read(FIVE).lines[3]!.seen[0]!.card;
    // The first card loses its first line at the top; the fourth keeps only its first line.
    const first = read(FIVE).lines[0]!.seen[0]!.card;
    const top = -(first.y + 10);
    const cut = parseVcbList(pictureOf(FIVE, { top, height: fourth.y + top + 40 }), 0);
    expect(whole.boxes.length).toBeGreaterThan(0);
    expect(third).toBeDefined();
    expect(cut.lines.map((l) => l.amount)).toEqual([5563900, 865333]);
    expect(cut.unread).toEqual([]);
  });

  it('a readable card without an amount is unread, not dropped', () => {
    const { known, lines, unread } = read([FIVE[0]!, FIVE[1]!.replace('+5,563,900', ''), FIVE[2]!]);
    expect(known).toBe(true);
    expect(lines.map((l) => l.amount)).toEqual([38000, 865333]);
    expect(unread).toHaveLength(1);
    expect(unread[0]!.y).toBeGreaterThan(lines[0]!.seen[0]!.card.y);
  });

  it('0.89 on one amount digit gives the doubt certainty, 0.89 on a word does not', () => {
    const digit = read([{ text: FIVE[0]!, unsure: { part: '8,000', certainty: 0.89 } }]).lines[0]!;
    expect(digit.doubts).toEqual(['certainty']);
    const sign = read([{ text: FIVE[0]!, unsure: { part: '-', certainty: 0.89 } }]).lines[0]!;
    expect(sign.doubts).toEqual(['direction']);
    const word = read([{ text: FIVE[0]!, unsure: { part: 'VND', certainty: 0.89 } }]).lines[0]!;
    expect(word.doubts).toEqual([]);
  });

  it('distinguishes malformed amounts, missing signs and impossible dates', () => {
    expect(one(FIVE[0]!.replace('-38,000', '-38,00')).doubts).toEqual(['readings']);
    expect(one(FIVE[0]!.replace('-38,000', '38,000')).doubts).toEqual(['direction']);
    expect(read([FIVE[0]!.replace('31-08-2026', '31-02-2026')]).unread).toHaveLength(1);
  });

  it('another picture (a receipt) is not known', () => {
    const receipt = rowsOf(['Giao dich thanh cong', '3,586,900 VND', 'Ma giao dich FT26241853369358']);
    expect(parseVcbList(receipt, 2)).toEqual({ picture: 2, known: false, lines: [], unread: [] });
  });

  it('two boxes for one row, given in the wrong order, read the same', () => {
    const picture = pictureOf(FIVE);
    const split = picture.boxes.flatMap((b) => {
      const at = b.text.indexOf(' ', b.text.length / 2);
      if (at < 0) return [b];
      const right = { ...b, x: b.x + (at + 1) * 15, y: b.y + 5, text: b.text.slice(at + 1), certainty: b.certainty.slice(at + 1) };
      return [right, { ...b, text: b.text.slice(0, at), certainty: b.certainty.slice(0, at) }];
    });
    const lines = parseVcbList({ ...picture, boxes: split }, 0).lines;
    expect(lines.map(({ seen: _, ...l }) => l)).toEqual(read(FIVE).lines.map(({ seen: _, ...l }) => l));
  });

  it.each([
    ['after second hyphen', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-', '2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['after first hyphen', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-', '08-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['after both hyphens', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-', '08-', '2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['before hyphen', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08', '-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['after first colon', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-2026 18:', '36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['after second colon', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-2026 18:36:', '58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['before colon', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-2026 18:36', ':58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['after sign', ['Số dư TK VCB 9836553689 +', '5,563,900 VND lúc 30-08-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['after comma in amount', ['Số dư TK VCB 9836553689 +5,563,', '900 VND lúc 30-08-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['before comma in amount', ['Số dư TK VCB 9836553689 +5,563', ',900 VND lúc 30-08-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['after dot in amount', ['Số dư TK VCB 9836553689 +5.563.', '900 VND lúc 30-08-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['after comma in balance', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-2026 18:36:58. Số dư 5,589,', '656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
  ])('reads a line wrapped %s', (_, rows) => {
    const parsed = parseVcbList(rowsOf(rows), 0);
    expect(parsed.unread).toEqual([]);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]).toMatchObject({
      direction: 'in',
      amount: 5563900,
      date: '2026-08-30',
      time: '18:36:58',
      balanceAfter: 5589656,
      doubts: [],
    });
  });

  it('reads a card notification wrapped inside amount and date, and spans both rows for the amount crop', () => {
    const pic = rowsOf([
      'Thẻ VCB MasterCard 222806...9672 sử dụng tại Netflix.com số tiền 260,',
      '000 VND lúc 01-02-',
      '2023 02:44:24. Han muc con lai 17,704,',
      '287 VND',
    ]);
    pic.boxes[1]!.certainty.fill(0.85, 0, 3);
    const parsed = parseVcbList(pic, 0);
    expect(parsed.unread).toEqual([]);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]).toMatchObject({
      kind: 'card',
      amount: 260000,
      date: '2023-02-01',
      time: '02:44:24',
      balanceAfter: 17704287,
      doubts: ['certainty'],
    });
    const crop = parsed.lines[0]!.seen[0]!.amount;
    expect(crop.y).toBe(pic.boxes[0]!.y);
    expect(crop.y + crop.h).toBe(pic.boxes[1]!.y + pic.boxes[1]!.h);
  });

  it.each([
    ['same-line space in date', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08- 2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['same-line space in time', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-2026 18:36: 58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['same-line space in amount', ['Số dư TK VCB 9836553689 +5,563, 900 VND lúc 30-08-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['wrapped impossible date', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 31-02-', '2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['wrapped short year', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-', '26 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['wrapped double hyphen', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-', '-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['wrapped without hyphen', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08', '2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['wrapped invalid time', ['Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-2026 25:', '36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['wrapped incomplete amount group', ['Số dư TK VCB 9836553689 -38,', '00 VND lúc 30-08-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['wrapped double comma in amount', ['Số dư TK VCB 9836553689 -38,', ',000 VND lúc 30-08-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
    ['wrapped amount without separator', ['Số dư TK VCB 9836553689 -38', '000 VND lúc 30-08-2026 18:36:58. Số dư 5,589,656 VND. Ref MBVCB.1.CT tu 9836553689 A toi B']],
  ])('stays unread when joining does not give one clear value: %s', (_, rows) => {
    const parsed = parseVcbList(rowsOf(rows), 0);
    expect(parsed.lines).toEqual([]);
    expect(parsed.unread).toHaveLength(1);
  });

  it('does not guess a malformed wrapped balance', () => {
    const parsed = parseVcbList(
      rowsOf([
        'Số dư TK VCB 9836553689 +5,563,900 VND lúc 30-08-2026 18:36:58. Số dư 5,589,',
        '65 VND. Ref MBVCB.1.CT tu 9836553689 A toi B',
      ]),
      0,
    );
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]!.balanceAfter).toBeNull();
    expect(parsed.lines[0]!.doubts).toContain('incomplete');
  });

  it.each([
    ['-', '38,000 VND luc 30-08-2026 18:36:58'],
    ['-38,000 VND luc 30-08-2026', '18:36:58'],
    ['-38,', '000 VND luc 30-08-2026 18:36:58'],
    ['-38,000 VND luc 30-08-', '2026 18:36:58'],
    ['-38,000 VND luc 30-08-2026 18:', '36:58'],
  ])('does not complete %s with digits across a blank block', (start, end) => {
    const picture = rowsOf(['TK VCB 9836553689 ' + start, end + '. So du 123,456 VND. Ref ABC.CT tu A toi B']);
    picture.boxes[1]!.y += 140;
    const result = parseVcbList(picture, 0);
    expect(result.lines).toEqual([]);
    expect(result.unread).toHaveLength(1);
  });

  it('rejects a long malformed amount without backtracking over every grouping', () => {
    const picture = rowsOf(['TK VCB 9836553689 -1' + ',000'.repeat(22) + ' END']);
    const start = performance.now();
    expect(parseVcbList(picture, 0).lines).toEqual([]);
    expect(performance.now() - start).toBeLessThan(250);
  });
});
