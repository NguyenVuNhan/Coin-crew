import { describe, expect, it } from 'vitest';
import { checkedLine } from '../../test/pictures';
import { looksFine, movesOnLeave } from '../lineGroups';

const categories = new Set(['food']);
const fine = (over = {}) => looksFine(checkedLine('a', { usual: { categoryId: 'food', count: 4 }, ...over }), categories);

describe('which lines are saved or moved', () => {
  it('saves with one tap only a missing line with wallet, known category and no doubt', () => {
    expect(fine()).toBe(true);
    expect(fine({ doubts: ['amount'] })).toBe(false);
    expect(fine({ doubts: ['overlap'] })).toBe(false);
    expect(fine({ walletId: null })).toBe(false);
    expect(fine({ usual: null })).toBe(false);
    expect(fine({ usual: { categoryId: 'gone', count: 1 } })).toBe(false);
    expect(fine({ state: 'unsure' })).toBe(false);
  });

  it('leaving moves missing lines and those with only an amount doubt and no record', () => {
    expect(movesOnLeave(checkedLine('a'))).toBe(true);
    expect(movesOnLeave(checkedLine('a', { state: 'unsure', doubts: ['amount'] }))).toBe(true);
    expect(movesOnLeave(checkedLine('a', { state: 'unsure', doubts: ['moment'] }))).toBe(false);
    expect(movesOnLeave(checkedLine('a', { state: 'matched' }))).toBe(false);
    expect(movesOnLeave(checkedLine('a', { state: 'waiting' }))).toBe(false);
  });
});
