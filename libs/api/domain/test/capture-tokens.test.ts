import { describe, it, expect } from 'vitest';
import { foldVi } from '@cc/core-capture';
import { normaliseCaptureText, parseAmountField, tokenizeCapture } from '../src/capture/tokens';
import { CAPTURE_SAMPLES } from '../src/capture/__fixtures__/samples';

describe('normaliseCaptureText', () => {
  it('joins title and body with newline and replaces NBSP with space', () => {
    expect(normaliseCaptureText('Nhận tiền', 'Số tiền\u00A010.000 đ')).toBe(
      'Nhận tiền\nSố tiền 10.000 đ',
    );
  });

  it('normalises NFD Vietnamese text to NFC', () => {
    const nfd = 'Số dư'.normalize('NFD');
    const out = normaliseCaptureText(null, nfd);
    expect(out).toBe('Số dư'.normalize('NFC'));
  });

  it('drops hotline footer lines and strips ║ app footers', () => {
    expect(
      normaliseCaptureText(null, 'SD TK 123 -50,000 VND ║ Thông báo VCB\nLH 18008180'),
    ).toBe('SD TK 123 -50,000 VND');
  });
});

describe('foldVi', () => {
  it('folds diacritics, maps đ/Đ to d, and lower-cases', () => {
    expect(foldVi('Số dư ĐỒNG')).toBe('so du dong');
    expect(foldVi('Sô\u0301 dư lu\u0301c')).toBe('so du luc');
  });
});

describe('tokenizeCapture', () => {
  it('tokenises a VCB-style debit line into typed tokens', () => {
    const tokens = tokenizeCapture(
      'TK 0011****1234 -85,000VND luc 19:40 29/11/2026',
    );
    expect(tokens.map((t) => t.type)).toEqual([
      'WORD',
      'ACCOUNT',
      'MONEY',
      'WORD',
      'TIME',
      'DATE',
    ]);
    expect(tokens[2]?.money).toMatchObject({
      value: 85000,
      currency: 'VND',
      sign: -1,
    });
    expect(tokens[4]?.time).toBe('19:40');
    expect(tokens[5]?.date).toBe('2026-11-29');
  });

  it('parses VPBank NBSP-separated negative amounts', () => {
    const tokens = tokenizeCapture('-50\u00A0000 VND');
    expect(tokens).toHaveLength(1);
    expect(tokens[0]?.type).toBe('MONEY');
    expect(tokens[0]?.money).toMatchObject({
      value: 50000,
      currency: 'VND',
      sign: -1,
    });
  });

  it('parses decimal foreign currency and .00 VND amounts', () => {
    const usd = tokenizeCapture('7.30 USD');
    expect(usd).toHaveLength(1);
    expect(usd[0]?.type).toBe('MONEY');
    expect(usd[0]?.money).toEqual({
      value: 730,
      currency: 'USD',
      sign: 0,
      decimals: true,
    });

    const vnd = tokenizeCapture('1,234,567.00 VND');
    expect(vnd).toHaveLength(1);
    expect(vnd[0]?.type).toBe('MONEY');
    expect(vnd[0]?.money?.value).toBe(1234567);
    expect(vnd[0]?.money?.currency).toBe('VND');
  });

  it('does not treat hotlines or long reference numbers as MONEY', () => {
    const hotline = tokenizeCapture('LH 18008180');
    expect(hotline.filter((t) => t.type === 'MONEY')).toHaveLength(0);

    const ref = tokenizeCapture('260213001785313');
    expect(ref).toHaveLength(1);
    expect(ref[0]?.type).toBe('INT');
  });

  it('splits semicolon between date and time and supports mdy dateOrder', () => {
    const dt = tokenizeCapture('16/09/26;20:30');
    expect(dt.map((t) => t.type)).toEqual(['DATE', 'TIME']);
    expect(dt[0]?.date).toBe('2026-09-16');
    expect(dt[1]?.time).toBe('20:30');

    const mdy = tokenizeCapture('09/16/2026', { dateOrder: 'mdy' });
    expect(mdy).toHaveLength(1);
    expect(mdy[0]?.type).toBe('DATE');
    expect(mdy[0]?.date).toBe('2026-09-16');
  });
});

describe('parseAmountField', () => {
  it.each([
    ['85.000', 'VND', 85000],
    ['85,000', 'VND', 85000],
    ['1.234.567', 'VND', 1234567],
    ['12.50', 'USD', 1250],
    [85000, 'VND', 85000],
    ['0', 'VND', 0],
  ] as const)('%s (%s) → %d', (v, currency, expected) => {
    expect(parseAmountField(v, currency)).toBe(expected);
  });

  it('returns null for non-numeric input', () => {
    expect(parseAmountField('abc', 'VND')).toBeNull();
  });
});

describe('CAPTURE_SAMPLES fixtures', () => {
  it('tokenises every sample without throwing and finds the expected amount as MONEY', () => {
    expect(CAPTURE_SAMPLES.length).toBeGreaterThan(0);

    for (const sample of CAPTURE_SAMPLES) {
      const tokens = tokenizeCapture(sample.text);
      expect(tokens.length, sample.id).toBeGreaterThan(0);

      if (sample.expect.amount !== null) {
        const moneyValues = tokens
          .filter((t) => t.type === 'MONEY')
          .map((t) => t.money?.value);
        expect(moneyValues, sample.id).toContain(sample.expect.amount);
      }
    }
  });
});
