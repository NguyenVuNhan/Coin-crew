import { describe, expect, it } from 'vitest';
import { nameKey } from '../src/import/names';

describe('nameKey', () => {
  it('normalises bank name variants and aliases to bank code', () => {
    expect(nameKey('vcb  1111')).toBe('VCB 1111');
    expect(nameKey('VCB 1111')).toBe('VCB 1111');
    expect(nameKey('Vietcombank 1111')).toBe('VCB 1111');
    expect(nameKey('  Techcombank   9999 ')).toBe('TCB 9999');
  });

  it('normalises non-bank wallet and app names', () => {
    expect(nameKey('Tikop')).toBe('TIKOP');
    expect(nameKey('  Ví   MoMo  ')).toBe('VI MOMO');
  });
});
