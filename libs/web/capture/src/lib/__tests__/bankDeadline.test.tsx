import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDeadlineNow } from '../bankDeadline';

describe('useDeadlineNow', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-09-01T00:00:00.000Z') }));
  afterEach(() => vi.useRealTimers());

  it('still fires for a deadline further away than one timer can wait, then stops', () => {
    const deadline = '2026-11-30T00:00:00.000Z';
    const { result } = renderHook(() => useDeadlineNow([deadline]));
    act(() => void vi.advanceTimersByTime(89 * 86_400_000));
    expect(result.current).toBeLessThan(Date.parse(deadline));
    act(() => void vi.advanceTimersByTime(86_400_000));
    expect(result.current).toBeGreaterThanOrEqual(Date.parse(deadline));
    expect(vi.getTimerCount()).toBe(0);
  });
});
