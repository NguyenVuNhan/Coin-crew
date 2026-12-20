import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useKeyboard, resetKeyboardBaselineForTests } from '../useKeyboard';

class MockVisualViewport extends EventTarget {
  height: number;
  offsetTop = 0;
  constructor(height: number) {
    super();
    this.height = height;
  }
}

function setWindowSize(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: height });
}

// Measured on a Galaxy phone: a 384x720 page shrinks to 384x340 when the keyboard opens (the page itself shrinks in
// Firefox, and in Chrome with interactive-widget=resizes-content).
describe('useKeyboard on a portrait phone whose page becomes wider than tall', () => {
  const original = {
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    visualViewport: window.visualViewport,
  };

  beforeEach(() => {
    resetKeyboardBaselineForTests();
    vi.stubGlobal('screen', { width: 384, height: 832, orientation: { type: 'portrait-primary' } });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    setWindowSize(original.innerWidth, original.innerHeight);
    Object.defineProperty(window, 'visualViewport', {
      writable: true,
      configurable: true,
      value: original.visualViewport,
    });
    vi.unstubAllGlobals();
  });

  it('counts the keyboard as open, because the device is still portrait', () => {
    setWindowSize(384, 720);
    const vv = new MockVisualViewport(720);
    Object.defineProperty(window, 'visualViewport', { writable: true, configurable: true, value: vv });
    const input = document.createElement('input');
    document.body.appendChild(input);

    const { result } = renderHook(() => useKeyboard());
    expect(result.current.open).toBe(false);

    act(() => {
      input.focus();
      setWindowSize(384, 340);
      vv.height = 341;
      vv.dispatchEvent(new Event('resize'));
    });

    expect(result.current.open).toBe(true);
  });
});
