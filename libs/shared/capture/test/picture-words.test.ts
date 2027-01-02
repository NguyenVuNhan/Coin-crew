import { describe, expect, it } from 'vitest';
import { bankRefKey, parseVcbList, wordsForSaving, type BankLine } from '../src';
import { FIVE, pictureOf } from './picture-fixtures';

const [first, second] = parseVcbList(pictureOf(FIVE.slice(0, 2)), 0).lines as [BankLine, BankLine];

describe('wordsForSaving', () => {
  it('masks account numbers', () => {
    expect(wordsForSaving({ ...first, words: 'CT tu 1234567890 NGUYEN VAN A' })).toBe('CT tu ··7890 NGUYEN VAN A');
    expect(wordsForSaving({ ...first, words: 'MA 12345 DON 123456' })).toBe('MA 12345 DON ··3456');
  });

  it('cuts to 200 characters', () => {
    expect(wordsForSaving({ ...first, words: 'A'.repeat(300) })).toHaveLength(200);
  });
});

describe('bankRefKey', () => {
  it('is the same for two sightings and different for two codes, and holds neither code nor amount', async () => {
    const again = parseVcbList(pictureOf([FIVE[0]!], { wrap: 30 }), 3).lines[0]!;
    const key = await bankRefKey(first);
    expect(key).toMatch(/^bank:VCB:7890:[0-9a-f]{32}$/);
    expect(await bankRefKey(again)).toBe(key);
    expect(await bankRefKey({ ...first, code: ` ${first.code!.toLowerCase()} ` })).toBe(key);
    expect((await bankRefKey(second)).slice(-32)).not.toBe(key.slice(-32));
    expect(key).not.toContain('MBVCB');
    expect(key).not.toContain('38000');
  });

  it('without a code uses the date, time, signed amount and folded words', async () => {
    const card: BankLine = { ...first, kind: 'card', last4: null, code: null, words: 'Cà Phê Sữa' };
    const key = await bankRefKey(card);
    expect(key).toMatch(/^bank:VCB:-:[0-9a-f]{32}$/);
    expect(await bankRefKey({ ...card, words: 'ca phe sua' })).toBe(key);
    expect(await bankRefKey({ ...card, amount: card.amount + 1 })).not.toBe(key);
    expect(await bankRefKey({ ...card, direction: 'in' })).not.toBe(key);
    expect(await bankRefKey({ ...card, time: '10:55:04' })).not.toBe(key);
  });

  it('a code that contains the account number of the card is masked', () => {
    const line = parseVcbList(
      pictureOf(['Số dư TK VCB 1234567890 -38,000 VND lúc 31-08-2026 10:55:03. Số dư 1,000 VND. Ref 020097.1234567890.ABC.CT tu 1234567890 NGUYEN VAN A toi 9836553689 X']),
      0,
    ).lines[0]!;
    expect(line.code).toBe('020097.··7890.ABC');
    const other = parseVcbList(
      pictureOf(['Số dư TK VCB 1234567890 -38,000 VND lúc 31-08-2026 10:55:03. Số dư 1,000 VND. Ref 9836553689-REF.CT tu 1234567890 NGUYEN VAN A toi 9836553689 X']),
      0,
    ).lines[0]!;
    expect(other.code).toBe('··3689-REF');
  });
});
