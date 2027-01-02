import { describe, expect, it } from 'vitest';
import { joinPictures, parseVcbList } from '../src';
import { FIVE, pictureOf, rowsOf } from './picture-fixtures';

const goodCard = 'Thẻ VCB Visa 422222...5678 sử dụng tại SHOP số tiền 467,200 VND lúc 31-08-2026 10:50:52.';
const otherGoodCard = 'Thẻ VCB Visa 422222...5678 sử dụng tại CAFE số tiền 55,000 VND lúc 31-08-2026 11:05:10.';
const badCard = 'Thẻ VCB Visa 422222...5678 sử dụng tại SHOP số tiền ? VND lúc 31-08-2026 10:50:52.';

describe('finding 1: overlapping unread messages across pictures', () => {
  it.each([
    ['transfer', FIVE[0]!, '38,000'],
    ['card', goodCard.replace('SHOP', 'SHOP 12345678 HN'), '467,200'],
  ])('matches a %s even when the read description masks digits', (_, message, amount) => {
    const unread = parseVcbList(pictureOf([message.replace(amount, '?')]), 0);
    const read = parseVcbList(pictureOf([message]), 1);
    expect(unread.unread).toHaveLength(1);
    expect(read.lines).toHaveLength(1);
    expect(joinPictures([unread, read]).unreadCards).toBe(0);
  });

  it('drops an unread card when another picture read the same transaction', () => {
    const pic1 = parseVcbList(pictureOf([otherGoodCard, badCard]), 0, 'hash-0');
    const pic2 = parseVcbList(pictureOf([goodCard]), 1, 'hash-1');
    const joined = joinPictures([pic1, pic2]);
    expect(joined.lines).toHaveLength(2);
    expect(joined.unreadCards).toBe(0);
  });

  it('counts two identical unread cards across overlapping pictures as one', () => {
    const pic1 = parseVcbList(pictureOf([otherGoodCard, badCard]), 0, 'hash-0');
    const pic2 = parseVcbList(pictureOf([badCard]), 1, 'hash-1');
    const joined = joinPictures([pic1, pic2]);
    expect(joined.lines).toHaveLength(1);
    expect(joined.unreadCards).toBe(1);
  });

  it('keeps both unread cards when time to the second or ending is missing or uncertain', () => {
    const noTime = 'Thẻ VCB Visa 422222...5678 sử dụng tại SHOP số tiền ? VND lúc 31-08-2026 ?';
    const pic1 = parseVcbList(pictureOf([noTime]), 0, 'hash-0');
    const pic2 = parseVcbList(pictureOf([noTime]), 1, 'hash-1');
    expect(joinPictures([pic1, pic2]).unreadCards).toBe(2);

    const lowCert = pictureOf([badCard]);
    for (const box of lowCert.boxes) {
      const at = box.text.indexOf('5678');
      if (at >= 0) box.certainty.fill(0.5, at, at + 4);
    }
    const picA = parseVcbList(lowCert, 0, 'hash-a');
    const picB = parseVcbList(pictureOf([badCard]), 1, 'hash-b');
    expect(joinPictures([picA, picB]).unreadCards).toBe(2);
  });

  it('keeps two unread cards in the same picture even with the same second and ending', () => {
    const pic = parseVcbList(pictureOf([badCard, badCard]), 0, 'hash-same');
    expect(joinPictures([pic]).unreadCards).toBe(2);
  });
});

describe('finding 5: spliced blocks and failed payments are never certain', () => {
  it('marks a spliced adjacent card block with a mangled second anchor as doubtful', () => {
    const spliced = rowsOf([
      'Thẻ VCB Visa 422222...5678 sử dụng tại SHOP1 số tiền ? VND lúc 31-08-2026 10:50:52.',
      'Thẻ VCR Visa 422222...9999 sử dụng tại SHOP2 số tiền 100,000 VND lúc 31-08-2026 10:40:00.',
    ]);
    const parsed = parseVcbList(spliced, 0);
    for (const line of parsed.lines) {
      expect(line.doubts.length).toBeGreaterThan(0);
    }
  });

  it('marks a block with a second amount wording as doubtful', () => {
    const doubleAmount = rowsOf([
      'Thẻ VCB Visa 422222...5678 sử dụng tại SHOP1 số tiền ? VND',
      'SHOP2 số tiền 100,000 VND lúc 31-08-2026 10:40:00.',
    ]);
    const parsed = parseVcbList(doubleAmount, 0);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]!.doubts.length).toBeGreaterThan(0);
  });

  it.each([
    'không thành công',
    'khong thanh cong',
    'bị từ chối',
    'bi tu choi',
    'thất bại',
    'that bai',
  ])('never marks a failed card payment (%s) as a certain expense', (phrase) => {
    const row = `Thẻ VCB Visa 422222...5678 sử dụng tại SHOP số tiền 467,200 VND lúc 31-08-2026 10:50:52 ${phrase}.`;
    const parsed = parseVcbList(rowsOf([row]), 0);
    expect(parsed.lines).toHaveLength(1);
    expect(parsed.lines[0]!.doubts.length).toBeGreaterThan(0);
  });
});

it.each([goodCard.replace('SHOP', 'CAFE'), goodCard + ' bị từ chối'])(
  'keeps an unread card when the other sighting conflicts or is doubtful: %s',
  (other) => {
    const unread = parseVcbList(pictureOf([badCard]), 0);
    const read = parseVcbList(pictureOf([other]), 1);
    expect(read.lines).toHaveLength(1);
    expect(joinPictures([unread, read]).unreadCards).toBe(1);
  },
);

it('never clears a decline at the picture edge when another picture omits it', () => {
  const edge = parseVcbList({ ...rowsOf([goodCard + ' bị từ chối']), height: 200 }, 0);
  const whole = parseVcbList(rowsOf([goodCard]), 1);
  expect(edge.lines[0]?.cut).toBe(true);
  expect(edge.lines[0]?.doubts).toContain('incomplete');
  const joined = joinPictures([edge, whole]);
  expect(joined.lines.every((line) => line.doubts.length > 0)).toBe(true);
});
