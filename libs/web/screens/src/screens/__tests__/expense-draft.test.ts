import { describe, it, expect, beforeEach } from 'vitest';
import {
  EXPENSE_DRAFT_MAX_AGE_MS,
  clearExpenseDraft,
  expenseDraftKey,
  readExpenseDraft,
  writeExpenseDraft,
} from '../expenseDraft';

const baseDraft = {
  description: 'BBQ dinner',
  amountText: '320k',
  payerId: 'p-1',
  mode: 'percent' as const,
  includedIds: ['p-1', 'p-2'],
  amountsInputs: {},
  percentInputs: { 'p-1': '60', 'p-2': '40' },
  sharesInputs: {},
  adjustInputs: {},
  spentOn: '2026-12-18',
  note: 'Near the beach',
};

describe('expenseDraft', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('persists and reads back a draft keyed per group', () => {
    writeExpenseDraft('t-1', baseDraft);
    writeExpenseDraft('t-2', { ...baseDraft, description: 'Other trip' });

    const d1 = readExpenseDraft('t-1');
    const d2 = readExpenseDraft('t-2');
    expect(d1).toMatchObject(baseDraft);
    expect(d2?.description).toBe('Other trip');
    expect(readExpenseDraft('t-3')).toBeNull();
  });

  it('clears a draft for the specified group only', () => {
    writeExpenseDraft('t-1', baseDraft);
    writeExpenseDraft('t-2', { ...baseDraft, description: 'Keep me' });

    clearExpenseDraft('t-1');
    expect(readExpenseDraft('t-1')).toBeNull();
    expect(readExpenseDraft('t-2')?.description).toBe('Keep me');
  });

  it('expires drafts older than 24 hours and removes them from storage', () => {
    writeExpenseDraft('t-1', baseDraft);
    const future = Date.now() + EXPENSE_DRAFT_MAX_AGE_MS + 1;
    expect(readExpenseDraft('t-1', future)).toBeNull();
    expect(window.localStorage.getItem(expenseDraftKey('t-1'))).toBeNull();
  });

  it('ignores empty drafts and corrupted JSON safely', () => {
    writeExpenseDraft('t-1', { ...baseDraft, description: '   ', amountText: '', note: '' });
    expect(readExpenseDraft('t-1')).toBeNull();

    window.localStorage.setItem(expenseDraftKey('t-bad'), '{not-json');
    expect(readExpenseDraft('t-bad')).toBeNull();
  });
});
