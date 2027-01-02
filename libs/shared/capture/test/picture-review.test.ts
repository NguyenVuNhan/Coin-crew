import { expect, it } from 'vitest';
import { bankRequest, bankRefKey, correctAmount, joinPictures, linesForServer, parseVcbList } from '../src';
import { pictureOf, rowsOf } from './picture-fixtures';

const head = 'TK VCB 9000012345 -30,000 VND luc 28-02-2026 12:00:30.';
const bare = head + ' So du 10,000 VND.';
const whole = bare + ' Ref MBVCB.3456.CT tu SHOP';
const read = (text: string, i = 0, edge = false) => {
  const picture = rowsOf([text]);
  if (edge) picture.height = 196;
  return parseVcbList(picture, i);
};
const one = (text: string) => read(text).lines[0]!;
const join = (...rows: string[]) => joinPictures(rows.map((r, i) => read(r, i)));

it.each(['1234509876', '12345 09876', '12345.09876', '12345-09876', '12345+09876', '12345(09876', '12345•09876'])('cleans %s on read and on send', async (number) => {
  const code = 'PAY.' + number;
  const words = 'CTtu ' + number + ' TK VCB ? -2,000 VND luc 27-02-2026 11:00:00. So du 765,432 VND.';
  const line = one(bare + ' Ref ' + code + '.' + words);
  const expected = { code: 'PAY.··9876', words: 'CTtu ··9876' };
  expect(line).toMatchObject(expected);
  const unsafe = { ...line, code, words, picture: 'extra' };
  const [sent] = await linesForServer([unsafe]);
  expect(sent).toMatchObject(expected);
  for (const key of ['balanceAfter', 'seen', 'picture', 'certainty']) expect(sent).not.toHaveProperty(key);
});

it('drops ambiguous financial tails and masks before shortening', async () => {
  for (const label of ['Số dư', 'So du', 'SD', 'Han muc con lai', 'TK VCB ?']) {
    const [sent] = await linesForServer([{ ...one(whole), code: 'A'.repeat(59) + '1234509876', words: 'CT tu 12345 09876 ' + label + ' 765,432 VND' }]);
    expect(sent!.words).toBe('CT tu ··9876');
    expect(sent!.code).not.toContain('12345');
  }
});

it('keeps both same-second debits, with stable keys independent of balance', async () => {
  const { lines } = join(bare, bare.replace('10,000', '40,000'));
  expect(lines).toHaveLength(2);
  expect(lines.every((l) => l.doubts.length)).toBe(true);
  const result = await linesForServer(lines);
  expect(result[1]!.refKey).toBe(result[0]!.refKey + '#2');
  expect(await linesForServer(lines.map((l) => ({ ...l, balanceAfter: 1 })))).toEqual(result);
  expect(result.every((r) => r.doubts.length)).toBe(true);
});

it('keys include the full masked code, date and signed amount', async () => {
  const a = whole.replace('MBVCB.3456', 'A'.repeat(64) + 'X');
  const b = a.replace('X.', 'Y.');
  expect(join(a, b).lines).toHaveLength(2);
  const keys = await Promise.all([a, b, a.replace('28-', '27-'), a.replace('-30,', '+30,')].map((t) => bankRefKey(one(t))));
  expect(new Set(keys).size).toBe(4);
});

it('amount confirmation preserves missing direction and uncertain time, date and account', () => {
  for (const [part, field] of [['12:00', 'moment'], ['28-02', 'moment'], ['2345', 'account']] as const) {
    const pic = parseVcbList(pictureOf([{ text: whole.replace('-30,', '30,'), unsure: { part, certainty: 0.4 } }]), 0);
    const fixed = correctAmount(joinPictures([pic]), [pic], '0:0', 30000);
    expect(fixed.lines[0]).toMatchObject({ direction: null, doubts: expect.arrayContaining(['direction', field]) });
  }
});

it.each(['31-02-2026', '12:00:309'])('rejects invalid moment %s', (part) => {
  expect(read(whole.replace(part.includes(':') ? '12:00:30' : '28-02-2026', part)).unread).toHaveLength(1);
});

it('keeps conflicting shops and ambiguous no-limit cards', () => {
  const shop = 'The VCB Visa 428310...9672 su dung tai SHOP so tien 30,000 VND luc 28-02-2026 12:00:30.';
  for (const other of [shop.replace('SHOP', 'CAFE'), shop]) expect(join(shop, other).lines).toHaveLength(2);
  const unknown = shop.replace('9672', '672') + ' SD 10,000 VND';
  expect(join(unknown, unknown).lines).toHaveLength(2);
});

it.each([head, bare + ' Ref MBVCB.3456'])('reconciles only a unique edge cut %s', (cut) => {
  const edge = read(cut, 1, true);
  expect(edge.lines[0]!.doubts.length).toBeGreaterThan(0);
  for (const pics of [[edge, read(whole)], [read(whole), edge]]) {
    const joined = joinPictures(pics);
    expect(joined.lines).toHaveLength(1);
    expect(joined.lines[0]).toMatchObject({ code: 'MBVCB.3456', doubts: [] });
  }
  const ambiguous = joinPictures([read(whole), edge, read(whole.replace('3456.', '34567.'), 2)]);
  expect(ambiguous.lines).toHaveLength(3);
  expect(ambiguous.lines.every((l) => l.doubts.length)).toBe(true);
});

it.each([['1, 250,000', null], ['-10,000', -10000], ['0', 0]] as const)('reads the entire labelled balance %s', (token, value) => {
  expect(one(whole.replace('10,000', token)).balanceAfter).toBe(value);
});

it('discards conflicting balances in either order, even after a third sighting', () => {
  const other = whole.replace('10,000', '50,000');
  for (const list of [[whole, other], [other, whole, whole]]) {
    const j = join(...list);
    expect(j.lines[0]!.balanceAfter).toBeNull();
    expect(j.lines[0]!.doubts.length).toBeGreaterThan(0);
    expect(j.gaps).toEqual([]);
  }
});

it('uses actual minimum certainty above threshold', () => {
  const pics = [0.91, 0.99].map((certainty, i) => parseVcbList(pictureOf([{
    text: i ? whole : whole.replace('30,000', '35,000'), unsure: { part: '000 VND', certainty },
  }]), i));
  for (const list of [pics, [...pics].reverse()]) {
    expect(joinPictures(list).lines[0]).toMatchObject({ amount: 30000, certainty: 0.99, doubts: ['readings'] });
  }
});

it('counts unread places per picture, once per repeated picture', () => {
  const bad = whole.replace('-30,000', '');
  const first = read(bad);
  expect(joinPictures([first, first, read(bad.replace('SHOP', 'CAFE'), 1)]).unreadCards).toBe(2);
});

it('keeps a wrapped balance and reference over tall gaps and stops at the header', () => {
  const pic = rowsOf([head + ' So du', '10,000 VND. Ref', 'MBVCB.3456.CT tu SHOP', 'VCB Digibank · bien dong so du #2', whole]);
  pic.boxes.forEach((b, i) => { b.y += i * 80; });
  pic.height += 500;
  expect(parseVcbList(pic, 0).lines[0]).toMatchObject({ balanceAfter: 10000, code: 'MBVCB.3456', words: 'CT tu SHOP' });
});

it('cleans a complete request again, including extra properties in gaps and lines', async () => {
  const [line] = await linesForServer([one(whole)]);
  const gap = { id: 'g', from: 'a', to: 'b', last4: '2345', hint: false, amount: 900, balance: 'private' };
  const request = {
    lines: [{ ...line!, code: 'PAY.12345-09876', words: 'CT tu 12345 09876 SD 765,432 VND', seen: 'private' }],
    gaps: [gap], unreadCards: 1, unknownPictures: 2, complete: true, last: false, fileName: 'private',
  };
  const safe = bankRequest(request);
  expect(JSON.stringify(safe)).not.toContain('private');
  expect(safe.lines[0]).toMatchObject({ code: 'PAY.··9876', words: 'CT tu ··9876' });
  expect(bankRequest(safe)).toEqual(safe);
});

it('keeps a partial reference away from the edge for review and marks the possible whole', () => {
  const joined = join(bare + ' Ref MBVCB.3456', whole);
  expect(joined.lines).toHaveLength(2);
  expect(joined.lines.every((l) => l.doubts.length > 0)).toBe(true);
});

it('does not turn an invalid date or a ninth time character into an ignored edge', () => {
  for (const bad of [whole.replace('28-02', '31-02'), whole.replace('30.', '309.')]) {
    expect(read(bad, 0, true).unread).toHaveLength(1);
  }
});

it('keeps the minimum certainty across the whole sighting locally', () => {
  const pic = pictureOf([{ text: whole, unsure: { part: 'SHOP', certainty: 0.37 } }]);
  expect(parseVcbList(pic, 0).lines[0]).toMatchObject({ certainty: 0.37, doubts: [] });
});

it('flags both possible overlaps when one has no balance or code and no edge evidence', () => {
  const joined = join(head, whole);
  expect(joined.lines).toHaveLength(2);
  expect(joined.lines.every((l) => l.doubts.includes('overlap'))).toBe(true);
});

it('protects an already masked transfer when raw code is reintroduced', async () => {
  const line = one(bare + ' Ref PAY.7654309876.CTtu 7654309876');
  const [sent] = await linesForServer([{ ...line, code: 'PAY.76543 09876' }]);
  expect(sent!.code).toBe('PAY.··9876');
});
