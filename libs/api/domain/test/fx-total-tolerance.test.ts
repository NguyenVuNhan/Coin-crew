import { describe, expect, it } from 'vitest';
import { deriveFxRate, deriveRateFromVndTotal } from '@cc/core';
import { isFxConsistent } from '../src/fx';

describe('isFxConsistent total-mode relative tolerance', () => {
  it('accepts KHR bank-total rate rounded to 6 decimals (client) as well as 8 sig digits', () => {
    // 150,000 KHR (0 decimals) -> 950,123 VND
    // raw = 6.334153333..., 6-decimal = 6.334153, sig8 = 6.3341533
    const client6 = deriveRateFromVndTotal(950_123, 150_000, 'KHR')!;
    const sig8 = deriveFxRate(950_123, 150_000, 'KHR', 'VND')!;
    expect(client6).toBe(6.334153);
    expect(sig8).toBe(6.3341533);

    expect(isFxConsistent(950_123, 150_000, 'KHR', 'VND', sig8, 'total')).toBe(true);
    expect(isFxConsistent(950_123, 150_000, 'KHR', 'VND', client6, 'total')).toBe(true);
  });

  it('accepts 6-decimal-rounded JPY and CNY bank-total rates', () => {
    // 1,500 JPY (0 decimals) -> 250,000 VND: raw = 166.666666..., 6-dec = 166.666667, sig8 = 166.66667
    const jpy6 = deriveRateFromVndTotal(250_000, 1_500, 'JPY')!;
    expect(jpy6).toBe(166.666667);
    expect(isFxConsistent(250_000, 1_500, 'JPY', 'VND', jpy6, 'total')).toBe(true);

    // 123.45 CNY (minor 12345, 2 decimals) -> 444,444 VND: raw = 3600.19441069..., 6-dec = 3600.194411, sig8 = 3600.1944
    const cny6 = deriveRateFromVndTotal(444_444, 12_345, 'CNY')!;
    expect(cny6).toBe(3600.194411);
    expect(isFxConsistent(444_444, 12_345, 'CNY', 'VND', cny6, 'total')).toBe(true);
  });

  it('rejects a clearly wrong rate in total mode', () => {
    expect(isFxConsistent(950_123, 150_000, 'KHR', 'VND', 6.34, 'total')).toBe(false);
    expect(isFxConsistent(950_123, 150_000, 'KHR', 'VND', 6.334, 'total')).toBe(false);
    expect(isFxConsistent(250_000, 1_500, 'JPY', 'VND', 167, 'total')).toBe(false);
    expect(isFxConsistent(444_444, 12_345, 'CNY', 'VND', 3601, 'total')).toBe(false);
  });
});
