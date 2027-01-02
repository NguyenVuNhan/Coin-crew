import { describe, expect, it } from 'vitest';
import { lineTitle, otherParty } from '../transferTitle';

const OUT = 'CT tu ··7890 NGUYEN VAN A toi TRAN MINH';

describe('the title of a transfer', () => {
  it('is the receiver for money out and the sender for money in', () => {
    expect(otherParty(OUT, 'out', '7890')).toBe('TRAN MINH');
    expect(otherParty('CTtu ··4321 TRAN MINH toi ··7890 NGUYEN VAN A', 'in', '7890')).toBe('TRAN MINH');
    expect(otherParty('CT tu TRAN MINH toi NGUYEN VAN A', 'in', null)).toBe('TRAN MINH');
  });

  it('shows the counterparty beyond a QR or merchant routing code', () => {
    const qr = 'VQRQFGHIJ2222 CONG TY CO PHAN SAO THU BA tai MB';
    const shop = '#TKP#NP··1234VCB#HKD LE THI DAO (LTD)';
    expect(otherParty('CT tu ··0789 TRAN VAN SAO toi ' + qr, 'out', '0789')).toBe('CONG TY CO PHAN SAO THU BA');
    expect(otherParty('CT tu ··0789 TRAN VAN SAO toi ' + shop, 'out', '0789')).toBe('LE THI DAO (LTD)');
    expect(otherParty('CT tu ' + shop + ' toi ··0789 TRAN VAN SAO', 'in', '0789')).toBe('LE THI DAO (LTD)');
    expect(otherParty('CT tu ··0789 TRAN VAN SAO toi #TKP#bad SHOP', 'out', '0789')).toBeNull();
  });

  it.each([
    ['my side is another account', OUT, 'out', '1111'],
    ['the other side is my account', OUT, 'in', '7890'],
    ['my account is shown but the line has none', OUT, 'out', null],
    ['there is no direction', OUT, null, '7890'],
    ['something follows the name', `${OUT}. Thong bao`, 'out', '7890'],
    ['a name has digits', 'CT tu NGUYEN VAN A toi SHOP 24', 'out', '7890'],
    ['toi appears twice', 'CT tu LE toi HOA toi TRAN MINH', 'out', '7890'],
    ['it is not a transfer', 'HIGHLANDS COFFEE', 'out', '7890'],
  ] as const)('stays the words when %s', (_name, words, direction, last4) => {
    expect(otherParty(words, direction, last4)).toBeNull();
  });

  it('stays the words while the side or the reading is in doubt', () => {
    const line = { words: OUT, direction: 'out' as const, last4: '7890', doubts: [] };
    expect(lineTitle(line)).toBe('TRAN MINH');
    for (const doubt of ['direction', 'account', 'partial'] as const) {
      expect(lineTitle({ ...line, doubts: [doubt] })).toBe(OUT);
    }
  });
});
