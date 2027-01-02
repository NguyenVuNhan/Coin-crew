import { expect, it } from 'vitest';
import { joinPictures, parseVcbList, type BankDecision } from '../src';
import { pictureOf } from './picture-fixtures';

const message = (name: string, balance: string | null) =>
  `So du TK VCB 7000054321 -45,000 VND luc 14-03-2026 09:10:11.${balance ? ` So du ${balance} VND.` : ''} ` +
  `Ref MBVCB.5550001.77.CT tu 7000054321 ${name} toi 8800123987 QUAN PHO`;
const read = (text: string, i: number, certainty?: number) =>
  parseVcbList(pictureOf([certainty === undefined ? text : { text, unsure: { part: 'QUAN', certainty } }]), i);

it('a decision can settle an overlap either way', () => {
  const decisions: BankDecision[] = [
    { action: 'overlap', lineId: 'a', keep: true },
    { action: 'overlap', lineId: 'b', keep: false },
  ];
  expect(decisions).toHaveLength(2);
});

it('is one line when only the words differ, and keeps the words of the more certain sighting', () => {
  const [good, bad] = [message('LE THI HOA', '955,000'), message('LE TH HOA', '955,000')];
  for (const pictures of [
    [read(good, 0), read(bad, 1, 0.9)],
    [read(bad, 0, 0.9), read(good, 1)],
  ]) {
    const { lines } = joinPictures(pictures);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.words).toContain('LE THI HOA');
    expect(lines[0]!.doubts).toEqual([]);
  }
});

it.each([
  [null, '955,000'],
  [null, null],
  ['955,000', '910,000'],
])('keeps different words apart when the balances are %s and %s', (one, other) => {
  const { lines } = joinPictures([read(message('LE THI HOA', one), 0), read(message('LE TH HOA', other), 1)]);
  expect(lines).toHaveLength(2);
});
