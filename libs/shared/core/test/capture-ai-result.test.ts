import { describe, expect, it } from 'vitest';
import { parseAiCaptureResults } from '../src/capture/aiResult';

const entry = (i: number, extra: Record<string, unknown> = {}) => ({
  i,
  amount: '50000',
  currency: 'VND',
  direction: 'out',
  merchant: 'GRAB',
  occurred_at: '2026-12-09T10:20:00+07:00',
  account_last4: '1234',
  not_payment: false,
  ...extra,
});

describe('parseAiCaptureResults', () => {
  it('reads a bare array', () => {
    const map = parseAiCaptureResults(JSON.stringify([entry(0), entry(1)]), 2);
    expect(map.size).toBe(2);
    expect(map.get(0)).toEqual(entry(0));
  });

  it('reads the {items} wrapper', () => {
    const map = parseAiCaptureResults(JSON.stringify({ items: [entry(0)] }), 1);
    expect(map.get(0)).toEqual(entry(0));
  });

  it('drops an out-of-range i', () => {
    const map = parseAiCaptureResults(JSON.stringify({ items: [entry(0), entry(3), entry(-1)] }), 2);
    expect([...map.keys()]).toEqual([0]);
  });

  it('drops a duplicate i', () => {
    const map = parseAiCaptureResults(
      JSON.stringify({ items: [entry(0), entry(1), entry(1, { amount: '9' })] }),
      2,
    );
    expect([...map.keys()]).toEqual([0]);
  });

  it('nulls a number amount', () => {
    const map = parseAiCaptureResults(JSON.stringify([entry(0, { amount: 50000 })]), 1);
    expect(map.get(0)!.amount).toBeNull();
    expect(map.get(0)!.merchant).toBe('GRAB');
  });

  it('gives an empty map for non-JSON', () => {
    expect(parseAiCaptureResults('not json {', 1).size).toBe(0);
  });
});
