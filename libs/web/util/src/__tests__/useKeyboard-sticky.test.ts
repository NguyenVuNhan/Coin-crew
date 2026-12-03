import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  useKeyboard,
  resetKeyboardBaselineForTests,
} from '../useKeyboard';

class MockVisualViewport extends EventTarget {
  height: number;
  offsetTop: number;

  constructor(height = 800, offsetTop = 0) {
    super();
    this.height = height;
    this.offsetTop = offsetTop;
  }
}

describe('useKeyboard sticky open state', () => {
  let originalInnerHeight: number;
  let originalVisualViewport: VisualViewport | null | undefined;

  beforeEach(() => {
    resetKeyboardBaselineForTests();
    originalInnerHeight = window.innerHeight;
    originalVisualViewport = window.visualViewport;
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: 800,
    });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => {
    document.body.innerHTML = '';
    Object.defineProperty(window, 'innerHeight', {
      writable: true,
      configurable: true,
      value: originalInnerHeight,
    });
    Object.defineProperty(window, 'visualViewport', {
      writable: true,
      configurable: true,
      value: originalVisualViewport,
    });
    vi.unstubAllGlobals();
  });

  function setViewport({
    height = 800,
    offsetTop = 0,
  }: { height?: number; offsetTop?: number } = {}): MockVisualViewport {
    const vv = new MockVisualViewport(height, offsetTop);
    Object.defineProperty(window, 'visualViewport', {
      writable: true,
      configurable: true,
      value: vv,
    });
    return vv;
  }

  it('stays open when blurring to a button while the viewport is still shrunk, then closes when the viewport restores', () => {
    const vv = setViewport({ height: 800, offsetTop: 0 });
    const input = document.createElement('input');
    const button = document.createElement('button');
    document.body.appendChild(input);
    document.body.appendChild(button);

    const { result } = renderHook(() => useKeyboard());
    expect(result.current.open).toBe(false);

    act(() => {
      input.focus();
      vv.height = 450;
      vv.dispatchEvent(new Event('resize'));
    });
    expect(result.current.open).toBe(true);

    // Move focus to a button while the keyboard is still on screen (viewport still shrunk).
    act(() => {
      button.focus();
    });
    expect(result.current.open).toBe(true);

    // Restore the viewport once the keyboard actually dismisses.
    act(() => {
      vv.height = 800;
      vv.dispatchEvent(new Event('resize'));
    });
    expect(result.current.open).toBe(false);
  });

  it('stays open on Firefox-style layout shrink after blurring to a button and does not grow baseline while open', () => {
    const vv = setViewport({ height: 800, offsetTop: 0 });
    const input = document.createElement('input');
    const button = document.createElement('button');
    document.body.appendChild(input);
    document.body.appendChild(button);

    const { result } = renderHook(() => useKeyboard());

    act(() => {
      input.focus();
      Object.defineProperty(window, 'innerHeight', {
        writable: true,
        configurable: true,
        value: 450,
      });
      vv.height = 450;
      vv.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('resize'));
    });
    expect(result.current.open).toBe(true);

    act(() => {
      button.focus();
      vv.dispatchEvent(new Event('resize'));
    });
    expect(result.current.open).toBe(true);

    act(() => {
      Object.defineProperty(window, 'innerHeight', {
        writable: true,
        configurable: true,
        value: 800,
      });
      vv.height = 800;
      vv.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('resize'));
    });
    expect(result.current.open).toBe(false);
  });
});
