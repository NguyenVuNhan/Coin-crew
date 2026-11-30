import { describe, expect, it } from 'vitest';
import { parseDelimited } from '../src/import/table';

describe('parseDelimited', () => {
  it('parses CSV with RFC-4180 quotes, escaped quotes, and CRLF', () => {
    const csv = '\uFEFFdate,description,amount\r\n"2026-11-16","Coffee, ""iced""",120000\r\n\r\n';
    expect(parseDelimited(csv)).toEqual([
      ['date', 'description', 'amount'],
      ['2026-11-16', 'Coffee, "iced"', '120000'],
    ]);
  });

  it('parses TSV when the first line contains a tab', () => {
    const tsv = 'date\tdescription\tamount\n2026-11-16\t"Line 1\nLine 2"\t50000\n';
    expect(parseDelimited(tsv)).toEqual([
      ['date', 'description', 'amount'],
      ['2026-11-16', 'Line 1\nLine 2', '50000'],
    ]);
  });

  it('returns empty array for empty input', () => {
    expect(parseDelimited('')).toEqual([]);
    expect(parseDelimited('\uFEFF\r\n  \n')).toEqual([]);
  });
});
