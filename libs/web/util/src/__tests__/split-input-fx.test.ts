import { describe, expect, it } from 'vitest';
import { fromEntryValue, readSplitInput } from '../splitInput';

describe('splitInput with a foreign currency', () => {
  it('reads two-decimal amounts in minor units', () => {
    expect(readSplitInput('amounts', '61,50', 'CNY')).toEqual({ ok: true, value: 6150 });
    expect(readSplitInput('amounts', '61.5', 'USD')).toEqual({ ok: true, value: 6150 });
  });

  it('keeps k shorthand VND-only', () => {
    expect(readSplitInput('amounts', '50k', 'CNY')).toEqual({ ok: false });
  });

  it('reads zero-decimal currencies as whole units', () => {
    expect(readSplitInput('amounts', '1500', 'JPY')).toEqual({ ok: true, value: 1500 });
  });

  it('reads signed adjustments', () => {
    expect(readSplitInput('adjust', '+25,50', 'CNY')).toEqual({ ok: true, value: 2550 });
    expect(readSplitInput('adjust', '-10', 'CNY')).toEqual({ ok: true, value: -1000 });
  });

  it('formats minor units back for the box', () => {
    expect(fromEntryValue('amounts', 6150, 'CNY')).toBe('61,50');
    expect(fromEntryValue('amounts', 6100, 'CNY')).toBe('61');
    expect(fromEntryValue('amounts', 1500, 'JPY')).toBe('1.500');
  });

  it('keeps the VND defaults unchanged', () => {
    expect(readSplitInput('amounts', '50k')).toEqual({ ok: true, value: 50000 });
    expect(fromEntryValue('amounts', 50000)).toBe('50.000');
  });
});
