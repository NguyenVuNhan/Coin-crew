import { describe, expect, it } from 'vitest';
import { ALLOC_TARGET_TYPES, parseAllocTargetKey } from '@cc/core';
import { allocTargetKey } from '../src';

describe('allocTargetKey', () => {
  it.each(ALLOC_TARGET_TYPES)('a %s key reads back as the same target, even when the id has a colon', (type) => {
    const target = { type, id: 'user1:w1' };
    expect(allocTargetKey(target)).toBe(`${type}:user1:w1`);
    expect(parseAllocTargetKey(allocTargetKey(target))).toEqual(target);
  });
});
