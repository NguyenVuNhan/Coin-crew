import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { preloadWhenIdle } from '../preloadWhenIdle';

describe('preloadWhenIdle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('waits for the screen to settle and for idle time', () => {
    const load = vi.fn(async () => {});
    const idle = vi.fn<typeof window.requestIdleCallback>(() => 1);
    vi.stubGlobal('requestIdleCallback', idle);
    preloadWhenIdle(load);
    expect(idle).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(load).not.toHaveBeenCalled();
    expect(idle).toHaveBeenCalledWith(expect.any(Function));
    const [run] = idle.mock.calls[0]!;
    run({ didTimeout: false, timeRemaining: () => 30 });
    expect(load).toHaveBeenCalledOnce();
  });

  it('does not download when the user saves data', () => {
    vi.stubGlobal('navigator', { connection: { saveData: true } });
    vi.stubGlobal('requestIdleCallback', undefined);
    const load = vi.fn(async () => {});
    preloadWhenIdle(load);
    vi.runAllTimers();
    expect(load).not.toHaveBeenCalled();
  });

  it('cancels pending work when leaving the screen', () => {
    vi.stubGlobal('requestIdleCallback', () => 42);
    const cancel = vi.fn();
    vi.stubGlobal('cancelIdleCallback', cancel);
    const cleanup = preloadWhenIdle(async () => {});
    vi.runAllTimers();
    cleanup?.();
    expect(cancel).toHaveBeenCalledWith(42);
  });

  it('falls back to a timer and tolerates a failed import', async () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const load = vi.fn().mockRejectedValue(new Error('offline'));
    preloadWhenIdle(load);
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledOnce();
  });
});
