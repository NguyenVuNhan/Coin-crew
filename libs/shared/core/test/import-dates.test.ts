import { describe, expect, it } from 'vitest';
import { detectDateOrder, parseDateCell, parseTimeCell } from '../src/import/dates';

describe('parseDateCell', () => {
  it('parses dd/mm/yyyy in dmy order', () => {
    expect(parseDateCell('16/11/2026', 'dmy')).toBe('2026-11-16');
  });

  it('always accepts ISO yyyy-mm-dd regardless of order', () => {
    expect(parseDateCell('2026-11-16', 'dmy')).toBe('2026-11-16');
    expect(parseDateCell('2026-11-16', 'mdy')).toBe('2026-11-16');
  });

  it('returns null for invalid calendar dates', () => {
    expect(parseDateCell('31/11/2026', 'dmy')).toBeNull();
    expect(parseDateCell('29/02/2025', 'dmy')).toBeNull();
    expect(parseDateCell('not-a-date', 'dmy')).toBeNull();
    expect(parseDateCell('', 'dmy')).toBeNull();
  });

  it('parses Excel serial numbers', () => {
    expect(parseDateCell(46342, 'dmy')).toBe('2026-11-16');
  });

  it('converts Date objects using Vietnam time (UTC+7)', () => {
    expect(parseDateCell(new Date('2026-11-16T17:30:00Z'), 'dmy')).toBe('2026-11-17');
    expect(parseDateCell(new Date('2026-11-16T16:59:00Z'), 'dmy')).toBe('2026-11-16');
  });
});

describe('parseTimeCell', () => {
  it('parses HH:mm and H:mm:ss strings', () => {
    expect(parseTimeCell('19:24')).toBe('19:24');
    expect(parseTimeCell('7:05:09')).toBe('07:05');
  });

  it('parses Excel fractional day serials', () => {
    expect(parseTimeCell(0.5)).toBe('12:00');
  });

  it('returns null for empty or null input', () => {
    expect(parseTimeCell('')).toBeNull();
    expect(parseTimeCell(null)).toBeNull();
  });
});

describe('detectDateOrder', () => {
  it('defaults to dmy and detects mdy/ymd from samples', () => {
    expect(detectDateOrder(['16/11/2026', '17/11/2026'])).toBe('dmy');
    expect(detectDateOrder(['11/16/2026', '11/17/2026'])).toBe('mdy');
    expect(detectDateOrder(['2026-11-16', '2026-11-17'])).toBe('ymd');
    expect(detectDateOrder(['01/02/2026'])).toBe('dmy');
  });
});
