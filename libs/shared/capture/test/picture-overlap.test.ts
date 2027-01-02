import { expect, it } from 'vitest';
import { joinPictures, parseVcbList } from '../src';
import { rowsOf } from './picture-fixtures';

const row = 'S6 du TK VCB 9000012345 -30,000 VND luc 28-02-2026 12:00:30. So du 10,000 VND. Ref X.CTtu SHOP';

it.each(['+30,000', '-35,000'])('a third sighting cannot erase a conflicting reading of %s', (other) => {
  const different = row.replace('-30,000', other);
  for (const list of [[row, different, row], [different, row, row], [row, row, different]]) {
    const joined = joinPictures(list.map((text, i) => parseVcbList(rowsOf([text]), i)));
    expect(joined.lines).toHaveLength(1);
    expect(joined.lines[0]!.seen).toHaveLength(3);
    expect(joined.lines[0]!.doubts).toContain(other.startsWith('+') ? 'direction' : 'readings');
  }
});

it('keeps two payments in one minute when the same list is selected twice', () => {
  const earlier = row.replace(':30.', ':08.').replace('10,000', '40,000').replace('X.', 'Y.');
  const picture = rowsOf([row, earlier]);
  const joined = joinPictures([parseVcbList(picture, 0), parseVcbList(picture, 1)]);
  expect(joined.lines.map((l) => [l.code, l.amount, l.seen.length, l.doubts])).toEqual([
    ['X', 30000, 2, []], ['Y', 30000, 2, []],
  ]);
});

it('never takes a fragment of a split amount as a payment', () => {
  const picture = rowsOf([row]);
  const box = picture.boxes[0]!;
  const split = row.indexOf('000 VND');
  picture.boxes = [
    { ...box, x: 450, text: row.slice(split), certainty: box.certainty.slice(split) },
    { ...box, w: 400, text: row.slice(0, split), certainty: box.certainty.slice(0, split) },
  ];
  const { lines, unread } = parseVcbList(picture, 0);
  expect(lines.length + unread.length).toBe(1);
  if (lines.length) expect(lines[0]).toMatchObject({ amount: 30000, direction: 'out' });
});
