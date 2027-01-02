import { expect, it } from 'vitest';
import { cleanBankText, correctAmount, joinPictures, linesForServer, parseVcbList } from '../src';
import { pictureOf, type PictureOptions } from './picture-fixtures';

const TAIL = 'CT tu 7000054321 LE THI HOA toi 8800123987 QUAN PHO';
const message = (amount: string, time: string, balance: string, ref: string) =>
  `So du TK VCB 7000054321 ${amount} VND luc 14-03-2026 ${time}. So du ${balance} VND. Ref ${ref}`;
const A = message('-45,000', '09:10:11', '955,000', 'MBVCB.5550001.77.' + TAIL);
const B = message('-20,000', '08:10:11', '1,000,000', 'MBVCB.5550002.88.' + TAIL);
const CARD = 'The VCB Visa 511122...3344 su dung tai CAFE NHO so tien 45,000 VND luc 14-03-2026 09:10:11. Han muc con lai 900,000 VND';
const read = (cards: string[], i = 0, opts: PictureOptions = {}) => parseVcbList(pictureOf(cards, opts), i);

it.each(['70000O54321', '7000B54321', '7000,054321', '7000/0543/21', '70000·54321', '70000:54321'])('masks an account number misread as %s in words and code', async (number) => {
  const line = read([message('-45,000', '09:10:11', '955,000', `PAY.${number}.CT tu ${number} LE`)]).lines[0]!;
  const [sent] = await linesForServer([line]);
  expect(sent).toMatchObject({ code: 'PAY.··4321', words: 'CT tu ··4321 LE' });
});

it('masks numbers a person typed in the message before ".CT", and drops a balance whose label lost a letter', () => {
  const cleaned = cleanBankText({ last4: '4321', code: 'MBVCB.5439093730.070752.LE HOA tra no 0901234567 cho Lan', words: 'CT tu LE So d 765,432' });
  expect(cleaned).toEqual({ code: 'MBVCB.5439093730.070752.LEHOAtrano··4567choLan', words: 'CT tu LE' });
  expect(cleanBankText({ last4: '4321', ...cleaned })).toEqual(cleaned);
});

it('keeps the sender account out of the code when a reference without ".CT" ends at the edge', () => {
  const text = message('+45,000', '09:10:11', '955,000', '5344IBT1hW253JC1.LE THI HOA ct.20260314.091011.8800123987.LE THI HOA.970403');
  const whole = read([text], 1);
  for (const box of pictureOf([text]).boxes.slice(3)) {
    const edge = read([text], 0, { height: box.y + box.h + 3 });
    expect(edge.lines[0]!.code).toBe('5344IBT1hW253JC1');
    expect(joinPictures([edge, whole]).lines).toMatchObject([{ code: '5344IBT1hW253JC1', doubts: [] }]);
  }
});

it.each(['TK VC8', 'TK V CB', 'T VCB'])('counts a payment whose anchor was misread as %s', (anchor) => {
  for (const header of [true, false]) {
    for (const cards of [[A, B.replace('TK VCB', anchor)], [A.replace('TK VCB', anchor), B]]) {
      const joined = joinPictures([read(cards, 0, { header })]);
      expect([joined.lines.length, joined.unreadCards]).toEqual([1, 1]);
    }
  }
  expect(read([A, CARD.replace('The VCB', 'The VC8'), B]).unread).toHaveLength(1);
  expect(read([A, CARD, B]).unread).toEqual([]);
});

it('marks both when two pictures disagree on one letter or digit of the same second', () => {
  for (const [one, other] of [
    [A, A.replace('5550001', '555O001')],
    [CARD, CARD.replace('CAFE', 'CAE')],
    [CARD, CARD.replace('45,000', '46,000')],
  ] as const) {
    const { lines } = joinPictures([read([one]), read([other], 1)]);
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.doubts.includes('overlap'))).toBe(true);
  }
  const next = message('-45,000', '09:10:11', '910,000', 'MBVCB.5550009.77.' + TAIL);
  expect(joinPictures([read([A]), read([next], 1)]).lines.every((l) => l.doubts.length === 0)).toBe(true);
});

it('overlapping pictures give clean lines wherever the bottom edge cuts', () => {
  for (const box of pictureOf([A, B]).boxes.slice(5)) {
    const joined = joinPictures([read([A, B], 0, { height: box.y + box.h + 3 }), read([B], 1)]);
    expect(joined.lines.map((l) => [l.time, l.doubts])).toEqual([['09:10:11', []], ['08:10:11', []]]);
  }
});

it.each(['CT t 7000054321 LE', 'CT nhanh 247 toi HOA'])('does not call the complete tail "%s" cut off', (tail) => {
  expect(read([message('-45,000', '09:10:11', '955,000', 'MBVCB.1.' + tail)]).lines[0]!.doubts).toEqual([]);
});

it('confirming the amount settles two different balances', () => {
  const pictures = [read([A]), read([A.replace('955,000', '950,000')], 1)];
  const joined = joinPictures(pictures);
  expect(joined.lines[0]!.doubts).toEqual(['balanceConflict']);
  expect(correctAmount(joined, pictures, joined.lines[0]!.id, 45000).lines[0]).toMatchObject({ doubts: [], balanceAfter: null });
});
