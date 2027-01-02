import { describe, expect, it } from 'vitest';
import { otherParty } from '../transferTitle';

describe('finding 4: transferTitle routing codes and own-side account checks', () => {
  it('never returns HKD or another routing suffix when no receiver name follows', () => {
    expect(otherParty('CT tu ··0789 TRAN MINH toi #TKP#NP··1234VCB#HKD', 'out', '0789')).toBeNull();
    expect(otherParty('CT tu ··0789 TRAN MINH toi #TKP#NP··1234VCB#HKD tai MB', 'out', '0789')).toBeNull();
    expect(otherParty('CT tu ··0789 TRAN MINH toi #TKP#NP··1234VCB#USD', 'out', '0789')).toBeNull();
    expect(otherParty('CT tu ··0789 TRAN MINH toi VQRQFGHIJ2222 HKD', 'out', '0789')).toBeNull();
  });

  it('checks the account ending inside a routing token before stripping it', () => {
    expect(
      otherParty('CT tu #TKP#NP··0789VCB#HKD TRAN VAN SAO toi ··9999 NGUYEN VAN B', 'out', '1111'),
    ).toBeNull();
    expect(
      otherParty('CT tu ··9999 NGUYEN VAN B toi #TKP#NP··0789VCB#HKD TRAN VAN SAO', 'in', '1111'),
    ).toBeNull();
    expect(
      otherParty('CT tu ··0789 TRAN VAN SAO toi #TKP#NP··0789VCB#HKD LE THI DAO', 'out', '0789'),
    ).toBeNull();
  });
});
