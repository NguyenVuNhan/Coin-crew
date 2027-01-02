import { describe, expect, it } from 'vitest';
import { correctAmount, joinPictures, parseVcbList, type PictureLines } from '../src';
import { pictureOf, type MadeUpCard } from './picture-fixtures';

const fmt = (n: number) => Math.abs(n).toLocaleString('en-US');
const msg = (amount: number, time: string, balance: number, code: string | null = `MB.${time.replace(/:/g, '')}`, account = '1234567890') =>
  `Số dư TK VCB ${account} ${amount < 0 ? '-' : '+'}${fmt(amount)} VND lúc 30-08-2026 ${time}. Số dư ${fmt(balance)} VND.` +
  (code ? ` Ref ${code}.CT tu ${account} NGUYEN VAN A` : '');
const card = (amount: number, time: string, limit: number) =>
  `The VCB Visa 428310...9672 su dung tai SHOP A so tien ${fmt(amount)} VND luc 30-08-2026 ${time}. Han muc con lai ${fmt(limit)} VND`;

// Newest first, as the bank lists them. Balances add up.
const A = msg(-10000, '12:00:00', 830000);
const B = msg(-40000, '11:00:00', 840000);
const C = msg(-120000, '10:00:00', 880000);
const D = msg(500000, '09:00:00', 1000000);

const pictures = (...lists: MadeUpCard[][]): PictureLines[] => lists.map((cards, i) => parseVcbList(pictureOf(cards), i));
const join = (...lists: MadeUpCard[][]) => joinPictures(pictures(...lists));
const times = (j: ReturnType<typeof join>) => j.lines.map((l) => l.time.slice(0, 5));
const doubted = (j: ReturnType<typeof join>) => j.lines.filter((l) => l.doubts.length).map((l) => l.time.slice(0, 5));

describe('joinPictures', () => {
  it('overlapping pictures, in any order, and the same picture twice give each line once', () => {
    for (const lists of [[[A, B, C], [B, C, D]], [[B, C, D], [A, B, C]], [[A, B, C], [B, C, D], [B, C, D]]]) {
      const joined = join(...lists);
      expect(times(joined)).toEqual(['12:00', '11:00', '10:00', '09:00']);
      expect(joined.gaps).toEqual([]);
      expect(doubted(joined)).toEqual([]);
      expect(joined.noBalance).toEqual([]);
    }
    expect(join([A, B, C], [B, C, D]).lines[1]!.seen).toHaveLength(2);
  });

  it('keeps the sure reading of two sightings, and a card without its code joins the whole one', () => {
    const unsure = { text: B, unsure: { part: '40,000', certainty: 0.5 } };
    expect(doubted(join([A, unsure], [B, C]))).toEqual([]);
    expect(doubted(join([B, C], [A, unsure]))).toEqual([]);
    const cut = msg(-40000, '11:00:00', 840000, null);
    const joined = join([A, cut], [B, C]);
    expect(times(joined)).toEqual(['12:00', '11:00', '10:00']);
    expect(joined.lines[1]!.code).toBe('MB.110000');
  });

  it('one code read with two amounts gives the doubt readings', () => {
    const joined = join([B, C], [msg(-48000, '11:00:00', 840000), C]);
    expect(times(joined)).toEqual(['11:00', '10:00']);
    expect(joined.lines[0]!.doubts).toContain('readings');
  });

  it('two equal payments with different codes stay two; without codes they differ by balance', () => {
    const twice = [msg(-5000, '08:00:00', 90000, 'X.1'), msg(-5000, '08:00:00', 95000, 'X.2')];
    expect(join(twice, twice).lines).toHaveLength(2);
    const bare = [msg(-5000, '08:00:00', 90000, null), msg(-5000, '08:00:00', 95000, null)];
    expect(join(bare, bare).lines).toHaveLength(2);
  });

  it('a wrong amount between neighbours in one picture marks both lines and reports no gap', () => {
    const joined = join([A, msg(-48000, '11:00:00', 840000), C, D]);
    // 11:00 does not follow from 10:00.
    expect(doubted(joined)).toEqual(['11:00', '10:00']);
    expect(joined.lines[1]!.doubts).toEqual(['balance']);
    expect(joined.gaps).toEqual([]);
  });

  it('a wrong balance between neighbours in one picture does the same', () => {
    const joined = join([A, msg(-40000, '11:00:00', 848000), C, D]);
    expect(doubted(joined)).toEqual(['12:00', '11:00', '10:00']);
    expect(joined.gaps).toEqual([]);
  });

  it('lines never seen together report a gap with from, to and amount', () => {
    const joined = join([A, B], [D]);
    expect(joined.gaps).toEqual([
      { id: 'account|7890|2026-08-30T09:00:00|2026-08-30T11:00:00', last4: '7890', from: '2026-08-30T09:00:00', to: '2026-08-30T11:00:00', amount: -120000, hint: false },
    ]);
    expect(doubted(joined)).toEqual([]);
  });

  it('an unread card between two neighbours makes it a gap, not a misread', () => {
    const joined = join([A, B, C.replace('-120,000', ''), D]);
    expect(joined.unreadCards).toBe(1);
    expect(joined.gaps.map((g) => g.amount)).toEqual([-120000]);
    expect(doubted(joined)).toEqual([]);
  });

  it('counts an unread card once when the same picture is chosen twice, and names unknown pictures', () => {
    const list = [A, B, C.replace('-120,000', ''), D];
    const repeated = [0, 1].map((i) => parseVcbList(pictureOf(list), i, 'same-file'));
    expect(joinPictures(repeated).unreadCards).toBe(1);
    const unknown = parseVcbList({ width: 10, height: 10, boxes: [] }, 1);
    expect(joinPictures([...pictures([A]), unknown]).unknownPictures).toEqual([1]);
  });

  it('correcting the amount clears the doubt on both lines', () => {
    const read = pictures([A, msg(-48000, '11:00:00', 840000), C, D]);
    const joined = joinPictures(read);
    const fixed = correctAmount(joined, read, joined.lines[1]!.id, 40000);
    expect(fixed.lines[1]!.amount).toBe(40000);
    expect(doubted(fixed)).toEqual([]);
    expect(fixed.gaps).toEqual([]);
  });

  it('a confirmed amount is not doubted again when a balance stays wrong', () => {
    const read = pictures([A, msg(-40000, '11:00:00', 848000), C, D]);
    let joined = joinPictures(read);
    for (const i of [0, 1, 2]) joined = correctAmount(joined, read, joined.lines[i]!.id, joined.lines[i]!.amount);
    expect(doubted(joined)).toEqual([]);
  });

  it('a card limit that does not add up is a hint only', () => {
    const joined = join([card(10000, '12:00:00', 500000), card(20000, '11:00:00', 600000)]);
    expect(joined.gaps.map((g) => [g.hint, g.amount])).toEqual([[true, -90000]]);
    expect(doubted(joined)).toEqual([]);
  });

  it('two accounts in one list are checked apart', () => {
    const other = msg(-3000, '11:30:00', 50000, 'Y.1', '9836553689');
    const joined = join([A, other, B, C]);
    expect(doubted(joined)).toEqual([]);
    expect(joined.gaps).toEqual([]);
  });

  it('lists the accounts without a balance', () => {
    const joined = join([A, card(10000, '11:00:00', 1).replace(/\. Han muc.*/, '')]);
    expect(joined.noBalance).toEqual(['9672']);
    expect(joined.gaps).toEqual([]);
  });
});
